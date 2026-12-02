import { randomUUID } from 'expo-crypto';
import type { SQLiteDatabase } from 'expo-sqlite';
import { create } from 'zustand';
import { timerApi } from '@/services/api';
import type { Activity, SyncItem, Timer, TimerAction, TimerCommand, TimeEntry, TimeEntryInput } from '@/services/api/contracts';
import { ApiError } from '@/services/api/http';
import { useSession } from '@/services/api/session';
import { getDatabase } from '@/services/database/db';
import { createEntitiesAtomically, deleteEntity, getEntity, type NewEntity } from '@/services/database/entities';
import { scheduleSync } from '@/services/sync/engine';
import { haptics } from '@/utils/haptics';

/**
 * Timer state machine.
 *
 * - `server`: the backend owns the session. Elapsed time is `elapsedSeconds` at `receivedAt` plus wall time since,
 *   so nothing depends on a JS interval running in the background.
 * - `local`: the device owns the session. Used when a timer is started while the API is unreachable, and when a
 *   command for a server timer cannot be delivered: the server timer is then "detached" into a local one so pauses,
 *   resumes and the stop are recorded at their real times. The backend timer API stamps commands with the time it
 *   receives them and has no client timestamp, so replaying them later would record wrong durations.
 *
 * Stopping a local timer writes one manual time entry per running stretch, the cleared timer state and (for a
 * detached server timer) a queued `cancel` of the server session in a single SQLite transaction, with entry ids
 * derived from the timer id. A crash at any point therefore leaves either nothing or everything, and a retry can
 * never create duplicates.
 */
export type LocalSegment = { start: number; end: number | null };
export type TimerSnapshot =
  | { kind: 'server'; timer: Timer; receivedAt: number }
  | {
    kind: 'local'; id: string; activity: Activity; status: 'Running' | 'Paused'; startedAt: number; segments: LocalSegment[];
    /** Server session this local timer replaces; cancelled on the server once the local one is saved. */
    serverRef?: { id: string; version: number };
  };
type OutboxCommand = { action: TimerAction; body: TimerCommand; queuedAt: number };
/**
 * `superseded`: server sessions replaced by locally saved entries. If one of them turns out to have been stopped on the
 * server after all (the stop arrived but its response was lost), its server-created entry is removed so the time is
 * not counted twice.
 */
type Persisted = { snapshot: TimerSnapshot | null; outbox: OutboxCommand[]; superseded?: string[] };
type LocalSnapshot = Extract<TimerSnapshot, { kind: 'local' }>;

type TimerStore = {
  hydrated: boolean;
  snapshot: TimerSnapshot | null;
  outbox: OutboxCommand[];
  /** A running timer on the server that is not the one shown here (e.g. started on another device while offline). */
  foreign: Timer | null;
  superseded: string[];
  busy: boolean;
};

export const useTimerStore = create<TimerStore>(() => ({ hydrated: false, snapshot: null, outbox: [], foreign: null, superseded: [], busy: false }));

export class TimerActiveError extends Error {
  constructor() { super('timer_active'); }
}

/** Another clock (the pomodoro) is running: only one may record time at once. */
export class ClockBusyError extends Error {
  constructor() { super('pomodoro_active'); }
}
let otherClockActive: () => boolean = () => false;
/** Lets the pomodoro engine block timer starts while it runs (without an import cycle). */
export function registerExclusiveClock(check: () => boolean) { otherClockActive = check; }

/**
 * A finished local stretch as a manual time entry (optimistic view + sync input). Shared by the offline timer and the
 * pomodoro, so both record time the same way: deterministic id, exact device timestamps, offline-first queue.
 */
export function localEntry(id: string, activity: Activity, start: number, end: number): NewEntity<'TimeEntry'> {
  const startedAt = new Date(start).toISOString();
  const endedAt = new Date(end).toISOString();
  const input: TimeEntryInput = { startedAt, endedAt, activity };
  const view: TimeEntry = {
    id, version: 0, createdAt: endedAt, updatedAt: endedAt, activity, startedAt, endedAt,
    durationSeconds: Math.floor((end - start) / 1000), source: 'Manual',
  };
  return { type: 'TimeEntry', id, input, view };
}

const ownerId = () => useSession.getState().ownerId;

