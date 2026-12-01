import { randomUUID } from 'expo-crypto';
import { create } from 'zustand';
import { timerApi } from '@/services/api';
import type { Activity, Timer, TimerAction, TimerCommand, TimeEntry, TimeEntryInput } from '@/services/api/contracts';
import { ApiError } from '@/services/api/http';
import { useSession } from '@/services/api/session';
import { getDatabase } from '@/services/database/db';
import { saveEntity } from '@/services/database/entities';
import { scheduleSync } from '@/services/sync/engine';
import { haptics } from '@/utils/haptics';

/**
 * Timer state machine.
 *
 * - `server`: the backend owns the session. Elapsed time is `elapsedSeconds` at `receivedAt` plus wall time since,
 *   so nothing depends on a JS interval running in the background.
 * - `local`: started while the API was unreachable. Segments are tracked on the device and, when stopped, become
 *   manual time entries (one per running segment) through the sync queue. The backend timer API has no client
 *   timestamps, so replaying start/stop later would record the wrong times.
 *
 * Commands for a server timer that cannot be delivered are kept in a persistent outbox and retried with the same
 * mutation id, which the backend treats idempotently.
 */
export type LocalSegment = { start: number; end: number | null };
export type TimerSnapshot =
  | { kind: 'server'; timer: Timer; receivedAt: number }
  | { kind: 'local'; id: string; activity: Activity; status: 'Running' | 'Paused'; startedAt: number; segments: LocalSegment[] };
type OutboxCommand = { action: TimerAction; body: TimerCommand; queuedAt: number };
type Persisted = { snapshot: TimerSnapshot | null; outbox: OutboxCommand[] };

type TimerStore = {
  hydrated: boolean;
  snapshot: TimerSnapshot | null;
  outbox: OutboxCommand[];
  /** A running timer on the server that is not the one shown here (e.g. started on another device while offline). */
  foreign: Timer | null;
  busy: boolean;
};

export const useTimerStore = create<TimerStore>(() => ({ hydrated: false, snapshot: null, outbox: [], foreign: null, busy: false }));

export class TimerActiveError extends Error {
  constructor() { super('timer_active'); }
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

async function persist() {
  const owner = ownerId();
  if (!owner) return;
  const { snapshot, outbox } = useTimerStore.getState();
  const db = await getDatabase();
  const payload: Persisted = { snapshot, outbox };
  await db.runAsync('INSERT INTO timer_state (owner_id, payload) VALUES (?, ?) ON CONFLICT(owner_id) DO UPDATE SET payload = excluded.payload',
    owner, JSON.stringify(payload));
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
    useTimerStore.setState({ hydrated: true, snapshot: stored?.snapshot ?? null, outbox: stored?.outbox ?? [], foreign: null });
  } catch {
    useTimerStore.setState({ hydrated: true });
  }
}

export function resetTimerStore() {
  useTimerStore.setState({ hydrated: false, snapshot: null, outbox: [], foreign: null, busy: false });
}

function adopt(timer: Timer | null) {
  if (!timer || timer.status === 'Stopped' || timer.status === 'Cancelled') return null;
  return { kind: 'server' as const, timer, receivedAt: Date.now() };
}

/** Delivers queued commands in order. Stops at the first transport failure and keeps the rest. */
export async function flushOutbox() {
  let { outbox } = useTimerStore.getState();
  while (outbox.length) {
    const [next, ...rest] = outbox;
    try {
      await timerApi.command(next.action, next.body);
      if (next.action === 'stop') scheduleSync(300);
    } catch (error) {
      if (error instanceof ApiError && error.transient) return false;
      // Rejected (already stopped elsewhere, version changed …): drop it; refresh shows the real state.
    }
    outbox = rest;
    set({ outbox });
  }
  return true;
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
  if (snapshot?.kind === 'local') {
    if (server && server.id === snapshot.id) {
      // The start request did reach the server before the connection dropped.
      set({ snapshot: adopt(server), foreign: null });
    } else {
      useTimerStore.setState({ foreign: server && (server.status === 'Running' || server.status === 'Paused') ? server : null });
    }
    return;
  }
  set({ snapshot: adopt(server), foreign: null });
}

export async function startTimer(activity: Activity) {
  const state = useTimerStore.getState();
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

async function convertLocal(snapshot: Extract<TimerSnapshot, { kind: 'local' }>) {
  const owner = ownerId();
  if (!owner) return;
  const now = Date.now();
  for (const segment of snapshot.segments) {
    const end = segment.end ?? now;
    if (end - segment.start < 1000) continue;
    const id = randomUUID();
    const startedAt = new Date(segment.start).toISOString();
    const endedAt = new Date(end).toISOString();
    const input: TimeEntryInput = { startedAt, endedAt, activity: snapshot.activity };
    const view: TimeEntry = {
      id, version: 0, createdAt: endedAt, updatedAt: endedAt, activity: snapshot.activity, startedAt, endedAt,
      durationSeconds: Math.floor((end - segment.start) / 1000), source: 'Manual',
    };
    await saveEntity(owner, 'TimeEntry', id, 'Create', input, view);
  }
}

export async function timerCommand(action: TimerAction) {
  const { snapshot, outbox } = useTimerStore.getState();
  if (!snapshot || !isActive(snapshot)) return;
  const now = Date.now();

  if (snapshot.kind === 'local') {
    const segments = snapshot.segments.map(segment => ({ ...segment }));
    const open = segments[segments.length - 1];
    if (action === 'pause' && open && open.end === null) { open.end = now; set({ snapshot: { ...snapshot, status: 'Paused', segments } }); }
    if (action === 'resume' && snapshot.status === 'Paused') { segments.push({ start: now, end: null }); set({ snapshot: { ...snapshot, status: 'Running', segments } }); }
    if (action === 'stop') { await convertLocal(snapshot); set({ snapshot: null, foreign: useTimerStore.getState().foreign }); haptics.success(); }
    if (action === 'cancel') set({ snapshot: null });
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
  set({ snapshot: adopt(optimistic) ? { kind: 'server', timer: optimistic, receivedAt: now } : null, busy: true });
  if (action === 'stop') haptics.success(); else haptics.selection();

  try {
    if (outbox.length) {
      // Earlier commands must land first; queue behind them.
      set({ outbox: [...outbox, { action, body, queuedAt: now }] });
      await flushOutbox();
      return;
    }
    const result = await timerApi.command(action, body);
    set({ snapshot: adopt(result) });
    if (action === 'stop') scheduleSync(300);
  } catch (error) {
    if (error instanceof ApiError && error.transient) {
      set({ outbox: [...useTimerStore.getState().outbox, { action, body, queuedAt: now }] });
      return;
    }
    // Version conflict or invalid transition: another device changed the timer. Show the real state.
    await refreshTimer();
    throw error;
  } finally {
    useTimerStore.setState({ busy: false });
  }
}

/** Stops whatever is running and starts the given activity ("Stop and start new"). */
export async function switchTimer(activity: Activity) {
  const { snapshot } = useTimerStore.getState();
  if (isActive(snapshot)) await timerCommand('stop');
  useTimerStore.setState({ foreign: null });
  await startTimer(activity);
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
