import { randomUUID } from 'expo-crypto';
import type { SQLiteDatabase } from 'expo-sqlite';
import { create } from 'zustand';
import type { Activity, PomodoroSessionInput, PomodoroSessionView, SyncEntityType } from '@/services/api/contracts';
import { useSession } from '@/services/api/session';
import { getDatabase, userKey, writeTransaction } from '@/services/database/db';
import { createEntitiesAtomically, type NewEntity } from '@/services/database/entities';
import { scheduleSync } from '@/services/sync/engine';
import { isActive, localEntry, registerExclusiveClock, segmentEntryId, TimerActiveError, useTimerStore } from '@/features/timer/engine';

/**
 * Pomodoro engine: focus → short break → … → long break every N focus phases.
 *
 * Everything is derived from wall-clock timestamps, never from a ticking interval, so phases that end while the app is
 * in the background (or killed) are completed at their exact end time the next time `advancePomodoro` runs.
 * Each running stretch of a focus phase is saved as a manual time entry tagged `pomodoro` (breaks are not tracked),
 * through the same offline-first sync queue as every other entry. Entry ids are derived from the session id, phase
 * number and stretch, and are written in the same SQLite transaction as the new session state, so a crash or a
 * repeated run never records a phase twice.
 */
export type PomodoroConfig = {
  focusMinutes: number;
  shortBreakMinutes: number;
  longBreakMinutes: number;
  /** A long break follows every N-th completed focus phase. */
  longBreakEvery: number;
  autoStartBreaks: boolean;
  autoStartFocus: boolean;
};

export const defaultPomodoroConfig: PomodoroConfig = {
  focusMinutes: 25, shortBreakMinutes: 5, longBreakMinutes: 15, longBreakEvery: 4, autoStartBreaks: true, autoStartFocus: false,
};

export const POMODORO_TAG = 'pomodoro';

export type PomodoroPhase = 'focus' | 'shortBreak' | 'longBreak';
export type PomodoroSegment = { start: number; end: number | null };
export type PomodoroSession = {
  id: string;
  activity: Activity;
  config: PomodoroConfig;
  phase: PomodoroPhase;
  /** 1-based number of the current phase within the session; part of the entry ids. */
  phaseNumber: number;
  /** `ready`: the phase has not started yet (waiting for the user when auto-start is off). */
  status: 'running' | 'paused' | 'ready';
  /** Running stretches of the current phase. */
  segments: PomodoroSegment[];
  completedFocus: number;
  startedAt: number;
  /** Session totals for its PomodoroSession record (absent in sessions saved by older versions: counted from then on). */
  stats?: SessionStats;
};

/** Focus time saved, break time taken and focus phases ended early, over the whole session. */
export type SessionStats = { focusMs: number; breakMs: number; interrupted: number };
const emptyStats: SessionStats = { focusMs: 0, breakMs: 0, interrupted: 0 };
const recordsMs = (records: FocusRecord[]) => records.reduce((sum, record) => sum + record.end - record.start, 0);

/** Adds the current phase, ending at `at`, to the session totals. `saved`: focus records that will be kept. */
function countPhase(session: PomodoroSession, at: number, saved: FocusRecord[], early: boolean): SessionStats {
  const stats = session.stats ?? emptyStats;
  if (session.phase !== 'focus') return { ...stats, breakMs: stats.breakMs + phaseElapsedMs(session, at) };
  return {
    ...stats, focusMs: stats.focusMs + recordsMs(saved),
    interrupted: stats.interrupted + (early && phaseElapsedMs(session, at) >= MINUTE ? 1 : 0),
  };
}

/** A focus stretch to save as a time entry. */
export type FocusRecord = { id: string; start: number; end: number };

const MINUTE = 60_000;

export function normalizeConfig(config: Partial<PomodoroConfig>): PomodoroConfig {
  const clamp = (value: unknown, min: number, max: number, fallback: number) =>
    typeof value === 'number' && Number.isFinite(value) ? Math.min(max, Math.max(min, Math.round(value))) : fallback;
  return {
    focusMinutes: clamp(config.focusMinutes, 1, 180, defaultPomodoroConfig.focusMinutes),
    shortBreakMinutes: clamp(config.shortBreakMinutes, 1, 60, defaultPomodoroConfig.shortBreakMinutes),
    longBreakMinutes: clamp(config.longBreakMinutes, 1, 120, defaultPomodoroConfig.longBreakMinutes),
    longBreakEvery: clamp(config.longBreakEvery, 1, 12, defaultPomodoroConfig.longBreakEvery),
    autoStartBreaks: config.autoStartBreaks ?? defaultPomodoroConfig.autoStartBreaks,
    autoStartFocus: config.autoStartFocus ?? defaultPomodoroConfig.autoStartFocus,
  };
}