export function isActive(snapshot: TimerSnapshot | null): snapshot is TimerSnapshot {
  if (!snapshot) return false;
  return snapshot.kind === 'local' || snapshot.timer.status === 'Running' || snapshot.timer.status === 'Paused';
}

export function timerStatus(snapshot: TimerSnapshot): 'Running' | 'Paused' {
  if (snapshot.kind === 'local') return snapshot.status;
  return snapshot.timer.status === 'Running' ? 'Running' : 'Paused';
}

export function timerActivity(snapshot: TimerSnapshot): Activity {
  return snapshot.kind === 'local' ? snapshot.activity : snapshot.timer.activity;
}

export function timerStartedAt(snapshot: TimerSnapshot) {
  return snapshot.kind === 'local' ? snapshot.startedAt : Date.parse(snapshot.timer.startedAt);
}

export function elapsedSeconds(snapshot: TimerSnapshot, now = Date.now()) {
  if (snapshot.kind === 'local') {
    return snapshot.segments.reduce((sum, segment) => sum + Math.max(0, (segment.end ?? now) - segment.start), 0) / 1000;
  }
  const { timer, receivedAt } = snapshot;
  if (timer.status !== 'Running') return timer.elapsedSeconds;
  // Clamp so a device clock moved backwards never shows less than the server-confirmed value.
  return timer.elapsedSeconds + Math.max(0, now - receivedAt) / 1000;
}

/**
 * Stable UUID for the n-th stretch of a timer: same timer + index → same id, so a repeated save is a no-op.
 * The last 12 hex digits of the timer id are XOR-ed with the index (1-based), keeping the UUID format.
 */
export function segmentEntryId(timerId: string, index: number) {
  const head = timerId.slice(0, 24);
  const tail = BigInt('0x' + timerId.slice(24).replace(/[^0-9a-f]/gi, '0').padEnd(12, '0').slice(0, 12)) ^ BigInt(index + 1);
  return head + tail.toString(16).padStart(12, '0');
}

async function writeState(db: SQLiteDatabase, owner: string, state: Persisted) {
  await db.runAsync('INSERT INTO timer_state (owner_id, payload) VALUES (?, ?) ON CONFLICT(owner_id) DO UPDATE SET payload = excluded.payload',
    owner, JSON.stringify(state));
}

async function persist() {
  const owner = ownerId();
  if (!owner) return;
  const { snapshot, outbox, superseded } = useTimerStore.getState();
  await writeState(await getDatabase(), owner, { snapshot, outbox, superseded });
}

function set(patch: Partial<TimerStore>) {
  useTimerStore.setState(patch);
  void persist().catch(() => undefined);
}

export async function hydrateTimer() {
  const owner = ownerId();
  if (!owner) { useTimerStore.setState({ hydrated: true, snapshot: null, outbox: [], foreign: null }); return; }
  try {
    const db = await getDatabase();
    const row = await db.getFirstAsync<{ payload: string }>('SELECT payload FROM timer_state WHERE owner_id = ?', owner);
    const stored = row ? JSON.parse(row.payload) as Persisted : null;
    useTimerStore.setState({ hydrated: true, snapshot: stored?.snapshot ?? null, outbox: stored?.outbox ?? [], superseded: stored?.superseded ?? [], foreign: null });
  } catch {
    useTimerStore.setState({ hydrated: true });
  }
}

export function resetTimerStore() {
  useTimerStore.setState({ hydrated: false, snapshot: null, outbox: [], foreign: null, superseded: [], busy: false });
}

function adopt(timer: Timer | null) {
  if (!timer || timer.status === 'Stopped' || timer.status === 'Cancelled') return null;
  return { kind: 'server' as const, timer, receivedAt: Date.now() };
}

/**
 * Turns a confirmed server timer into a local one with segments on the device clock. Server timestamps are mapped
 * through the offset observed when the state was received, so device clock skew does not shift the segments.
 * The current stretch (since `runningSince`) is exact; time tracked before the last pause is kept as one stretch
 * from the start, because the API does not expose earlier segments — the total is exact either way.
 */
