import { matchesFilters, secondsWithin, type ReportEntry, type ReportQuery } from '@/features/analytics/report';
import { zonedTimeToInstant, addDaysToDayKey } from '@/features/notifications/zone';

/** A project's rate as the app uses it (projects without both a rate and a currency earn nothing). */
export type ProjectRate = { id: string; hourlyRate: number | null | undefined; currency: string | null | undefined };

export type EarningsRow = { projectId: string; currency: string; rate: number; seconds: number; amount: number };
export type Earnings = { rows: EarningsRow[]; totals: { currency: string; amount: number; seconds: number }[] };

export const commonCurrencies = ['TRY', 'USD', 'EUR', 'GBP'] as const;

/** Parses a typed rate ("1.250,50", "1250.5", "40"): null when empty, NaN when invalid. */
export function parseRate(text: string): number | null {
  const trimmed = text.trim().replace(/\s/g, '');
  if (!trimmed) return null;
  // The last "," or "." is the decimal separator; the other one groups thousands.
  const lastSeparator = Math.max(trimmed.lastIndexOf(','), trimmed.lastIndexOf('.'));
  const normalized = lastSeparator >= 0 && trimmed.length - lastSeparator - 1 <= 2
    ? trimmed.slice(0, lastSeparator).replace(/[.,]/g, '') + '.' + trimmed.slice(lastSeparator + 1)
    : trimmed.replace(/[.,]/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(normalized)) return Number.NaN;
  const value = Number(normalized);
  return value <= 1_000_000 ? value : Number.NaN;
}

/** Amounts are rounded to cents per project, and totals add the rounded rows (what the user sees adds up). */
const cents = (value: number) => Math.round(value * 100) / 100;

/**
 * Earnings in [from, to] (local calendar days, inclusive): tracked seconds of each paid project × its hourly rate.
 * Paused entries count their tracked time, spread over their span like the analytics report does.
 */
export function computeEarnings(entries: ReportEntry[], projects: ProjectRate[], range: { from: string; to: string; timeZone: string },
  filters: Pick<ReportQuery, 'projectIds' | 'categoryIds' | 'tags'> = {}): Earnings {
  const start = zonedTimeToInstant(range.from, 0, range.timeZone);
  const end = zonedTimeToInstant(addDaysToDayKey(range.to, 1), 0, range.timeZone);
  const paid = new Map(projects.filter(project => (project.hourlyRate ?? 0) > 0 && project.currency).map(project => [project.id, project]));
  const seconds = new Map<string, number>();
  for (const entry of entries) {
    const projectId = entry.activity.projectId;
    if (!projectId || !paid.has(projectId) || !matchesFilters(entry, filters)) continue;
    const within = secondsWithin(entry, start, end);
    if (within > 0) seconds.set(projectId, (seconds.get(projectId) ?? 0) + within);
  }
  const rows = [...seconds].map(([projectId, total]) => {
    const project = paid.get(projectId)!;
    const rate = project.hourlyRate!;
    return { projectId, currency: project.currency!, rate, seconds: Math.round(total), amount: cents(total / 3600 * rate) };
  }).sort((a, b) => a.currency.localeCompare(b.currency) || b.amount - a.amount || a.projectId.localeCompare(b.projectId));
  const totals = new Map<string, { currency: string; amount: number; seconds: number }>();
  for (const row of rows) {
    const total = totals.get(row.currency) ?? { currency: row.currency, amount: 0, seconds: 0 };
    total.amount = cents(total.amount + row.amount);
    total.seconds += row.seconds;
    totals.set(row.currency, total);
  }
  return { rows, totals: [...totals.values()].sort((a, b) => b.amount - a.amount) };
}