export function phaseLengthMs(session: Pick<PomodoroSession, 'phase' | 'config'>) {
  const { config, phase } = session;
  return (phase === 'focus' ? config.focusMinutes : phase === 'shortBreak' ? config.shortBreakMinutes : config.longBreakMinutes) * MINUTE;
}

export function phaseElapsedMs(session: PomodoroSession, now = Date.now()) {
  return session.segments.reduce((sum, segment) => sum + Math.max(0, (segment.end ?? now) - segment.start), 0);
}

export function phaseRemainingMs(session: PomodoroSession, now = Date.now()) {
  return Math.max(0, phaseLengthMs(session) - phaseElapsedMs(session, now));
}

/** When the running phase ends, or null if it is not running. */
export function phaseEndsAt(session: PomodoroSession) {
  const open = session.segments[session.segments.length - 1];
  if (session.status !== 'running' || !open || open.end !== null) return null;
  const closed = session.segments.slice(0, -1).reduce((sum, segment) => sum + (segment.end! - segment.start), 0);
  return open.start + phaseLengthMs(session) - closed;
}

/** Phase that follows `phase` once `completedFocus` focus phases are done. */
export function phaseAfter(phase: PomodoroPhase, completedFocus: number, config: PomodoroConfig): PomodoroPhase {
  if (phase !== 'focus') return 'focus';
  return completedFocus > 0 && completedFocus % config.longBreakEvery === 0 ? 'longBreak' : 'shortBreak';
}

/** Saved focus stretches of the current phase (stretches under a second are dropped). */
function focusRecords(session: PomodoroSession, now: number): FocusRecord[] {
  if (session.phase !== 'focus') return [];
  return session.segments.flatMap((segment, index) => {
    const end = Math.min(segment.end ?? now, now);
    return end - segment.start >= 1000 ? [{ id: segmentEntryId(session.id, session.phaseNumber * 1000 + index), start: segment.start, end }] : [];
  });
}

function enter(session: PomodoroSession, phase: PomodoroPhase, at: number, start: boolean): PomodoroSession {
  return { ...session, phase, phaseNumber: session.phaseNumber + 1, status: start ? 'running' : 'ready', segments: start ? [{ start: at, end: null }] : [] };
}

const autoStarts = (phase: PomodoroPhase, config: PomodoroConfig) => phase === 'focus' ? config.autoStartFocus : config.autoStartBreaks;

export type Advance = { session: PomodoroSession; records: FocusRecord[]; completed: PomodoroPhase[] };

/** Completes every phase that has ended by `now`, chaining auto-started phases at their exact boundaries. */
export function advance(input: PomodoroSession, now = Date.now()): Advance {
  let session = input;
  const records: FocusRecord[] = [];
  const completed: PomodoroPhase[] = [];
  for (let guard = 0; guard < 500; guard++) {
    const endsAt = phaseEndsAt(session);
    if (endsAt === null || endsAt > now) break;
    const segments = session.segments.map((segment, index) => index === session.segments.length - 1 ? { ...segment, end: endsAt } : segment);
    session = { ...session, segments };
    const phaseRecords = focusRecords(session, endsAt);
    records.push(...phaseRecords);
    session = { ...session, stats: countPhase(session, endsAt, phaseRecords, false) };
    completed.push(session.phase);
    const completedFocus = session.completedFocus + (session.phase === 'focus' ? 1 : 0);
    const next = phaseAfter(session.phase, completedFocus, session.config);
    session = enter({ ...session, completedFocus }, next, endsAt, autoStarts(next, session.config));
  }
  return { session, records, completed };
}

export function createSession(activity: Activity, config: PomodoroConfig, now = Date.now(), id: string = randomUUID()): PomodoroSession {
  return { id, activity, config: normalizeConfig(config), phase: 'focus', phaseNumber: 1, status: 'running', segments: [{ start: now, end: null }], completedFocus: 0, startedAt: now };
}

export function pause(session: PomodoroSession, now = Date.now()): PomodoroSession {
  if (session.status !== 'running') return session;
  return { ...session, status: 'paused', segments: session.segments.map(segment => segment.end === null ? { ...segment, end: now } : segment) };
}

/** Resumes a paused phase or starts a phase that is waiting. */
export function resume(session: PomodoroSession, now = Date.now()): PomodoroSession {
  if (session.status === 'running') return session;
  return { ...session, status: 'running', segments: [...session.segments, { start: now, end: null }] };
}