export function detach(snapshot: Extract<TimerSnapshot, { kind: 'server' }>): LocalSnapshot {
  const { timer, receivedAt } = snapshot;
  const offset = receivedAt - Date.parse(timer.serverTime);
  const toLocal = (iso: string) => Date.parse(iso) + offset;
  const startedAt = toLocal(timer.startedAt);
  const segments: LocalSegment[] = [];
  if (timer.status === 'Running' && timer.runningSince) {
    const since = toLocal(timer.runningSince);
    const before = Math.max(0, timer.elapsedSeconds * 1000 - (receivedAt - since));
    if (before >= 1000) segments.push({ start: startedAt, end: startedAt + before });
    segments.push({ start: since, end: null });
  } else if (timer.elapsedSeconds > 0) {
    segments.push({ start: startedAt, end: startedAt + timer.elapsedSeconds * 1000 });
  }
  return {
    kind: 'local', id: timer.id, activity: timer.activity, startedAt, segments,
    status: timer.status === 'Running' ? 'Running' : 'Paused', serverRef: { id: timer.id, version: timer.version },
  };
}

function applyLocal(local: LocalSnapshot, action: 'pause' | 'resume', now: number): LocalSnapshot {
  const segments = local.segments.map(segment => ({ ...segment }));
  const open = segments[segments.length - 1];
  if (action === 'pause' && open && open.end === null) { open.end = now; return { ...local, status: 'Paused', segments }; }
  if (action === 'resume' && local.status === 'Paused') { segments.push({ start: now, end: null }); return { ...local, status: 'Running', segments }; }
  return local;
}

/** Saves (or discards) a local timer atomically: entries + mutations + cleared state + server cancel in one transaction. */
async function finishLocal(local: LocalSnapshot, save: boolean) {
  const owner = ownerId();
  if (!owner) return;
  const now = Date.now();
  const entries: NewEntity<'TimeEntry'>[] = [];
  if (save) {
    local.segments.forEach((segment, index) => {
      const end = Math.min(segment.end ?? now, now);
      if (end - segment.start < 1000) return;
      entries.push(localEntry(segmentEntryId(local.id, index), local.activity, segment.start, end));
    });
  }
  const { outbox, superseded } = useTimerStore.getState();
  const next: Persisted = {
    snapshot: null,
    outbox: local.serverRef
      ? [...outbox, { action: 'cancel', body: { id: local.serverRef.id, version: local.serverRef.version, mutationId: randomUUID() }, queuedAt: now }]
      : outbox,
    superseded: local.serverRef && save ? [...superseded, local.serverRef.id] : superseded,
  };
  await createEntitiesAtomically(owner, entries, tx => writeState(tx, owner, next));
  useTimerStore.setState({ snapshot: null, outbox: next.outbox, superseded: next.superseded ?? [] });
  if (next.outbox.length) void flushOutbox().catch(() => undefined);
}

/**
 * Delivers queued commands in order (in practice: cancels of server sessions replaced by local timers).
 * Stops at the first transport failure. A cancel rejected because the server timer changed meanwhile is retried once
 * with the current version; anything else that no longer applies is dropped.
 */
export async function flushOutbox() {
  let { outbox } = useTimerStore.getState();
  while (outbox.length) {
    const [next, ...rest] = outbox;
    try {
      await timerApi.command(next.action, next.body);
      if (next.action === 'stop') scheduleSync(300);
    } catch (error) {
      if (error instanceof ApiError && error.transient) return false;
      if (next.action === 'cancel' && error instanceof ApiError && (error.code === 'version_conflict' || error.code === 'invalid_timer_transition')) {
        try {
          const active = await timerApi.active();
          if (active && active.id === next.body.id && (active.status === 'Running' || active.status === 'Paused')) {
            await timerApi.command('cancel', { id: active.id, version: active.version, mutationId: randomUUID() });
          }
        } catch (retryError) {
          if (retryError instanceof ApiError && retryError.transient) return false;
        }
      }
    }
    outbox = rest;
    set({ outbox });
  }
  return true;
}

/**
 * Called with TimerSession changes from sync pulls. Resolves superseded sessions: cancelled → nothing to do;
 * stopped with an entry → that server entry duplicates the locally saved stretches and is deleted.
 */
export async function handleTimerSessions(sessions: SyncItem[]) {
  const owner = ownerId();
  const { superseded } = useTimerStore.getState();
  if (!owner || !superseded.length) return;
  let remaining = superseded;
  for (const item of sessions) {
    if (!remaining.includes(item.entityId)) continue;
    const session = item.payload as Partial<Timer>;
    if (session.status !== 'Stopped' && session.status !== 'Cancelled') continue;
    if (session.status === 'Stopped' && session.timeEntryId && await getEntity(owner, 'TimeEntry', session.timeEntryId)) {
      await deleteEntity(owner, 'TimeEntry', session.timeEntryId);
    }
    remaining = remaining.filter(id => id !== item.entityId);
  }
  if (remaining !== superseded) set({ superseded: remaining });
}

