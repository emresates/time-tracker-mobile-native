import { useQuery } from '@tanstack/react-query';
import { Platform } from 'react-native';
import { create } from 'zustand';
import { usePomodoro, POMODORO_TAG } from '@/features/focus/pomodoro';
import { notificationPermission } from '@/features/notifications/os';
import { useNotificationSettings } from '@/features/notifications/settings';
import { useSession } from '@/services/api/session';
import { getDatabase, kvGetJson, kvSetJson, userKey } from '@/services/database/db';
import { tourStatus, type TourFacts, type TourFlags, type TourStepId } from './tourModel';

export * from './tourModel';

/** `walkthrough`: the Today coach marks were shown (they start by themselves once). */
type Stored = { flags: TourFlags; dismissed: boolean; walkthrough?: boolean };
type TourState = Omit<Stored, 'walkthrough'> & {
  walkthrough: boolean;
  ownerId: string | null;
  loaded: boolean;
  /** Step the user asked to be shown; its screen displays a hint until it is done. */
  active: TourStepId | null;
};

export const useTour = create<TourState>(() => ({ ownerId: null, loaded: false, flags: {}, dismissed: false, walkthrough: false, active: null }));

const KEY = 'tour';

export async function loadTour(ownerId: string) {
  const stored = await kvGetJson<Stored>(userKey(ownerId, KEY)).catch(() => null);
  useTour.setState({ ownerId, loaded: true, flags: stored?.flags ?? {}, dismissed: stored?.dismissed ?? false, walkthrough: stored?.walkthrough ?? false, active: null });
}

async function persist() {
  const { ownerId, flags, dismissed, walkthrough } = useTour.getState();
  if (ownerId) await kvSetJson(userKey(ownerId, KEY), { flags, dismissed, walkthrough } satisfies Stored);
}

export function markTourStep(step: TourStepId) {
  const { loaded, flags } = useTour.getState();
  if (!loaded || flags[step]) return;
  useTour.setState({ flags: { ...flags, [step]: true } });
  void persist();
}

export function setTourDismissed(dismissed: boolean) {
  useTour.setState({ dismissed, active: null });
  void persist();
}

/** Starts over: only the manual ticks are cleared; steps backed by data stay done. */
export function restartTour() {
  useTour.setState({ flags: {}, dismissed: false, active: null });
  void persist();
}

export function markWalkthroughSeen() {
  if (useTour.getState().walkthrough) return;
  useTour.setState({ walkthrough: true });
  void persist();
}

export const setActiveTourStep = (active: TourStepId | null) => useTour.setState({ active });

async function readFacts(ownerId: string): Promise<Omit<TourFacts, 'pomodoroRunning' | 'notificationsGranted' | 'notificationsEnabled'>> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<{ entity_type: string; count: number }>(
    `SELECT entity_type, COUNT(*) AS count FROM entities WHERE owner_id = ? AND deleted = 0
       AND entity_type IN ('TimeEntry', 'Project', 'PlannerItem', 'PlannerSeries') GROUP BY entity_type`, ownerId);
  const count = (type: string) => rows.find(row => row.entity_type === type)?.count ?? 0;
  const pomodoro = await db.getFirstAsync<{ found: number }>(
    `SELECT 1 AS found FROM entities WHERE owner_id = ? AND deleted = 0 AND entity_type = 'TimeEntry' AND instr(payload, ?) > 0 LIMIT 1`,
    ownerId, `"${POMODORO_TAG}"`);
  return { entries: count('TimeEntry'), projects: count('Project'), plannerBlocks: count('PlannerItem') + count('PlannerSeries'), pomodoroEntries: pomodoro ? 1 : 0 };
}

/** Live tour progress. Data counts refresh with local changes (see bindLocalInvalidation). */
export function useTourProgress() {
  const ownerId = useSession(state => state.ownerId);
  const flags = useTour(state => state.flags);
  const pomodoroRunning = usePomodoro(state => !!state.session);
  const notificationsEnabled = useNotificationSettings(state => state.settings.enabled);
  const data = useQuery({ queryKey: ['tour', ownerId], enabled: !!ownerId, queryFn: () => readFacts(ownerId!) });
  const permission = useQuery({ queryKey: ['notifications', 'permission'], queryFn: notificationPermission });
  const facts: TourFacts | null = data.data ? {
    ...data.data, pomodoroRunning, notificationsEnabled, notificationsGranted: permission.data === 'granted',
  } : null;
  return { ...tourStatus(facts, flags, Platform.OS), ready: !!facts };
}
