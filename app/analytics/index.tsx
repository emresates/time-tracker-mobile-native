import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { BarChart3, CalendarRange, Cloud, Flame, SlidersHorizontal, Smartphone, Timer } from 'lucide-react-native';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { BarChart } from '@/components/charts/BarChart';
import { DistributionBar } from '@/components/charts/Distribution';
import { HourHeatmap } from '@/components/charts/Heatmap';
import {
  AppBadge, AppBottomSheet, AppButton, AppChip, AppDateTimeField, AppEmptyState, AppListGroup, AppProgressBar, AppScreen, AppSegmentedControl,
  AppText, ColorDot, ScreenSection, SkeletonList, StatCard, StatRow, TrendIndicator, showToast,
} from '@/components/ui';
import { daysInclusive, type AnalyticsReport, type Comparison, type ReportBucket, type ReportQuery } from '@/features/analytics/report';
import { useAnalyticsReport } from '@/features/analytics/useReport';
import { EarningsSection } from '@/features/earnings/components';
import { PremiumLockCard, ProBadge } from '@/features/premium/components';
import { usePremiumGate } from '@/features/premium/gate';
import { usePremium } from '@/features/premium/state';
import { useLookups, useWeekStart } from '@/features/data/lookups';
import { addDaysToDayKey, deviceTimeZone, zonedParts } from '@/features/notifications/zone';
import { useSession } from '@/services/api/session';
import { getDatabase } from '@/services/database/db';
import { useTheme } from '@/theme/ThemeProvider';
import { dayKey, fromDayKey } from '@/utils/dates';
import { formatDate, formatDuration, formatHourLabel, formatHours, formatMinuteOfDay, formatPercent } from '@/utils/format';

type Preset = 'last7d' | 'last4w' | 'last3m' | 'last6m' | 'last12m' | 'thisYear' | 'custom';
type Range = { preset: Preset; from: string; to: string };
type Filters = { projectIds: string[]; categoryIds: string[]; tags: string[] };

const MAX_DAYS = 1100;
const noFilters: Filters = { projectIds: [], categoryIds: [], tags: [] };

function presetRange(preset: Exclude<Preset, 'custom'>, today: string): Range {
  const back = { last7d: 6, last4w: 27, last3m: 90, last6m: 181, last12m: 364 } as const;
  if (preset === 'thisYear') return { preset, from: `${today.slice(0, 4)}-01-01`, to: today };
  return { preset, from: addDaysToDayKey(today, -back[preset]), to: today };
}

/** Distinct tags used on local entries, for the tag filter. */
function useTags() {
  const owner = useSession(state => state.ownerId);
  return useQuery({
    queryKey: ['local', 'TimeEntry', 'tags', owner], enabled: !!owner,
    queryFn: async () => {
      const db = await getDatabase();
      const rows = await db.getAllAsync<{ tag: string }>(
        `SELECT DISTINCT tags.value AS tag FROM entities, json_each(json_extract(entities.payload, '$.activity.tags')) AS tags
          WHERE entities.owner_id = ? AND entities.entity_type = 'TimeEntry' AND entities.deleted = 0`, owner!);
      return [...new Set(rows.map(row => row.tag).filter(Boolean))].sort((a, b) => a.localeCompare(b));
    },
  });
}

const toggle = (list: string[], value: string) => (list.includes(value) ? list.filter(item => item !== value) : [...list, value]);

/** Least-squares slope of the series per bucket, ignoring the bucket still in progress. */
function trendSlope(values: number[]) {
  const n = values.length;
  if (n < 3) return 0;
  const meanX = (n - 1) / 2;
  const meanY = values.reduce((sum, value) => sum + value, 0) / n;
  let numerator = 0;
  let denominator = 0;
  values.forEach((value, x) => { numerator += (x - meanX) * (value - meanY); denominator += (x - meanX) ** 2; });
  return denominator ? numerator / denominator : 0;
}