/**
 * Ends the current phase early. Focus time so far is kept (when at least a minute) but does not count as a completed
 * pomodoro; the next phase starts according to the auto-start settings.
 */
export function skip(session: PomodoroSession, now = Date.now()): Advance {
  const records = partialRecords(session, now);
  const next: PomodoroPhase = session.phase === 'focus' ? 'shortBreak' : 'focus';
  const counted = { ...session, stats: countPhase(session, now, records, true) };
  return { session: enter(counted, next, now, autoStarts(next, session.config)), records, completed: [] };
}

/**
 * Ends the session at `now`: the focus time of the current phase (kept when `save` and at least a minute) and the
 * session's summary record, or null when nothing happened in it.
 */
export function finish(session: PomodoroSession, now: number, save: boolean) {
  const records = save ? partialRecords(session, now) : [];
  const stats = countPhase(session, now, records, true);
  const end = Math.max(now, session.startedAt + 1000);
  const span = Math.floor((end - session.startedAt) / 1000);
  const focusSeconds = Math.min(span, Math.round(stats.focusMs / 1000));
  const summary: PomodoroSessionInput | null = focusSeconds > 0 || session.completedFocus > 0 || stats.interrupted > 0 ? {
    projectId: session.activity.projectId ?? null, projectTaskId: session.activity.projectTaskId ?? null,
    categoryId: session.activity.categoryId ?? null, description: session.activity.description?.trim() || null,
    startedAt: new Date(session.startedAt).toISOString(), endedAt: new Date(end).toISOString(),
    focusSeconds, breakSeconds: Math.min(span - focusSeconds, Math.round(stats.breakMs / 1000)),
    completedRounds: session.completedFocus, interruptedRounds: stats.interrupted,
    focusMinutes: session.config.focusMinutes, shortBreakMinutes: session.config.shortBreakMinutes, longBreakMinutes: session.config.longBreakMinutes,
  } : null;
  return { records, summary };
}

/** Focus time of an interrupted phase: kept only when it adds up to at least a minute. */
export function partialRecords(session: PomodoroSession, now = Date.now()) {
  const records = focusRecords(session, now);
  return records.reduce((sum, record) => sum + record.end - record.start, 0) >= MINUTE ? records : [];
}

// ---------------------------------------------------------------------------------------------------------------
// Store and persistence (per account, in the local kv table).

type FocusStore = { hydrated: boolean; session: PomodoroSession | null; config: PomodoroConfig; busy: boolean };
export const usePomodoro = create<FocusStore>(() => ({ hydrated: false, session: null, config: defaultPomodoroConfig, busy: false }));

const owner = () => useSession.getState().ownerId;
const sessionKey = (ownerId: string) => userKey(ownerId, 'pomodoro');
export const pomodoroConfigKey = 'pomodoroConfig';

async function writeKv(db: SQLiteDatabase, key: string, value: unknown) {
  if (value === null) await db.runAsync('DELETE FROM kv WHERE key = ?', key);
  else await db.runAsync('INSERT INTO kv (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', key, JSON.stringify(value));
}

export async function hydratePomodoro() {
  const ownerId = owner();
  if (!ownerId) { usePomodoro.setState({ hydrated: true, session: null }); return; }
  try {
    const db = await getDatabase();
    const read = async <T,>(key: string) => {
      const row = await db.getFirstAsync<{ value: string }>('SELECT value FROM kv WHERE key = ?', key);
      return row ? JSON.parse(row.value) as T : null;
    };
    const session = await read<PomodoroSession>(sessionKey(ownerId));
    const config = await read<Partial<PomodoroConfig>>(userKey(ownerId, pomodoroConfigKey));
    usePomodoro.setState({ hydrated: true, session, config: normalizeConfig(config ?? {}) });
  } catch {
    usePomodoro.setState({ hydrated: true });
  }
  await advancePomodoro();
}

export function resetPomodoroStore() {
  usePomodoro.setState({ hydrated: false, session: null, config: defaultPomodoroConfig, busy: false });
}

/** Focus stretches are saved exactly like offline timer stretches, tagged so pomodoro time can be told apart. */
function toEntry(session: PomodoroSession, record: FocusRecord): NewEntity<'TimeEntry'> {
  const tags = [...new Set([...(session.activity.tags ?? []), POMODORO_TAG])];
  return localEntry(record.id, { ...session.activity, tags }, record.start, record.end);
}