/** Reconciles with GET /timer/active. Safe to call often (foreground, reconnect, sync). */
export async function refreshTimer() {
  if (!ownerId()) return;
  const delivered = await flushOutbox();
  if (!delivered) return;
  let server: Timer | null;
  try {
    server = await timerApi.active();
  } catch {
    return; // Offline: keep what we have.
  }
  const { snapshot } = useTimerStore.getState();
  const live = server && (server.status === 'Running' || server.status === 'Paused') ? server : null;
  if (snapshot?.kind === 'local') {
    if (live && (live.id === snapshot.serverRef?.id || live.id === snapshot.id)) {
      // Our own server session. A start that only looked lost can be adopted while nothing happened offline;
      // otherwise the local record stays authoritative and the server copy is cancelled when it is saved.
      if (live.id === snapshot.id && !snapshot.serverRef && snapshot.segments.length === 1 && snapshot.status === 'Running') {
        set({ snapshot: adopt(live), foreign: null });
      } else {
        set({ snapshot: { ...snapshot, serverRef: { id: live.id, version: live.version } }, foreign: null });
      }
      return;
    }
    useTimerStore.setState({ foreign: live });
    return;
  }
  set({ snapshot: adopt(server), foreign: null });
}

export async function startTimer(activity: Activity) {
  const state = useTimerStore.getState();
  if (otherClockActive()) throw new ClockBusyError();
  if (isActive(state.snapshot) || state.foreign) throw new TimerActiveError();
  useTimerStore.setState({ busy: true });
  const id = randomUUID();
  try {
    await flushOutbox();
    const timer = await timerApi.start({ id, mutationId: randomUUID(), activity });
    set({ snapshot: adopt(timer) });
  } catch (error) {
    if (error instanceof ApiError && error.code === 'timer_conflict') {
      await refreshTimer();
      throw new TimerActiveError();
    }
    if (!(error instanceof ApiError) || !error.transient) throw error;
    const now = Date.now();
    set({ snapshot: { kind: 'local', id, activity, status: 'Running', startedAt: now, segments: [{ start: now, end: null }] } });
  } finally {
    useTimerStore.setState({ busy: false });
  }
  haptics.impact();
}

/** Id of the active timer session, or null. */
export function activeTimerId() {
  const { snapshot } = useTimerStore.getState();
  if (!snapshot || !isActive(snapshot)) return null;
  return snapshot.kind === 'local' ? snapshot.id : snapshot.timer.id;
}

export async function timerCommand(action: TimerAction) {
  const { snapshot } = useTimerStore.getState();
  if (!snapshot || !isActive(snapshot)) return;
  const now = Date.now();
  if (action === 'stop') haptics.success(); else haptics.selection();

  if (snapshot.kind === 'local') {
    if (action === 'pause' || action === 'resume') set({ snapshot: applyLocal(snapshot, action, now) });
    else await finishLocal(snapshot, action === 'stop');
    return;
  }

  const body: TimerCommand = { id: snapshot.timer.id, version: snapshot.timer.version, mutationId: randomUUID() };
  const elapsed = elapsedSeconds(snapshot, now);
  // Optimistic state shown immediately; replaced by the server response.
  const optimistic: Timer = action === 'pause'
    ? { ...snapshot.timer, status: 'Paused', elapsedSeconds: elapsed, runningSince: null }
    : action === 'resume'
      ? { ...snapshot.timer, status: 'Running', elapsedSeconds: elapsed, runningSince: new Date(now).toISOString() }
      : { ...snapshot.timer, status: action === 'stop' ? 'Stopped' : 'Cancelled', elapsedSeconds: elapsed };
  useTimerStore.setState({ snapshot: adopt(optimistic) ? { kind: 'server', timer: optimistic, receivedAt: now } : null, busy: true });

  try {
    const result = await timerApi.command(action, body);
    set({ snapshot: adopt(result) });
    if (action === 'stop') scheduleSync(300);
  } catch (error) {
    if (error instanceof ApiError && error.transient) {
      // Unreachable: continue on the device from the last confirmed state, applying this command at its real time.
      const local = detach(snapshot);
      if (action === 'pause' || action === 'resume') set({ snapshot: applyLocal(local, action, now) });
      else {
        const segments = local.segments.map(segment => ({ ...segment, end: segment.end ?? now }));
        await finishLocal({ ...local, segments }, action === 'stop');
      }
      return;
    }
    // Version conflict or invalid transition: another device changed the timer. Show the real state.
    set({ snapshot });
    await refreshTimer();
    throw error;
  } finally {
    useTimerStore.setState({ busy: false });
  }
}