export default function AdvancedAnalytics() {
  const { t } = useTranslation();
  const router = useRouter();
  const theme = useTheme();
  const { colors, radius } = theme;
  const weekStartsOn = useWeekStart();
  const lookups = useLookups();
  const tags = useTags();
  const [timeZone] = useState(deviceTimeZone);
  const [today] = useState(() => zonedParts(Date.now(), timeZone).dayKey);
  const premium = usePremium();
  const gate = usePremiumGate();
  const [chosenRange, setRange] = useState<Range>(() => presetRange('last3m', today));
  // Free plan: the summary and trend of the last 7 days; ranges and filters open the paywall.
  const freeRange = useMemo(() => presetRange('last7d', today), [today]);
  const range = premium ? chosenRange : freeRange;
  const [bucket, setBucket] = useState<ReportBucket | null>(null);
  const [chosenFilters, setFilters] = useState<Filters>({ projectIds: [], categoryIds: [], tags: [] });
  const filters = premium ? chosenFilters : noFilters;
  const [rangeOpen, setRangeOpen] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [draft, setDraft] = useState(range);
  const [compareBy, setCompareBy] = useState<'categories' | 'projects'>('categories');

  const query = useMemo<ReportQuery>(() => ({
    from: range.from, to: range.to, timeZone, weekStartsOn, bucket: bucket ?? undefined,
    projectIds: filters.projectIds, categoryIds: filters.categoryIds, tags: filters.tags,
  }), [range, timeZone, weekStartsOn, bucket, filters]);
  const { report, source, loading } = useAnalyticsReport(query);
  const filterCount = filters.projectIds.length + filters.categoryIds.length + filters.tags.length;

  const rangeLabel = range.preset === 'custom'
    ? `${formatDate(fromDayKey(range.from), 'medium')} – ${formatDate(fromDayKey(range.to), 'medium')}`
    : t(`analytics.ranges.${range.preset}`);

  const applyCustom = () => {
    const [from, to] = draft.from <= draft.to ? [draft.from, draft.to] : [draft.to, draft.from];
    if (daysInclusive(from, to).length > MAX_DAYS) { showToast(t('analytics.rangeTooLong'), { tone: 'error' }); return; }
    setRange({ preset: 'custom', from, to: to > today ? today : to });
    setBucket(null);
    setRangeOpen(false);
  };

  return (
    <AppScreen back="back" title={t('analytics.title')}
      toolbar={(
        <View style={{ flexDirection: 'row', gap: 8, paddingHorizontal: 20, paddingBottom: 8 }}>
          <AppChip label={rangeLabel} icon={<CalendarRange size={14} color={colors.primary} />} selected
            onPress={() => { if (!gate('analytics')) return; setDraft(range); setRangeOpen(true); }} />
          <AppChip label={filterCount ? t('analytics.filtersCount', { count: filterCount }) : t('analytics.filters')} selected={filterCount > 0}
            icon={<SlidersHorizontal size={14} color={filterCount ? colors.primary : colors.textSecondary} />}
            onPress={() => { if (gate('analytics')) setFiltersOpen(true); }} />
          <ProBadge />
        </View>
      )}>
      {loading || !report ? <SkeletonList rows={6} /> : report.totals.seconds === 0 && report.totals.previousSeconds === 0 && report.records.totalEntries === 0 ? (
        <AppEmptyState icon={BarChart3} title={t('analytics.empty')} message={t('analytics.emptyBody')}
          action={filterCount ? <AppButton label={t('analytics.clearFilters')} variant="secondary" onPress={() => setFilters({ projectIds: [], categoryIds: [], tags: [] })} /> : undefined} />
      ) : (
        <>
          <Summary report={report} />
          <Trend report={report} bucket={bucket ?? report.bucket} onBucket={setBucket} />
          {premium ? null : (
            <>
              <PremiumLockCard feature="analytics" message={t('analytics.lockedBody')} />
              <PremiumLockCard feature="pomodoroStats" compact />
              <PremiumLockCard feature="earnings" compact />
            </>
          )}
          {premium ? (<>
          <ScreenSection title={t('analytics.compare.title')}>
            <AppText variant="footnote" tone="secondary">{t('analytics.compare.hint')}</AppText>
            <AppSegmentedControl value={compareBy} onChange={setCompareBy} options={[
              { value: 'categories', label: t('analytics.categories') }, { value: 'projects', label: t('analytics.projects') },
            ]} />
            <ComparisonList items={compareBy === 'categories' ? report.categories : report.projects} kind={compareBy} />
          </ScreenSection>
          <Pomodoro report={report} onStart={() => router.push('/pomodoro')} />
          <Records report={report} />
          <Averages report={report} weekStartsOn={weekStartsOn} />
          <Hours report={report} weekStartsOn={weekStartsOn} />
          <EarningsSection from={range.from} to={range.to} timeZone={timeZone} filters={filters} />
          </>) : null}
          <View style={{ flexDirection: 'row', gap: 6, alignItems: 'center' }}>
            {source === 'server' ? <Cloud size={14} color={colors.textTertiary} /> : <Smartphone size={14} color={colors.textTertiary} />}
            <AppText variant="caption" tone="tertiary" style={{ flex: 1 }}>{t(`analytics.source.${source}`)}</AppText>
          </View>
        </>
      )}

      <AppBottomSheet visible={rangeOpen} onClose={() => setRangeOpen(false)} title={t('analytics.range')}
        footer={draft.preset === 'custom' ? <AppButton label={t('analytics.apply')} fullWidth onPress={applyCustom} /> : undefined}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {(['last4w', 'last3m', 'last6m', 'last12m', 'thisYear'] as const).map(preset => (
            <AppChip key={preset} label={t(`analytics.ranges.${preset}`)} selected={range.preset === preset}
              onPress={() => { setRange(presetRange(preset, today)); setBucket(null); setRangeOpen(false); }} />
          ))}
          <AppChip label={t('analytics.ranges.custom')} selected={draft.preset === 'custom'} onPress={() => setDraft({ ...draft, preset: 'custom' })} />
        </View>
        {draft.preset === 'custom' ? (
          <View style={{ flexDirection: 'row', gap: 12 }}>
            <View style={{ flex: 1 }}>
              <AppDateTimeField label={t('analytics.from')} mode="date" value={fromDayKey(draft.from)} maximumDate={new Date()}
                onChange={date => setDraft({ ...draft, from: dayKey(date) })} />
            </View>
            <View style={{ flex: 1 }}>
              <AppDateTimeField label={t('analytics.to')} mode="date" value={fromDayKey(draft.to)} maximumDate={new Date()}
                onChange={date => setDraft({ ...draft, to: dayKey(date) })} />
            </View>
          </View>
        ) : null}
      </AppBottomSheet>

      <AppBottomSheet visible={filtersOpen} onClose={() => setFiltersOpen(false)} title={t('analytics.filters')}
        footer={(
          <View style={{ gap: 8 }}>
            <AppButton label={t('common.done')} fullWidth onPress={() => setFiltersOpen(false)} />
            {filterCount ? <AppButton label={t('analytics.clearFilters')} variant="ghost" onPress={() => setFilters({ projectIds: [], categoryIds: [], tags: [] })} /> : null}
          </View>
        )}>
        <FilterGroup title={t('analytics.categories')} options={[...lookups.categories.values()].filter(item => !item.data.isArchived)
          .map(item => ({ value: item.id, label: item.data.name, color: theme.entityColor(item.data.color) }))}
          selected={filters.categoryIds} onToggle={id => setFilters(current => ({ ...current, categoryIds: toggle(current.categoryIds, id) }))} />
        <FilterGroup title={t('analytics.projects')} options={[...lookups.projects.values()]
          .map(item => ({ value: item.id, label: item.data.name, color: theme.entityColor(item.data.color) }))}
          selected={filters.projectIds} onToggle={id => setFilters(current => ({ ...current, projectIds: toggle(current.projectIds, id) }))} />
        <FilterGroup title={t('analytics.tags')} options={(tags.data ?? []).map(tag => ({ value: tag, label: `#${tag}` }))}
          selected={filters.tags} onToggle={tag => setFilters(current => ({ ...current, tags: toggle(current.tags, tag) }))} />
      </AppBottomSheet>
      <View style={{ height: radius.md }} />
    </AppScreen>
  );
}

