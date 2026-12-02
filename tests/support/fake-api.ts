// In-process stand-in for LifeTracker.Api with the same sync semantics as SyncService/WorkService:
// version checks, idempotent mutation receipts, an append-only change feed and invalid_cursor.
import { randomUUID } from 'node:crypto';

type Row = { id: string; type: string; version: number; view: Record<string, unknown>; deleted: boolean };
type Change = { cursor: number; entityId: string; entityType: string; version: number; deleted: boolean; payload: unknown };

export function fakeJwt(sub: string) {
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
  return `${encode({ alg: 'HS256' })}.${encode({ sub, sid: randomUUID() })}.signature`;
}

const json = (status: number, body: unknown) => new Response(status === 204 ? null : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const ok = (data: unknown) => json(200, { success: true, data });
const problem = (status: number, errorCode: string, detail = errorCode) => json(status, { status, detail, errorCode });

export class FakeApi {
  rows = new Map<string, Row>();
  changes: Change[] = [];
  receipts = new Map<string, { fingerprint: string; result: unknown }>();
  /** When set, every request fails at the transport level. */
  offline = false;
  /** Cursors at or below this value are treated as unknown (simulates feed compaction). */
  forgetCursorsBelow = 0;
  pushRequests: unknown[][] = [];
  refreshCalls = 0;
  validAccessTokens = new Set<string>();
  refreshTokens = new Map<string, string>();
  timer: Record<string, unknown> | null = null;
  timerReceipts = new Map<string, unknown>();
  /** Simulates a server without POST /timer/switch. */
  noTimerSwitch = false;
  switchRequests = 0;
  stoppedTimers: Record<string, unknown>[] = [];
  failNextRefreshWithNetwork = false;
  readonly sub: string;

  constructor(sub = randomUUID()) { this.sub = sub; }

  issueTokens() {
    const accessToken = fakeJwt(this.sub) + '.' + randomUUID();
    const refreshToken = randomUUID() + randomUUID();
    this.validAccessTokens.add(accessToken);
    this.refreshTokens.set(refreshToken, 'unused');
    return {
      accessToken, refreshToken, sessionId: randomUUID(),
      accessTokenExpiresAt: new Date(Date.now() + 3_600_000).toISOString(),
      refreshTokenExpiresAt: new Date(Date.now() + 30 * 86_400_000).toISOString(),
    };
  }

  install() {
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => this.handle(String(input), init)) as typeof fetch;
  }

  /** Simulates a change made by another device. */
  serverWrite(type: string, id: string, view: Record<string, unknown>) {
    const existing = this.rows.get(id);
    const version = (existing?.version ?? 0) + 1;
    const row: Row = { id, type, version, view: { ...view, id, version }, deleted: false };
    this.rows.set(id, row);
    this.record(row);
    return row;
  }

  /** Monotonic like the backend's identity column, even if the feed is truncated. */
  lastCursor = 0;

  private record(row: Row) {
    const cursor = ++this.lastCursor;
    this.changes.push({ cursor, entityId: row.id, entityType: row.type, version: row.version, deleted: row.deleted, payload: row.deleted ? { id: row.id } : row.view });
  }

  private view(type: string, id: string, input: Record<string, unknown>, version: number) {
    const now = new Date().toISOString();
    if (type === 'TimeEntry') {
      const start = Date.parse(String(input.startedAt));
      const end = Date.parse(String(input.endedAt));
      // Like the server: an explicit tracked duration (1..span) wins over the interval.
      const span = Math.floor((end - start) / 1000);
      const explicit = typeof input.durationSeconds === 'number' ? input.durationSeconds : null;
      const { durationSeconds: _ignored, ...rest } = input;
      return { id, ...rest, durationSeconds: explicit !== null && explicit >= 1 && explicit <= span ? explicit : span, source: 'Manual', version, createdAt: now, updatedAt: now };
    }
    return { id, data: input, version, createdAt: now, updatedAt: now, ...(type === 'Project' ? { isArchived: input.status === 'Archived' } : {}), ...(type === 'ProjectTask' ? { completedAt: null } : {}) };
  }

  private apply(mutation: Record<string, unknown>) {
    const id = String(mutation.entityId);
    const type = String(mutation.entityType);
    const base = Number(mutation.baseVersion);
    const existing = this.rows.get(id);
    if (mutation.operation === 'Create') {
      const payload = mutation.payload as Record<string, unknown>;
      if (type === 'PlannerOccurrence') {
        // Backend: the series must exist, one live record per (series, date), and a deleted id is revived.
        const series = this.rows.get(String(payload.seriesId));
        if (!series || series.deleted) return { mutationId: mutation.mutationId, applied: false, data: null, errorCode: 'not_found', detail: 'missing series' };
        if (existing?.deleted) {
          existing.deleted = false;
          existing.version += 1;
          existing.view = this.view(type, id, payload, existing.version);
          this.record(existing);
          return { mutationId: mutation.mutationId, applied: true, data: existing.view, errorCode: null, detail: null };
        }
      }
      if (existing) return { mutationId: mutation.mutationId, applied: false, data: null, errorCode: 'duplicate_resource', detail: 'duplicate' };
      const row: Row = { id, type, version: 1, view: this.view(type, id, mutation.payload as Record<string, unknown>, 1), deleted: false };
      this.rows.set(id, row);
      this.record(row);
      return { mutationId: mutation.mutationId, applied: true, data: row.view, errorCode: null, detail: null };
    }
    if (!existing || existing.deleted) return { mutationId: mutation.mutationId, applied: false, data: null, errorCode: 'not_found', detail: 'missing' };
    if (existing.version !== base) return { mutationId: mutation.mutationId, applied: false, data: null, errorCode: 'version_conflict', detail: 'stale' };
    existing.version += 1;
    if (mutation.operation === 'Delete') {
      existing.deleted = true;
      this.record(existing);
      if (type === 'PlannerSeries') {
        for (const row of this.rows.values()) {
          if (row.type === 'PlannerOccurrence' && !row.deleted && (row.view.data as Record<string, unknown>).seriesId === id) {
            row.deleted = true;
            row.version += 1;
            this.record(row);
          }
        }
      }
      return { mutationId: mutation.mutationId, applied: true, data: { id, version: existing.version }, errorCode: null, detail: null };
    }
    existing.view = this.view(type, id, mutation.payload as Record<string, unknown>, existing.version);
    this.record(existing);
    return { mutationId: mutation.mutationId, applied: true, data: existing.view, errorCode: null, detail: null };
  }

  /** Processes the next request on the server but drops its response, like a connection lost mid-flight. */
  loseNextResponse = false;

  async handle(url: string, init: RequestInit = {}): Promise<Response> {
    if (this.offline) throw new TypeError('Network request failed');
    if (this.loseNextResponse) {
      this.loseNextResponse = false;
      await this.process(url, init);
      throw new TypeError('Network request failed');
    }
    return this.process(url, init);
  }

  private async process(url: string, init: RequestInit = {}): Promise<Response> {
    const { pathname, searchParams } = new URL(url);
    const path = pathname.replace(/^\/api\/v1/, '');
    const method = init.method ?? 'GET';
    const body = init.body ? JSON.parse(String(init.body)) : null;
    const auth = new Headers(init.headers).get('Authorization')?.replace('Bearer ', '');

    if (path === '/auth/refresh') {
      this.refreshCalls += 1;
      if (this.failNextRefreshWithNetwork) { this.failNextRefreshWithNetwork = false; throw new TypeError('Network request failed'); }
      const state = this.refreshTokens.get(body.token);
      if (state !== 'unused') return problem(401, 'invalid_credentials');
      this.refreshTokens.set(body.token, 'redeemed');
      await new Promise(resolve => setTimeout(resolve, 10));
      return ok(this.issueTokens());
    }
    if (!auth || !this.validAccessTokens.has(auth)) return problem(401, 'unauthorized');

    if (path === '/sync/push' && method === 'POST') {
      this.pushRequests.push(body.mutations);
      const results = body.mutations.map((mutation: Record<string, unknown>) => {
        const fingerprint = JSON.stringify(mutation);
        const previous = this.receipts.get(String(mutation.mutationId));
        if (previous) return previous.fingerprint === fingerprint ? previous.result
          : { mutationId: mutation.mutationId, applied: false, data: null, errorCode: 'mutation_id_reused', detail: 'reused' };
        const result = this.apply(mutation);
        if (result.applied) this.receipts.set(String(mutation.mutationId), { fingerprint, result });
        return result;
      });
      return ok(results);
    }
    if (path === '/sync/bootstrap' || path === '/sync/pull') {
      const after = path === '/sync/pull' ? Number(searchParams.get('after') ?? 0) : 0;
      if (after > 0 && (after < this.forgetCursorsBelow || !this.changes.some(change => change.cursor === after))) return problem(409, 'invalid_cursor');
      const size = Number(searchParams.get('pageSize') ?? 100);
      const rows = this.changes.filter(change => change.cursor > after && change.cursor >= this.forgetCursorsBelow);
      const items = rows.slice(0, size);
      return ok({ items, nextCursor: items.length ? items[items.length - 1].cursor : after, hasMore: rows.length > size });
    }
    const resource = /^\/(categories|projects|tasks|time-entries|planner\/items|planner\/series|planner\/occurrences)\/([0-9a-f-]+)$/.exec(path);
    if (resource && method === 'GET') {
      const row = this.rows.get(resource[2]);
      return row && !row.deleted ? ok(row.view) : problem(404, 'not_found');
    }
    if (path === '/users/me') return ok({ id: this.sub, email: 'test@example.com' });
    if (path === '/timer/active') return ok(this.timer && (this.timer.status === 'Running' || this.timer.status === 'Paused') ? this.timer : null);
    if (path === '/timer/switch' && !this.noTimerSwitch) {
      const seen = this.timerReceipts.get(body.mutationId);
      if (seen) return ok(seen);
      if (!this.timer || this.timer.id !== body.id) return problem(404, 'not_found');
      if (this.timer.version !== body.version) return problem(409, 'version_conflict');
      if (this.timer.status !== 'Running' && this.timer.status !== 'Paused') return problem(409, 'invalid_timer_transition');
      const now = new Date().toISOString();
      this.stoppedTimers.push({ ...this.timer, status: 'Stopped', endedAt: now });
      this.switchRequests += 1;
      this.timer = { id: body.newId, activity: body.activity, status: 'Running', startedAt: now, endedAt: null, timeEntryId: null, version: 1, elapsedSeconds: 0, runningSince: now, serverTime: now };
      this.timerReceipts.set(body.mutationId, this.timer);
      return ok(this.timer);
    }
    const timer = /^\/timer\/(start|pause|resume|stop|cancel)$/.exec(path);
    if (timer) {
      const seen = this.timerReceipts.get(body.mutationId);
      if (seen) return ok(seen);
      const now = new Date().toISOString();
      if (timer[1] === 'start') {
        if (this.timer && (this.timer.status === 'Running' || this.timer.status === 'Paused')) return problem(409, 'timer_conflict');
        this.timer = { id: body.id, activity: body.activity, status: 'Running', startedAt: now, endedAt: null, timeEntryId: null, version: 1, elapsedSeconds: 0, runningSince: now, serverTime: now };
      } else {
        if (!this.timer || this.timer.id !== body.id) return problem(404, 'not_found');
        if (this.timer.version !== body.version) return problem(409, 'version_conflict');
        const status = { pause: 'Paused', resume: 'Running', stop: 'Stopped', cancel: 'Cancelled' }[timer[1]]!;
        this.timer = { ...this.timer, status, version: Number(this.timer.version) + 1, serverTime: now, runningSince: status === 'Running' ? now : null };
      }
      this.timerReceipts.set(body.mutationId, this.timer);
      return ok(this.timer);
    }
    return problem(404, 'not_found', `unhandled ${method} ${path}`);
  }
}
