// Recurrence engine for planner series. Pure and deterministic (no React Native imports): covered by Node tests.
// The rule is a subset of RFC 5545 RRULE (FREQ, INTERVAL, BYDAY, UNTIL, COUNT) so the same data can later be
// synchronised with a backend that expands occurrences server-side (see BACKEND_INTEGRATION.md).

export type Frequency = 'daily' | 'weekly' | 'monthly' | 'yearly';

export type RecurrenceRule = {
  freq: Frequency;
  /** Every N days/weeks/months/years (>= 1). */
  interval: number;
  /** Weekly only: weekdays 0 (Sunday) … 6 (Saturday). Defaults to the start date's weekday. */
  byWeekday?: number[] | null;
  /** Last possible occurrence date ("YYYY-MM-DD", inclusive). */
  until?: string | null;
  /** Maximum number of occurrences, counted from the start date. */
  count?: number | null;
};

export type RecurrencePreset = 'daily' | 'weekdays' | 'weekends' | 'weekly' | 'monthly' | 'yearly' | 'custom';

const DAY = 86_400_000;

/** Day key → UTC midnight in ms. Day arithmetic on UTC never crosses a DST change. */
export function keyToUtc(key: string) {
  const [y, m, d] = key.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
}

export function utcToKey(ms: number) {
  const date = new Date(ms);
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-${String(date.getUTCDate()).padStart(2, '0')}`;
}

export const addDaysToKey = (key: string, days: number) => utcToKey(keyToUtc(key) + days * DAY);
export const weekdayOfKey = (key: string) => new Date(keyToUtc(key)).getUTCDay();

export function presetRule(preset: RecurrencePreset, startDate: string): RecurrenceRule {
  switch (preset) {
    case 'daily': return { freq: 'daily', interval: 1 };
    case 'weekdays': return { freq: 'weekly', interval: 1, byWeekday: [1, 2, 3, 4, 5] };
    case 'weekends': return { freq: 'weekly', interval: 1, byWeekday: [0, 6] };
    case 'weekly': return { freq: 'weekly', interval: 1, byWeekday: [weekdayOfKey(startDate)] };
    case 'monthly': return { freq: 'monthly', interval: 1 };
    case 'yearly': return { freq: 'yearly', interval: 1 };
    default: return { freq: 'weekly', interval: 1, byWeekday: [weekdayOfKey(startDate)] };
  }
}

/** Best matching preset for display and for the picker's initial selection. */
export function presetOf(rule: RecurrenceRule): RecurrencePreset {
  const days = [...(rule.byWeekday ?? [])].sort().join(',');
  if (rule.interval !== 1) return 'custom';
  if (rule.freq === 'daily') return 'daily';
  if (rule.freq === 'monthly') return 'monthly';
  if (rule.freq === 'yearly') return 'yearly';
  if (days === '1,2,3,4,5') return 'weekdays';
  if (days === '0,6') return 'weekends';
  if ((rule.byWeekday ?? []).length <= 1) return 'weekly';
  return 'custom';
}

export function normalizeRule(rule: RecurrenceRule, startDate: string): RecurrenceRule {
  const interval = Math.max(1, Math.min(365, Math.round(rule.interval || 1)));
  const byWeekday = rule.freq === 'weekly'
    ? [...new Set((rule.byWeekday?.length ? rule.byWeekday : [weekdayOfKey(startDate)]).filter(day => day >= 0 && day <= 6))].sort()
    : null;
  return {
    freq: rule.freq, interval, byWeekday,
    until: rule.until && rule.until >= startDate ? rule.until : null,
    count: rule.count && rule.count > 0 ? Math.min(10_000, Math.round(rule.count)) : null,
  };
}

/**
 * Occurrence dates of a series within [fromKey, toKey] (inclusive), in order.
 * Generation always starts at `startDate` so COUNT is respected; iteration is capped for safety.
 */
export function occurrenceDates(startDate: string, input: RecurrenceRule, fromKey: string, toKey: string): string[] {
  const rule = normalizeRule(input, startDate);
  const last = rule.until && rule.until < toKey ? rule.until : toKey;
  if (last < startDate || last < fromKey) return [];
  const result: string[] = [];
  let produced = 0;
  const emit = (key: string) => {
    if (key < startDate || key > last) return key > last;
    produced += 1;
    if (key >= fromKey) result.push(key);
    return rule.count !== null && rule.count !== undefined && produced >= rule.count;
  };
  const start = keyToUtc(startDate);
  const startDay = new Date(start);

  if (rule.freq === 'daily') {
    for (let step = 0; step < 200_000; step++) {
      if (emit(utcToKey(start + step * rule.interval * DAY))) break;
    }
  } else if (rule.freq === 'weekly') {
    // Weeks start on Monday (RFC 5545 default WKST=MO); interval counts whole weeks from the start's week.
    const mondayOffset = (startDay.getUTCDay() + 6) % 7;
    const firstMonday = start - mondayOffset * DAY;
    const order = (rule.byWeekday ?? []).map(day => (day + 6) % 7).sort((a, b) => a - b);
    outer: for (let week = 0; week < 50_000; week++) {
      const monday = firstMonday + week * rule.interval * 7 * DAY;
      for (const offset of order) {
        if (emit(utcToKey(monday + offset * DAY))) break outer;
      }
    }
  } else {
    const day = startDay.getUTCDate();
    const month = startDay.getUTCMonth();
    const year = startDay.getUTCFullYear();
    for (let step = 0; step < 20_000; step++) {
      const months = rule.freq === 'monthly' ? step * rule.interval : step * rule.interval * 12;
      const candidate = new Date(Date.UTC(year, month + months, day));
      // Skip months without that day (e.g. the 31st, or 29 February outside leap years) instead of rolling over.
      if (candidate.getUTCDate() !== day) {
        if (utcToKey(Date.UTC(year, month + months, 1)) > last) break;
        continue;
      }
      if (emit(utcToKey(candidate.getTime()))) break;
    }
  }
  return result;
}

/** Number of occurrences strictly before `date` (used when splitting a series). */
export function occurrencesBefore(startDate: string, rule: RecurrenceRule, date: string) {
  if (date <= startDate) return 0;
  return occurrenceDates(startDate, { ...rule, count: null }, startDate, addDaysToKey(date, -1)).length;
}

/**
 * Splits a series at `date` for "this and following": the original ends the day before, the new one starts at
 * `date` with the remaining COUNT (if any) and the same UNTIL.
 */
export function splitRule(startDate: string, rule: RecurrenceRule, date: string) {
  const before = occurrencesBefore(startDate, rule, date);
  const head: RecurrenceRule = rule.count ? { ...rule, count: before, until: null } : { ...rule, until: addDaysToKey(date, -1) };
  const tail: RecurrenceRule = rule.count ? { ...rule, count: Math.max(1, rule.count - before) } : { ...rule };
  return { head, tail, headIsEmpty: before === 0 };
}

/**
 * Stable record id for the per-date state of one occurrence: every device derives the same id from (series, date),
 * so changes to the same date converge on one server record. The day number is spread over the last 48 bits of the
 * series id with an odd multiplier (a bijection), keeping the UUID version and variant bits intact.
 */
export function occurrenceRecordId(seriesId: string, date: string) {
  const day = BigInt(Math.round(keyToUtc(date) / DAY) + 1);
  const spread = (day * 0x9e3779b97f4bn) & 0xffffffffffffn;
  const tail = BigInt('0x' + seriesId.slice(24).replace(/[^0-9a-f]/gi, '0').padEnd(12, '0').slice(0, 12)) ^ spread;
  return seriesId.slice(0, 24) + tail.toString(16).padStart(12, '0');
}