function FilterGroup({ title, options, selected, onToggle }: {
  title: string; options: { value: string; label: string; color?: string }[]; selected: string[]; onToggle: (value: string) => void;
}) {
  const { t } = useTranslation();
  return (
    <View style={{ gap: 8 }}>
      <AppText variant="footnote" weight="semibold" tone="secondary">{title}</AppText>
      {options.length ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {options.map(option => (
            <AppChip key={option.value} label={option.label} color={option.color} selected={selected.includes(option.value)} onPress={() => onToggle(option.value)} />
          ))}
        </View>
      ) : <AppText variant="footnote" tone="tertiary">{t('analytics.noOptions')}</AppText>}
    </View>
  );
}

function Summary({ report }: { report: AnalyticsReport }) {
  const { t } = useTranslation();
  const { totals } = report;
  return (
    <StatRow>
      <StatCard label={t('analytics.summary.total')} value={formatDuration(totals.seconds, { compact: true })}
        trend={<TrendIndicator change={totals.change} />}
        detail={totals.change === null ? undefined : t('analytics.summary.vsPrevious', { days: totals.days })} />
      <StatCard label={t('analytics.summary.perActiveDay')} value={formatDuration(totals.averagePerActiveDay, { compact: true })}
        detail={t('analytics.summary.activeDays', { count: totals.activeDays, total: totals.days })} />
    </StatRow>
  );
}

