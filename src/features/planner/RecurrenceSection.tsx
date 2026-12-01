import type { TFunction } from 'i18next';
import { Repeat } from 'lucide-react-native';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { AppChip, AppDateTimeField, AppNumberStepper, AppSegmentedControl, AppSelect, AppText } from '@/components/ui';
import { useTheme } from '@/theme/ThemeProvider';
import { fromDayKey, dayKey, type WeekStart } from '@/utils/dates';
import { formatDate, formatMinuteOfDay } from '@/utils/format';
import { keyToUtc, normalizeRule, presetOf, presetRule, weekdayOfKey, type RecurrencePreset, type RecurrenceRule } from './recurrence';

/** Localized weekday name; 2024-01-07 is a Sunday, so 7 + n is weekday n. */
const weekdayName = (day: number, style: 'weekday' | 'weekdayShort' = 'weekday') => formatDate(new Date(2024, 0, 7 + day), style);

function joinList(items: string[], t: TFunction) {
  if (items.length <= 1) return items.join('');
  return `${items.slice(0, -1).join(', ')} ${t('recurrence.and')} ${items[items.length - 1]}`;
}

/** Readable rule, e.g. "Every Monday, Wednesday and Friday · 18:00 – 19:00 · until 31 Dec". */
export function describeRecurrence(rule: RecurrenceRule, startDate: string, startMinute: number, durationMinutes: number, t: TFunction, weekStartsOn: WeekStart = 1) {
  const normalized = normalizeRule(rule, startDate);
  const preset = presetOf(normalized);
  const ordered = [...(normalized.byWeekday ?? [])].sort((a, b) => ((a - weekStartsOn + 7) % 7) - ((b - weekStartsOn + 7) % 7));
  const days = joinList(ordered.map(day => weekdayName(day)), t);
  const anchor = new Date(keyToUtc(startDate));
  let text: string;
  if (preset === 'weekdays') text = t('recurrence.summary.weekdays');
  else if (preset === 'weekends') text = t('recurrence.summary.weekends');
  else if (normalized.freq === 'daily') text = t('recurrence.summary.daily', { count: normalized.interval });
  else if (normalized.freq === 'weekly') text = t('recurrence.summary.weekly', { count: normalized.interval, days });
  else if (normalized.freq === 'monthly') text = t('recurrence.summary.monthly', { count: normalized.interval, day: anchor.getUTCDate() });
  else text = t('recurrence.summary.yearly', { count: normalized.interval, date: formatDate(fromDayKey(startDate), 'dayMonth') });
  const parts = [text, `${formatMinuteOfDay(startMinute)} – ${formatMinuteOfDay((startMinute + durationMinutes) % 1440)}`];
  if (normalized.until) parts.push(t('recurrence.summary.until', { date: formatDate(fromDayKey(normalized.until), 'medium') }));
  if (normalized.count) parts.push(t('recurrence.summary.times', { count: normalized.count }));
  return parts.join(' · ');
}

type EndMode = 'never' | 'until' | 'count';

