import { addDays, addMonths, startOfDay, startOfMonth, startOfWeek } from 'date-fns';
import { weekDays, type WeekDay } from '@/services/api/contracts';

export type WeekStart = 0 | 1 | 2 | 3 | 4 | 5 | 6;

export const weekStartIndex = (day: WeekDay | undefined): WeekStart => (day ? weekDays.indexOf(day) : 1) as WeekStart;

/** Local calendar day key, "YYYY-MM-DD". Planner items are keyed by local day. */
export function dayKey(date: Date) {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function fromDayKey(key: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key);
  if (!match) return startOfDay(new Date());
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return Number.isFinite(date.getTime()) ? date : startOfDay(new Date());
}

export type Period = 'day' | 'week' | 'month' | 'year';

/** Half-open local range [start, end) for the period containing `anchor`. */
export function periodRange(period: Period, anchor: Date, weekStartsOn: WeekStart) {
  if (period === 'day') { const start = startOfDay(anchor); return { start, end: addDays(start, 1) }; }
  if (period === 'week') { const start = startOfWeek(anchor, { weekStartsOn }); return { start, end: addDays(start, 7) }; }
  if (period === 'month') { const start = startOfMonth(anchor); return { start, end: addMonths(start, 1) }; }
  const start = new Date(anchor.getFullYear(), 0, 1);
  return { start, end: new Date(anchor.getFullYear() + 1, 0, 1) };
}

export function shiftPeriod(period: Period, anchor: Date, amount: number) {
  if (period === 'day') return addDays(anchor, amount);
  if (period === 'week') return addDays(anchor, amount * 7);
  if (period === 'month') return addMonths(anchor, amount);
  return new Date(anchor.getFullYear() + amount, anchor.getMonth(), 1);
}

/** Days in [start, end) as local midnights. Safe across DST changes. */
export function daysBetween(start: Date, end: Date) {
  const days: Date[] = [];
  for (let day = startOfDay(start); day < end; day = addDays(day, 1)) days.push(day);
  return days;
}

/** ISO date ("YYYY-MM-DD") used by the backend for DateOnly fields. */
export const toDateOnly = dayKey;