function bucketLabel(start: string, bucket: ReportBucket) {
  const date = fromDayKey(start);
  if (bucket === 'month') return formatDate(date, 'monthYear').slice(0, 3);
  if (bucket === 'week') return formatDate(date, 'dayMonth');
  return String(date.getDate());
}

function Trend({ report, bucket, onBucket }: { report: AnalyticsReport; bucket: ReportBucket; onBucket: (bucket: ReportBucket) => void }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const values = report.trend.map(item => item.seconds);
  // The last bucket is usually still running; leave it out of the direction.
  const slope = trendSlope(values.slice(0, -1));
  const mean = values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0;
  const direction = mean > 0 && Math.abs(slope) * Math.max(1, values.length - 1) >= mean * 0.15 ? (slope > 0 ? 'rising' : 'falling') : 'flat';
  const days = report.totals.days;
  const options = (['day', 'week', 'month'] as const).filter(option => (option === 'day' ? days <= 92 : option === 'week' ? days >= 14 : days >= 60));
  return (
    <ScreenSection title={t('analytics.trend.title')}>
      {options.length > 1 ? (
        <AppSegmentedControl value={bucket} onChange={onBucket} options={options.map(option => ({ value: option, label: t(`analytics.trend.buckets.${option}`) }))} />
      ) : null}
      <BarChart labels={report.trend.map(item => bucketLabel(item.start, report.bucket))}
        series={[{ key: 'tracked', label: t('insights.tracked'), color: theme.chart[0], values }]}
        labelEvery={Math.max(1, Math.ceil(values.length / 7))} formatValue={value => formatDuration(value, { compact: true })} formatAxis={formatHours}
        reference={mean > 0 ? { value: mean, label: t('analytics.trend.average') } : undefined}
        summary={t('analytics.trend.summary', { total: formatDuration(report.totals.seconds) })} />
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <TrendIndicator change={direction === 'flat' ? 0 : slope / Math.max(1, mean)} />
        <AppText variant="footnote" tone="secondary" style={{ flex: 1 }}>
          {direction === 'flat' ? t('analytics.trend.flat') : t(`analytics.trend.${direction}`, {
            value: formatDuration(Math.abs(slope), { compact: true }), unit: t(`analytics.trend.units.${report.bucket}`),
          })}
        </AppText>
      </View>
    </ScreenSection>
  );
}

