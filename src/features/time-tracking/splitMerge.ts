// Splitting one time entry in two and merging entries of the same activity. The plans are pure (covered by Node tests);
// applying them writes every change and its queued mutations in one SQLite transaction.
import type { Activity, TimeEntry, TimeEntryInput } from '../../services/api/contracts';

/** Each part of a split keeps at least this much wall-clock time. */
export const MIN_PART_MS = 60_000;
/** Entries further apart than this are not offered for merging. */
export const MERGE_GAP_MS = 4 * 3_600_000;
const MAX_SPAN_MS = 31 * 86_400_000;

type Part = { input: TimeEntryInput; view: TimeEntry };

/** Earliest and latest allowed split moments (each part at least a minute long), or null when the entry is too short. */
export function splitBounds(entry: Pick<TimeEntry, 'startedAt' | 'endedAt'>) {
  const start = Date.parse(entry.startedAt);
  const end = Date.parse(entry.endedAt);
  return end - start >= 2 * MIN_PART_MS ? { min: start + MIN_PART_MS, max: end - MIN_PART_MS } : null;
}

/**
 * Splits `entry` at `at`: the entry keeps [start, at) with its activity, a new manual entry takes [at, end) with
 * `nextActivity`. Tracked seconds are shared in proportion to wall-clock time, so a paused timer entry stays as long as
 * it was in total (its pauses are spread evenly, as everywhere else in the app).
 */
export function planSplit(entry: TimeEntry, at: number, nextActivity: Activity, newId: string, now: string): { first: Part; second: Part } {
  const bounds = splitBounds(entry);
  if (!bounds || at < bounds.min || at > bounds.max) throw new RangeError('split_out_of_range');
  const start = Date.parse(entry.startedAt);
  const end = Date.parse(entry.endedAt);
  const firstSeconds = Math.max(1, Math.min(entry.durationSeconds - 1, Math.floor(entry.durationSeconds * (at - start) / (end - start))));
  const secondSeconds = Math.max(1, entry.durationSeconds - firstSeconds);
  const middle = new Date(at).toISOString();
  return {
    first: {
      input: { startedAt: entry.startedAt, endedAt: middle, activity: entry.activity, durationSeconds: firstSeconds },
      view: { ...entry, endedAt: middle, durationSeconds: firstSeconds, updatedAt: now },
    },
    second: {
      input: { startedAt: middle, endedAt: entry.endedAt, activity: nextActivity, durationSeconds: secondSeconds },
      view: {
        id: newId, version: 0, createdAt: now, updatedAt: now, activity: nextActivity, startedAt: middle, endedAt: entry.endedAt,
        durationSeconds: secondSeconds, source: 'Manual',
      },
    },
  };
}

const norm = (value: string | null | undefined) => (value ?? '').trim().toLocaleLowerCase();

/** Same project, task, category and description. */
export function sameActivity(a: Activity, b: Activity) {
  return (a.projectId ?? null) === (b.projectId ?? null) && (a.projectTaskId ?? null) === (b.projectTaskId ?? null)
    && (a.categoryId ?? null) === (b.categoryId ?? null) && norm(a.description) === norm(b.description);
}

/** Whether a set of entries can become one: same activity, no overlaps, gaps of at most 4 h, at most 31 days overall. */
export function canMerge(entries: TimeEntry[]) {
  if (entries.length < 2) return false;
  const sorted = [...entries].sort((a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt));
  if (!sorted.every(entry => sameActivity(entry.activity, sorted[0].activity))) return false;
  for (let index = 1; index < sorted.length; index++) {
    const gap = Date.parse(sorted[index].startedAt) - Date.parse(sorted[index - 1].endedAt);
    if (gap < 0 || gap > MERGE_GAP_MS) return false;
  }
  return Date.parse(sorted[sorted.length - 1].endedAt) - Date.parse(sorted[0].startedAt) <= MAX_SPAN_MS;
}

/** Entries that `entry` could be merged with, nearest first. */
export function mergeCandidates(entry: TimeEntry, others: TimeEntry[]) {
  const start = Date.parse(entry.startedAt);
  return others
    .filter(other => other.id !== entry.id && canMerge([entry, other]))
    .sort((a, b) => Math.abs(Date.parse(a.startedAt) - start) - Math.abs(Date.parse(b.startedAt) - start));
}

/**
 * One manual entry from first start to last end, tracking the sum of the parts (the gaps between them do not count).
 * Tags are combined; the description of the earliest entry that has one is kept.
 */
export function planMerge(entries: TimeEntry[], newId: string, now: string): Part & { removed: string[] } {
  if (!canMerge(entries)) throw new RangeError('cannot_merge');
  const sorted = [...entries].sort((a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt));
  const tags = [...new Set(sorted.flatMap(entry => entry.activity.tags ?? []))];
  const activity: Activity = {
    ...sorted[0].activity, tags,
    description: sorted.map(entry => entry.activity.description?.trim()).find(Boolean) ?? null,
  };
  const startedAt = sorted[0].startedAt;
  const endedAt = sorted.reduce((latest, entry) => (Date.parse(entry.endedAt) > Date.parse(latest) ? entry.endedAt : latest), sorted[0].endedAt);
  const durationSeconds = sorted.reduce((sum, entry) => sum + entry.durationSeconds, 0);
  return {
    input: { startedAt, endedAt, activity, durationSeconds },
    view: { id: newId, version: 0, createdAt: now, updatedAt: now, activity, startedAt, endedAt, durationSeconds, source: 'Manual' },
    removed: sorted.map(entry => entry.id),
  };
}
