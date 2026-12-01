// Wall-clock ↔ instant conversion for an IANA time zone, using only Intl (no tz database bundled).
// Pure: covered by Node tests, including DST transitions.

const formatters = new Map<string, Intl.DateTimeFormat>();
function formatter(timeZone: string) {
  let format = formatters.get(timeZone);
  if (!format) {
    format = new Intl.DateTimeFormat('en-US', {
      timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', weekday: 'short',
    });
    formatters.set(timeZone, format);
  }
  return format;
}

export function deviceTimeZone() {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; } catch { return 'UTC'; }
}

export function isValidTimeZone(timeZone: string | null | undefined): timeZone is string {
  if (!timeZone) return false;
  try { formatter(timeZone); return true; } catch { return false; }
}

const weekdays: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

/** Calendar fields of an instant in a zone. */
export function zonedParts(ms: number, timeZone: string) {
  const parts: Record<string, string> = {};
  for (const part of formatter(timeZone).formatToParts(new Date(ms))) parts[part.type] = part.value;
  const year = Number(parts.year);
  const month = Number(parts.month);
  const day = Number(parts.day);
  return {
    year, month, day, hour: Number(parts.hour), minute: Number(parts.minute), second: Number(parts.second),
    weekday: weekdays[parts.weekday] ?? 0,
    dayKey: `${parts.year}-${parts.month}-${parts.day}`,
  };
}

/** Offset of the zone from UTC at an instant, in ms (positive east of Greenwich). */
function offsetAt(ms: number, timeZone: string) {
  const p = zonedParts(ms, timeZone);
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(ms / 1000) * 1000;
}

/**
 * Instant at which the zone's clock shows `minute` on `dayKey`. A time that does not exist (spring-forward gap)
 * resolves to the moment after the gap; an ambiguous time (fall-back) resolves to its first occurrence.
 */
export function zonedTimeToInstant(dayKey: string, minute: number, timeZone: string) {
  const [year, month, day] = dayKey.split('-').map(Number);
  const wall = Date.UTC(year, month - 1, day, Math.floor(minute / 60), minute % 60);
  // Two passes converge for every real-world zone; the earlier candidate wins for ambiguous times.
  const first = wall - offsetAt(wall, timeZone);
  const second = wall - offsetAt(first, timeZone);
  const candidates = [first, second].filter(ms => {
    const p = zonedParts(ms, timeZone);
    return p.dayKey === dayKey && p.hour * 60 + p.minute === minute;
  });
  if (candidates.length) return Math.min(...candidates);
  // In a gap: the wall time is skipped, so use the instant right after it.
  return Math.max(first, second);
}

export function minuteOfDay(ms: number, timeZone: string) {
  const p = zonedParts(ms, timeZone);
  return p.hour * 60 + p.minute;
}

/** Day key `n` days after `dayKey` (calendar arithmetic, zone independent). */
export function addDaysToDayKey(dayKey: string, days: number) {
  const [year, month, day] = dayKey.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day + days));
  return date.toISOString().slice(0, 10);
}
