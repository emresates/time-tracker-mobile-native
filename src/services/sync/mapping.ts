import type { EntityByType, InputByType, SyncEntityType } from '../api/contracts';

/** Extracts the writable input from a server view, e.g. to resend a local version after a conflict. */
export function inputFromView<K extends SyncEntityType>(type: K, view: EntityByType[K]): InputByType[K] {
  if (type === 'TimeEntry') {
    const entry = view as EntityByType['TimeEntry'];
    return { startedAt: entry.startedAt, endedAt: entry.endedAt, activity: entry.activity, ...trackedDuration(entry) } as InputByType[K];
  }
  return (view as EntityByType[Exclude<SyncEntityType, 'TimeEntry'>]).data as InputByType[K];
}

/**
 * The explicit duration to resend with an entry: needed whenever it differs from the interval (a merged manual entry
 * without its gaps, a split part of a paused timer entry), otherwise the server would count the whole interval again.
 */
export function trackedDuration(entry: EntityByType['TimeEntry']): { durationSeconds?: number } {
  const span = Math.floor((Date.parse(entry.endedAt) - Date.parse(entry.startedAt)) / 1000);
  return entry.durationSeconds !== span && entry.durationSeconds > 0 ? { durationSeconds: entry.durationSeconds } : {};
}

/** Human-readable label for an entity, used in sync issue lists. */
export function entityLabel(type: SyncEntityType, view: unknown): string {
  if (!view || typeof view !== 'object') return '';
  if (type === 'TimeEntry') return (view as EntityByType['TimeEntry']).activity?.description ?? '';
  if (type === 'ProjectTask' || type === 'PlannerItem' || type === 'PlannerSeries' || type === 'PlannerOccurrence') {
    return (view as { data?: { title?: string | null } }).data?.title ?? '';
  }
  if (type === 'Goal') return (view as EntityByType['Goal']).data?.title ?? '';
  if (type === 'PomodoroSession') return (view as EntityByType['PomodoroSession']).data?.description ?? '';
  return (view as EntityByType['Category' | 'Project' | 'DayTemplate']).data?.name ?? '';
}