function ComparisonList({ items, kind }: { items: Comparison[]; kind: 'categories' | 'projects' }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const lookups = useLookups();
  if (!items.length) return <AppText variant="footnote" tone="tertiary">{t('analytics.compare.empty')}</AppText>;
  const max = Math.max(1, ...items.flatMap(item => [item.seconds, item.previousSeconds]));
  return (
    <AppListGroup>
      {items.slice(0, 8).map(item => {
        const entity = item.id ? (kind === 'categories' ? lookups.categories.get(item.id) : lookups.projects.get(item.id)) : undefined;
        const name = entity?.data.name ?? (kind === 'categories' ? t('insights.noCategory') : t('insights.noProject'));
        const color = entity ? theme.entityColor(entity.data.color) : theme.chartOther;
        return (
          <View key={item.id ?? 'none'} style={{ padding: 14, gap: 6 }}
            accessible accessibilityLabel={`${name}, ${formatDuration(item.seconds)}, ${t('analytics.compare.previous', { value: formatDuration(item.previousSeconds) })}`}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <ColorDot color={color} />
              <AppText numberOfLines={1} style={{ flex: 1 }}>{name}</AppText>
              <AppText variant="subhead" weight="semibold" tabular>{formatDuration(item.seconds, { compact: true })}</AppText>
              {item.change === null ? <AppBadge label={t('analytics.compare.new')} tone="accent" />
                : item.seconds === 0 ? <AppBadge label={t('analytics.compare.stopped')} />
                  : <TrendIndicator change={item.change} />}
            </View>
            <AppProgressBar progress={item.seconds / max} color={color} height={6} label={name} />
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <View style={{ flex: 1 }}><AppProgressBar progress={item.previousSeconds / max} color={theme.colors.borderStrong} height={3} label={name} /></View>
              <AppText variant="caption" tone="tertiary" tabular>{t('analytics.compare.previous', { value: formatDuration(item.previousSeconds, { compact: true }) })}</AppText>
            </View>
          </View>
        );
      })}
    </AppListGroup>
  );
}