/** Repeat picker: presets, weekday chips, custom interval and end condition, with a live summary. */
export function RecurrenceSection({ rule, onChange, startDate, startMinute, durationMinutes, weekStartsOn }: {
  rule: RecurrenceRule | null; onChange: (rule: RecurrenceRule | null) => void;
  startDate: string; startMinute: number; durationMinutes: number; weekStartsOn: WeekStart;
}) {
  const { t } = useTranslation();
  const { colors, radius } = useTheme();
  const preset: RecurrencePreset | 'none' = rule ? presetOf(rule) : 'none';
  const endMode: EndMode = rule?.until ? 'until' : rule?.count ? 'count' : 'never';
  const weekOrder = Array.from({ length: 7 }, (_, index) => (weekStartsOn + index) % 7);
  const update = (patch: Partial<RecurrenceRule>) => rule && onChange({ ...rule, ...patch });

  const choosePreset = (value: RecurrencePreset | 'none' | null) => {
    if (!value || value === 'none') { onChange(null); return; }
    const next = presetRule(value, startDate);
    onChange(value === 'custom' && rule ? { ...rule, interval: Math.max(2, rule.interval) } : { ...next, until: rule?.until ?? null, count: rule?.count ?? null });
  };

  const toggleDay = (day: number) => {
    if (!rule) return;
    const current = rule.byWeekday?.length ? rule.byWeekday : [weekdayOfKey(startDate)];
    const next = current.includes(day) ? current.filter(value => value !== day) : [...current, day];
    if (next.length) update({ byWeekday: next.sort() });
  };

  const presets: { value: RecurrencePreset | 'none'; label: string }[] = [
    { value: 'none', label: t('recurrence.presets.none') },
    { value: 'daily', label: t('recurrence.presets.daily') },
    { value: 'weekdays', label: t('recurrence.presets.weekdays') },
    { value: 'weekends', label: t('recurrence.presets.weekends') },
    { value: 'weekly', label: t('recurrence.presets.weekly', { day: weekdayName(weekdayOfKey(startDate)) }) },
    { value: 'monthly', label: t('recurrence.presets.monthly', { day: new Date(keyToUtc(startDate)).getUTCDate() }) },
    { value: 'yearly', label: t('recurrence.presets.yearly', { date: formatDate(fromDayKey(startDate), 'dayMonth') }) },
    { value: 'custom', label: t('recurrence.presets.custom') },
  ];

  return (
    <View style={{ gap: 12 }}>
      <AppSelect label={t('recurrence.repeat')} value={preset} options={presets} onChange={choosePreset} />
      {rule && preset === 'custom' ? (
        <View style={{ gap: 8 }}>
          <AppSegmentedControl value={rule.freq} onChange={freq => onChange({ ...presetRule(freq === 'weekly' ? 'weekly' : freq === 'daily' ? 'daily' : freq === 'monthly' ? 'monthly' : 'yearly', startDate), interval: rule.interval, until: rule.until, count: rule.count })}
            options={[
              { value: 'daily', label: t('recurrence.units.day') }, { value: 'weekly', label: t('recurrence.units.week') },
              { value: 'monthly', label: t('recurrence.units.month') }, { value: 'yearly', label: t('recurrence.units.year') },
            ]} />
          <AppNumberStepper label={t('recurrence.every')} value={rule.interval} max={99} onChange={interval => update({ interval })}
            format={count => t(`recurrence.intervalHint.${rule.freq}`, { count })} />
        </View>
      ) : null}
      {rule && rule.freq === 'weekly' && preset !== 'weekdays' && preset !== 'weekends' ? (
        <View style={{ gap: 6 }}>
          <AppText variant="footnote" weight="semibold" tone="secondary">{t('recurrence.onDays')}</AppText>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
            {weekOrder.map(day => (
              <AppChip key={day} label={weekdayName(day, 'weekdayShort')} accessibilityLabel={weekdayName(day)}
                selected={(rule.byWeekday?.length ? rule.byWeekday : [weekdayOfKey(startDate)]).includes(day)} onPress={() => toggleDay(day)} />
            ))}
          </View>
        </View>
      ) : null}
      {rule ? (
        <View style={{ gap: 8 }}>
          <AppText variant="footnote" weight="semibold" tone="secondary">{t('recurrence.ends')}</AppText>
          <AppSegmentedControl<EndMode> value={endMode} onChange={mode => update(
            mode === 'never' ? { until: null, count: null }
              : mode === 'until' ? { count: null, until: dayKey(new Date(keyToUtc(startDate) + 30 * 86_400_000)) }
                : { until: null, count: 10 })}
            options={[{ value: 'never', label: t('recurrence.endModes.never') }, { value: 'until', label: t('recurrence.endModes.until') }, { value: 'count', label: t('recurrence.endModes.count') }]} />
          {endMode === 'until' && rule.until ? (
            <AppDateTimeField label={t('recurrence.untilDate')} mode="date" value={fromDayKey(rule.until)} minimumDate={fromDayKey(startDate)}
              onChange={date => update({ until: dayKey(date) })} />
          ) : null}
          {endMode === 'count' && rule.count ? (
            <AppNumberStepper label={t('recurrence.occurrences')} value={rule.count} max={999} onChange={count => update({ count })}
              format={count => t('recurrence.summary.times', { count })} />
          ) : null}
        </View>
      ) : null}
      {rule ? (
        <View accessible style={{ flexDirection: 'row', gap: 10, alignItems: 'flex-start', padding: 12, borderRadius: radius.md, backgroundColor: colors.primarySoft }}>
          <Repeat size={16} color={colors.primary} style={{ marginTop: 2 }} />
          <AppText variant="footnote" style={{ flex: 1 }}>{describeRecurrence(rule, startDate, startMinute, durationMinutes, t, weekStartsOn)}</AppText>
        </View>
      ) : null}
    </View>
  );
}
