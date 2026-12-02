import { getCalendars } from 'expo-localization';
import i18n, { currentLocale } from '@/locales/i18n';
import { usePreferences } from '@/stores/preferences';

export function uses24h() {
  const preference = usePreferences.getState().timeFormat;
  if (preference !== 'system') return preference === '24h';
  const calendar = getCalendars()[0];
  return calendar?.uses24hourClock ?? i18n.language === 'tr';
}

const toDate = (value: Date | string | number) => (value instanceof Date ? value : new Date(value));

export function formatTime(value: Date | string | number) {
  return new Intl.DateTimeFormat(currentLocale(), { hour: '2-digit', minute: '2-digit', hour12: !uses24h() }).format(toDate(value));
}

/**
 * Reference date for wall-clock labels. Must be a current date: historical dates can carry a different UTC offset
 * (e.g. Türkiye was UTC+2 in 2000), and Date construction and Intl formatting may resolve it differently.
 */
function todayAt(hour: number, minute: number) {
  const date = new Date();
  date.setHours(hour, minute, 0, 0);
  return date;
}

/** "09:00" style label for a minute offset within a day. */
export function formatMinuteOfDay(minute: number) {
  return formatTime(todayAt(Math.floor(minute / 60) % 24, Math.round(minute % 60)));
}

export function formatHourLabel(hour: number) {
  const date = todayAt(hour, 0);
  return new Intl.DateTimeFormat(currentLocale(), uses24h() ? { hour: '2-digit', minute: '2-digit', hour12: false } : { hour: 'numeric', hour12: true }).format(date);
}

export function formatDate(value: Date | string | number, style: 'short' | 'medium' | 'long' | 'weekday' | 'dayMonth' | 'monthYear' | 'weekdayShort' | 'dayNumber' = 'medium') {
  const options: Intl.DateTimeFormatOptions = {
    short: { day: 'numeric', month: 'numeric', year: '2-digit' },
    medium: { day: 'numeric', month: 'short', year: 'numeric' },
    long: { weekday: 'long', day: 'numeric', month: 'long' },
    weekday: { weekday: 'long' },
    weekdayShort: { weekday: 'short' },
    dayMonth: { day: 'numeric', month: 'short' },
    monthYear: { month: 'long', year: 'numeric' },
    dayNumber: { day: 'numeric' },
  }[style] as Intl.DateTimeFormatOptions;
  return new Intl.DateTimeFormat(currentLocale(), options).format(toDate(value));
}

export function formatDateTime(value: Date | string | number) {
  return `${formatDate(value, 'medium')} ${formatTime(value)}`;
}

export function formatNumber(value: number, options: Intl.NumberFormatOptions = {}) {
  return new Intl.NumberFormat(currentLocale(), options).format(value);
}

/** Money in its ISO 4217 currency, e.g. "₺1.250,50" (whole amounts without decimals). */
export function formatMoney(amount: number, currency: string) {
  try {
    return new Intl.NumberFormat(currentLocale(), {
      style: 'currency', currency, minimumFractionDigits: Number.isInteger(amount) ? 0 : 2, maximumFractionDigits: 2,
    }).format(amount);
  } catch {
    return `${formatNumber(amount, { maximumFractionDigits: 2 })} ${currency}`;
  }
}

export function formatPercent(ratio: number, digits = 0) {
  return new Intl.NumberFormat(currentLocale(), { style: 'percent', maximumFractionDigits: digits }).format(ratio);
}

/** Compact human duration: "2 h 15 min", "45 min", "<1 min". */
export function formatDuration(seconds: number, options: { compact?: boolean } = {}) {
  const whole = Math.max(0, Math.round(seconds));
  const t = i18n.t.bind(i18n);
  if (whole > 0 && whole < 60) return t('units.lessThanMinute');
  const hours = Math.floor(whole / 3600);
  const minutes = Math.floor(whole / 60) % 60;
  if (options.compact) {
    if (hours === 0) return t('units.minutesShort', { count: minutes });
    return minutes ? `${t('units.hoursShort', { count: hours })} ${t('units.minutesShort', { count: minutes })}` : t('units.hoursShort', { count: hours });
  }
  if (hours === 0) return t('units.minutes', { count: minutes });
  return minutes ? `${t('units.hours', { count: hours })} ${t('units.minutes', { count: minutes })}` : t('units.hours', { count: hours });
}

/** Decimal hours for chart axes ("2.5 h"). */
export function formatHours(seconds: number) {
  const hours = seconds / 3600;
  return i18n.t('units.hoursDecimal', { value: formatNumber(hours, { maximumFractionDigits: hours < 10 ? 1 : 0 }) });
}

/** Stopwatch display, always H:MM:SS so the width stays stable. */
export function formatClock(seconds: number) {
  const whole = Math.max(0, Math.floor(seconds));
  const hours = Math.floor(whole / 3600);
  const minutes = Math.floor(whole / 60) % 60;
  const secs = whole % 60;
  return `${hours}:${String(minutes).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}