function Pomodoro({ report, onStart }: { report: AnalyticsReport; onStart: () => void }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const p = report.pomodoro;
  if (p.focusSeconds === 0 && p.sessions === 0) {
    return (
      <ScreenSection title={t('analytics.pomodoro.title')}>
        <AppEmptyState compact icon={Timer} title={t('analytics.pomodoro.empty')} message={t('analytics.pomodoro.emptyBody')}
          action={<AppButton label={t('analytics.pomodoro.start')} size="sm" variant="secondary" onPress={onStart} />} />
      </ScreenSection>
    );
  }
  const peak = p.byHour.some(value => value > 0) ? p.byHour.indexOf(Math.max(...p.byHour)) : null;
  return (
    <ScreenSection title={t('analytics.pomodoro.title')}>
      <StatRow>
        <StatCard label={t('analytics.pomodoro.focus')} value={formatDuration(p.focusSeconds, { compact: true })}
          detail={t('analytics.pomodoro.share') + ' ' + formatPercent(p.shareOfTotal)} />
        <StatCard label={t('analytics.pomodoro.sessions')} value={String(p.sessions)}
          detail={p.sessions ? `${t('analytics.pomodoro.avgSession')} ${formatDuration(p.averageSessionFocusSeconds, { compact: true })}` : undefined} />
      </StatRow>
      {p.completionRate !== null ? (
        <View style={{ gap: 6 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
            <AppText variant="footnote" tone="secondary">{t('analytics.pomodoro.completionRate')}</AppText>
            <AppText variant="footnote" weight="semibold" tabular>{formatPercent(p.completionRate)}</AppText>
          </View>
          <AppProgressBar progress={p.completionRate} color={theme.colors.success} label={t('analytics.pomodoro.completionRate')} />
        </View>
      ) : null}
      <AppListGroup>
        <Row label={t('analytics.pomodoro.completed')} value={String(p.completedRounds)} />
        <Row label={t('analytics.pomodoro.interrupted')} value={String(p.interruptedRounds)} />
        <Row label={t('analytics.pomodoro.roundsPerSession')} value={p.sessions ? p.averageRoundsPerSession.toFixed(1) : '—'} />
        <Row label={t('analytics.pomodoro.breaks')} value={formatDuration(p.breakSeconds, { compact: true })} />
        <Row label={t('analytics.pomodoro.activeDays')} value={t('analytics.pomodoro.days', { count: p.activeDays })} />
        <Row label={t('analytics.pomodoro.streak')} value={t('analytics.pomodoro.days', { count: p.longestStreakDays })} />
        <Row label={t('analytics.pomodoro.bestDay')}
          value={p.bestDay ? `${formatDate(fromDayKey(p.bestDay.date), 'medium')} · ${formatDuration(p.bestDay.seconds, { compact: true })}` : '—'} />
      </AppListGroup>
      <AppText variant="subhead" weight="semibold">{t('analytics.pomodoro.byHour')}</AppText>
      <BarChart labels={p.byHour.map((_, hour) => String(hour).padStart(2, '0'))} labelEvery={6} height={120}
        series={[{ key: 'focus', label: t('analytics.pomodoro.focus'), color: theme.chart[2], values: p.byHour }]}
        formatValue={value => formatDuration(value, { compact: true })} formatAxis={formatHours}
        summary={t('analytics.hours.byHourSummary', { hour: peak === null ? '—' : formatHourLabel(peak) })} />
      {p.sessions === 0 ? <AppText variant="caption" tone="tertiary">{t('analytics.pomodoro.roundsNote')}</AppText> : null}
    </ScreenSection>
  );
}

function Records({ report }: { report: AnalyticsReport }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const r = report.records;
  const day = (key: string) => formatDate(fromDayKey(key), 'medium');
  return (
    <ScreenSection title={t('analytics.records.title')}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        <Flame size={16} color={colors.warning} />
        <AppText variant="footnote" tone="secondary" style={{ flex: 1 }}>
          {t('analytics.records.hint')}{r.firstEntryDate ? ' ' + t('analytics.records.since', { date: day(r.firstEntryDate) }) : ''}
        </AppText>
      </View>
      <AppListGroup>
        <Row label={t('analytics.records.currentStreak')} value={t('analytics.pomodoro.days', { count: r.currentStreakDays })} />
        <Row label={t('analytics.records.longestStreak')} value={t('analytics.pomodoro.days', { count: r.longestStreakDays })} />
        <Row label={t('analytics.records.bestDay')} value={r.bestDay ? `${day(r.bestDay.date)} · ${formatDuration(r.bestDay.seconds, { compact: true })}` : '—'} />
        <Row label={t('analytics.records.bestWeek')}
          value={r.bestWeek ? `${t('analytics.records.weekOf', { date: formatDate(fromDayKey(r.bestWeek.start), 'dayMonth') })} · ${formatDuration(r.bestWeek.seconds, { compact: true })}` : '—'} />
        <Row label={t('analytics.records.bestMonth')}
          value={r.bestMonth ? `${formatDate(fromDayKey(r.bestMonth.start), 'monthYear')} · ${formatDuration(r.bestMonth.seconds, { compact: true })}` : '—'} />
        <Row label={t('analytics.records.longestEntry')}
          value={r.longestEntry ? `${formatDuration(r.longestEntry.seconds, { compact: true })} · ${formatDate(r.longestEntry.startedAt, 'medium')}` : '—'} />
        <Row label={t('analytics.records.total')} value={formatDuration(r.totalSeconds, { compact: true })} />
      </AppListGroup>
    </ScreenSection>
  );
}

const weekdayLabel = (day: number) => formatDate(new Date(2024, 0, 7 + day), 'weekdayShort').replace('.', '').slice(0, 3);

function Averages({ report, weekStartsOn }: { report: AnalyticsReport; weekStartsOn: number }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const a = report.averages;
  const order = Array.from({ length: 7 }, (_, index) => (weekStartsOn + index) % 7);
  return (
    <ScreenSection title={t('analytics.averages.title')}>
      <AppListGroup>
        <Row label={t('analytics.averages.perDay')} value={formatDuration(report.totals.averagePerDay, { compact: true })} />
        <Row label={t('analytics.summary.perActiveDay')} value={formatDuration(report.totals.averagePerActiveDay, { compact: true })} />
        <Row label={t('analytics.averages.perEntry')} value={formatDuration(a.averageEntrySeconds, { compact: true })} />
        <Row label={t('analytics.averages.start')} value={a.averageStartMinute === null ? '—' : formatMinuteOfDay(a.averageStartMinute)} />
        <Row label={t('analytics.averages.end')} value={a.averageEndMinute === null ? '—' : formatMinuteOfDay(a.averageEndMinute % 1440)} />
      </AppListGroup>
      <AppText variant="subhead" weight="semibold">{t('analytics.averages.byWeekday')}</AppText>
      <BarChart labels={order.map(weekdayLabel)} height={130}
        series={[{ key: 'average', label: t('analytics.averages.perDay'), color: theme.chart[0], values: order.map(day => a.perWeekday[day]) }]}
        formatValue={value => formatDuration(value, { compact: true })} formatAxis={formatHours} summary={t('analytics.averages.byWeekdaySummary')} />
    </ScreenSection>
  );
}

function Hours({ report, weekStartsOn }: { report: AnalyticsReport; weekStartsOn: number }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const h = report.hourly;
  if (h.peakHour === null) return null;
  const order = Array.from({ length: 7 }, (_, index) => (weekStartsOn + index) % 7);
  const parts = (['night', 'morning', 'afternoon', 'evening'] as const).map((key, index) => ({
    key, label: t(`analytics.hours.parts.${key}`), value: h.partsOfDay[key], color: theme.chart[[6, 2, 0, 4][index]],
  }));
  return (
    <ScreenSection title={t('analytics.hours.title')}>
      <AppText variant="footnote" tone="secondary">
        {t('analytics.hours.peak', { hour: formatHourLabel(h.peakHour), day: h.peakWeekday === null ? '—' : formatDate(new Date(2024, 0, 7 + h.peakWeekday), 'weekday') })}
      </AppText>
      <HourHeatmap rows={order.map(day => h.matrix[day])} rowLabels={order.map(weekdayLabel)} color={theme.chart[0]}
        formatValue={value => formatDuration(value, { compact: true })} summary={t('insights.hourlySummary')} />
      <AppText variant="subhead" weight="semibold">{t('analytics.hours.byHour')}</AppText>
      <BarChart labels={h.byHour.map((_, hour) => String(hour).padStart(2, '0'))} labelEvery={6} height={120}
        series={[{ key: 'hour', label: t('insights.tracked'), color: theme.chart[0], values: h.byHour }]}
        formatValue={value => formatDuration(value, { compact: true })} formatAxis={formatHours}
        summary={t('analytics.hours.byHourSummary', { hour: formatHourLabel(h.peakHour) })} />
      <AppText variant="subhead" weight="semibold">{t('analytics.hours.partsOfDay')}</AppText>
      <DistributionBar slices={parts.filter(part => part.value > 0)} formatValue={value => formatDuration(value, { compact: true })}
        summary={t('charts.distributionSummary', { items: parts.map(part => `${part.label} ${formatDuration(part.value)}`).join(', ') })} />
    </ScreenSection>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <View accessible accessibilityLabel={`${label}, ${value}`} style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 12, paddingHorizontal: 16, paddingVertical: 12 }}>
      <AppText tone="secondary" style={{ flexShrink: 1 }}>{label}</AppText>
      <AppText weight="semibold" numberOfLines={1} style={{ flexShrink: 1, textAlign: 'right' }} tabular>{value}</AppText>
    </View>
  );
}

