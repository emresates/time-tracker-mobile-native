import type { TimeEntry } from '../../services/api/contracts';

export function recordedOn(entries: TimeEntry[], start: Date, end: Date) {
  return entries.reduce((total, entry) => {
    const started = Date.parse(entry.startedAt);
    const ended = Date.parse(entry.endedAt);
    const overlap = Math.min(ended, end.getTime()) - Math.max(started, start.getTime());
    if (overlap <= 0 || ended <= started) return total;
    return total + entry.durationSeconds * (overlap / (ended - started));
  }, 0);
}

export function projectBreakdown(entries: TimeEntry[], start: Date, end: Date) {
  const totals = new Map<string | null, number>();
  for (const entry of entries) {
    const key = entry.activity.projectId ?? null;
    totals.set(key, (totals.get(key) ?? 0) + recordedOn([entry], start, end));
  }
  return [...totals].filter(([, duration]) => duration > 0).sort((a, b) => b[1] - a[1]);
}