/**
 * Applies a command that was given earlier at `at` — e.g. pressed on the home screen widget while the app was closed.
 * Recent commands go through the normal path. Older ones cannot be sent to the server (it stamps commands with their
 * arrival time), so the timer continues on the device with the command applied at its real time, exactly like an
 * undeliverable command; the server session is cancelled once the device saves the entries.
 */
export async function timerCommandAt(action: 'pause' | 'resume' | 'stop', at: number) {
  const { snapshot } = useTimerStore.getState();
  if (!snapshot || !isActive(snapshot)) return;
  const now = Date.now();
  if (now - at < 5000) { await timerCommand(action); return; }
  const local = snapshot.kind === 'local' ? snapshot : detach(snapshot);
  const segments = local.segments.map(segment => ({ ...segment }));
  const open = segments[segments.length - 1];
  if (action === 'resume') {
    if (local.status === 'Running') return;
    segments.push({ start: Math.max(at, open?.end ?? at), end: null });
    set({ snapshot: { ...local, status: 'Running', segments } });
    return;
  }
  if (open && open.end === null) open.end = Math.max(open.start, at);
  if (action === 'stop') { haptics.success(); await finishLocal({ ...local, segments }, true); return; }
  set({ snapshot: { ...local, status: 'Paused', segments } });
}

/** Stops whatever is running and starts the given activity ("Stop and start new"). */
export async function switchTimer(activity: Activity) {
  const { snapshot } = useTimerStore.getState();
  if (isActive(snapshot)) await timerCommand('stop');
  useTimerStore.setState({ foreign: null });
  await startTimer(activity);
}

/**
 * Switches what is being tracked without a stop/start round: the active entry is saved and `activity` starts at the
 * same moment (one server request, POST /timer/switch). Offline or unreachable, both happen on the device at one
 * instant; a server without the endpoint falls back to stop + start. With nothing running it simply starts.
 */
export async function switchActivity(activity: Activity) {
  const { snapshot } = useTimerStore.getState();
  if (!snapshot || !isActive(snapshot)) { await startTimer(activity); return; }
  if (otherClockActive()) throw new ClockBusyError();
  const now = Date.now();
  const newId = randomUUID();
  haptics.success();
  const onDevice = async (local: LocalSnapshot) => {
    const segments = local.segments.map(segment => ({ ...segment, end: segment.end ?? now }));
    await finishLocal({ ...local, segments }, true);
    set({ snapshot: { kind: 'local', id: newId, activity, status: 'Running', startedAt: now, segments: [{ start: now, end: null }] } });
  };
  if (snapshot.kind === 'local') { await onDevice(snapshot); return; }
  useTimerStore.setState({ busy: true });
  try {
    await flushOutbox();
    const timer = await timerApi.switch({ id: snapshot.timer.id, version: snapshot.timer.version, mutationId: randomUUID(), newId, activity });
    set({ snapshot: adopt(timer) });
    scheduleSync(300);
  } catch (error) {
    if (error instanceof ApiError && error.transient) { await onDevice(detach(snapshot)); return; }
    if (error instanceof ApiError && error.status === 404) {
      // A server without /timer/switch (or a session that is gone): stop + start sorts out either case.
      useTimerStore.setState({ busy: false });
      await switchTimer(activity);
      return;
    }
    set({ snapshot });
    await refreshTimer();
    throw error;
  } finally {
    useTimerStore.setState({ busy: false });
  }
}

/** Stops the timer reported by another device. */
export async function stopForeignTimer() {
  const { foreign } = useTimerStore.getState();
  if (!foreign) return;
  try {
    await timerApi.command('stop', { id: foreign.id, version: foreign.version, mutationId: randomUUID() });
    scheduleSync(300);
  } finally {
    useTimerStore.setState({ foreign: null });
    await refreshTimer();
  }
}