/** The finished session's summary, synced as a PomodoroSession (its id is the session id, so a retry is a no-op). */
function sessionRecord(id: string, input: PomodoroSessionInput): NewEntity<'PomodoroSession'> {
  const view: PomodoroSessionView = { id, data: input, version: 0, createdAt: input.endedAt, updatedAt: input.endedAt };
  return { type: 'PomodoroSession', id, input, view };
}

// The timer and the pomodoro never record at the same time.
registerExclusiveClock(() => !!usePomodoro.getState().session);

type Listener = (completed: PomodoroPhase[], session: PomodoroSession | null) => void;
const transitionListeners = new Set<Listener>();
/** Fired after phases complete (for haptics and sounds); `completed` is empty for user actions. */
export function onPomodoroChange(listener: Listener) {
  transitionListeners.add(listener);
  return () => { transitionListeners.delete(listener); };
}

/** Saves focus records and the next state in one transaction (records first: ids are deterministic). */
let chain: Promise<unknown> = Promise.resolve();
function commit(next: PomodoroSession | null, records: FocusRecord[], basis: PomodoroSession | null, completed: PomodoroPhase[] = [],
  summary: PomodoroSessionInput | null = null) {
  const run = chain.then(async () => {
    const ownerId = owner();
    if (!ownerId) return;
    const entries: NewEntity<SyncEntityType>[] = basis ? records.map(record => toEntry(basis, record)) : [];
    if (basis && summary) entries.push(sessionRecord(basis.id, summary));
    if (entries.length) await createEntitiesAtomically(ownerId, entries, tx => writeKv(tx, sessionKey(ownerId), next));
    else await writeTransaction(tx => writeKv(tx, sessionKey(ownerId), next));
    usePomodoro.setState({ session: next });
    if (entries.length) scheduleSync(1500);
    transitionListeners.forEach(listener => listener(completed, next));
  });
  chain = run.catch(() => undefined);
  return run;
}

/** Applies elapsed time. Safe to call any time (foreground, timers, app start). */
export function advancePomodoro(now = Date.now()) {
  const { session } = usePomodoro.getState();
  if (!session) return Promise.resolve();
  const result = advance(session, now);
  if (!result.completed.length) return Promise.resolve();
  // Records belong to the phases that just ended, whose activity is the session's.
  return commit(result.session, result.records, session, result.completed);
}

export class PomodoroActiveError extends Error {
  constructor() { super('pomodoro_active'); }
}

export async function startPomodoro(activity: Activity, config = usePomodoro.getState().config) {
  await advancePomodoro();
  if (usePomodoro.getState().session) throw new PomodoroActiveError();
  const timer = useTimerStore.getState();
  if (isActive(timer.snapshot) || timer.foreign) throw new TimerActiveError();
  await commit(createSession(activity, config), [], null);
}

/*
 * User actions take an optional moment `at` (default: now). A command recorded earlier — e.g. pressed on the home
 * screen widget while the app was closed — is applied at its real time: phases are completed up to `at`, the action
 * is applied at `at`, and the session then catches up to now. Times in the future are clamped to now.
 */
const moment = (at?: number) => Math.min(at ?? Date.now(), Date.now());

export async function pausePomodoro(at?: number) {
  const when = moment(at);
  await advancePomodoro(when);
  const { session } = usePomodoro.getState();
  if (session) await commit(pause(session, when), [], session);
  await advancePomodoro();
}

export async function resumePomodoro(at?: number) {
  const when = moment(at);
  await advancePomodoro(when);
  const { session } = usePomodoro.getState();
  if (session) await commit(resume(session, when), [], session);
  await advancePomodoro();
}

export async function skipPomodoroPhase(at?: number) {
  const when = moment(at);
  await advancePomodoro(when);
  const { session } = usePomodoro.getState();
  if (!session) return;
  const result = skip(session, when);
  await commit(result.session, result.records, session);
  await advancePomodoro();
}

/** Ends the session, keeping focus time of the current phase when `save` and at least a minute long. */
export async function stopPomodoro(save = true, at?: number) {
  const when = moment(at);
  await advancePomodoro(when);
  const { session } = usePomodoro.getState();
  if (!session) return;
  const { records, summary } = finish(session, when, save);
  await commit(null, records, session, [], summary);
}

export async function savePomodoroConfig(config: PomodoroConfig) {
  const ownerId = owner();
  const value = normalizeConfig(config);
  usePomodoro.setState({ config: value });
  if (ownerId) await writeTransaction(tx => writeKv(tx, userKey(ownerId, pomodoroConfigKey), value));
}
