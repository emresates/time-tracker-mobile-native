import { addDays, addMonths, startOfDay } from 'date-fns';
import { useFocusEffect, useRouter } from 'expo-router';
import { BarChart3, ChevronLeft, ChevronRight, Newspaper, Sparkles } from 'lucide-react-native';
import { useCallback, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { BarChart } from '@/components/charts/BarChart';
import { DonutChart, foldSlices } from '@/components/charts/Distribution';
import { HourHeatmap } from '@/components/charts/Heatmap';
import {
  AppButton, AppEmptyState, AppIconButton, AppListGroup, AppListItem, AppProgressBar, AppScreen, AppSegmentedControl, AppText, ScreenSection,
  SkeletonList, StatCard, StatRow, TrendIndicator,
} from '@/components/ui';
import { GoalsSummary } from '@/features/goals/components';
import { markTourStep } from '@/features/help/tour';
import { FREE_LIMITS } from '@/features/premium/plan';
import { usePremiumGate } from '@/features/premium/gate';
import { usePremium } from '@/features/premium/state';
import { breakdown, change, hourlyMatrix, totalIn } from '@/features/analytics/metrics';
import { useTasks, useTimeEntries, useTrackedTotals } from '@/features/data/hooks';
import { useLookups, useWeekStart } from '@/features/data/lookups';
import { usePlannerItems } from '@/features/planner/repository';
import { useTheme } from '@/theme/ThemeProvider';
import { dayKey, daysBetween, periodRange, shiftPeriod } from '@/utils/dates';
import { formatDate, formatDuration, formatHours, formatPercent } from '@/utils/format';

type InsightPeriod = 'week' | 'month' | 'year';
type GroupBy = 'project' | 'category';

export default function Insights() {
  const { t } = useTranslation();
  const router = useRouter();
  const theme = useTheme();
  const weekStartsOn = useWeekStart();
  const lookups = useLookups();
  const [period, setPeriod] = useState<InsightPeriod>('week');
  const [anchor, setAnchor] = useState(() => new Date());
  const [groupBy, setGroupBy] = useState<GroupBy>('project');
  const premium = usePremium();
  const gate = usePremiumGate();
  const range = useMemo(() => periodRange(period, anchor, weekStartsOn), [period, anchor, weekStartsOn]);
  const previous = useMemo(() => periodRange(period, shiftPeriod(period, anchor, -1), weekStartsOn), [period, anchor, weekStartsOn]);
  const entries = useTimeEntries({ from: previous.start, until: range.end });
  const plans = usePlannerItems(dayKey(range.start), dayKey(addDays(range.end, -1)));
  const tasks = useTasks();
  const taskTotals = useTrackedTotals('task');

  const data = useMemo(() => entries.data ?? [], [entries.data]);
  const taskList = tasks.data;
  const taskSecondsMap = taskTotals.data;
  const now = new Date();
  const freeHistoryStart = addDays(startOfDay(now), -(FREE_LIMITS.insightDays - 1));
  const total = totalIn(data, range.start, range.end);
  const previousTotal = totalIn(data, previous.start, previous.end);
  const elapsedEnd = now < range.end ? addDays(startOfDay(now), 1) : range.end;
  // Period-to-date comparison: a half-finished week is compared with the same span of the previous week.
  const elapsedSpan = Math.min(range.end.getTime(), elapsedEnd.getTime()) - range.start.getTime();
  const previousToDate = totalIn(data, previous.start, new Date(Math.min(previous.end.getTime(), previous.start.getTime() + elapsedSpan)));
  const days = daysBetween(range.start, elapsedEnd > range.start ? elapsedEnd : range.end);

  // Buckets: days for week/month, months for year.
  const buckets = useMemo(() => {
    if (period === 'year') {
      return Array.from({ length: 12 }, (_, index) => {
        const start = addMonths(range.start, index);
        return { start, end: addMonths(start, 1), label: formatDate(start, 'monthYear').slice(0, 3) };
      });
    }
    return daysBetween(range.start, range.end).map(day => ({
      start: day, end: addDays(day, 1), label: period === 'week' ? formatDate(day, 'weekdayShort').slice(0, 3) : String(day.getDate()),
    }));
  }, [period, range]);
  const series = buckets.map(bucket => (bucket.start > now ? null : totalIn(data, bucket.start, bucket.end)));
  const activeDays = days.filter(day => totalIn(data, day, addDays(day, 1)) > 0).length;
  const average = days.length ? total / days.length : 0;
  const best = buckets.reduce<{ label: string; start: Date; seconds: number } | null>((top, bucket, index) => {
    const seconds = series[index] ?? 0;
    return seconds > (top?.seconds ?? 0) ? { label: bucket.label, start: bucket.start, seconds } : top;
  }, null);

  const slices = useMemo(() => {
    const parts = breakdown(data, range.start, range.end, entry => (groupBy === 'project' ? entry.activity.projectId : entry.activity.categoryId) ?? null);
    return foldSlices(parts.map(part => {
      const entity = part.key ? (groupBy === 'project' ? lookups.projects.get(part.key) : lookups.categories.get(part.key)) : undefined;
      return {
        key: part.key ?? 'none',
        label: entity?.data.name ?? (groupBy === 'project' ? t('insights.noProject') : t('insights.noCategory')),
        value: part.seconds,
        color: entity ? theme.entityColor(entity.data.color) : theme.chartOther,
      };
    }), t('charts.other'), theme.chartOther);
  }, [data, range, groupBy, lookups, t, theme]);
  const topProject = useMemo(() => breakdown(data, range.start, range.end, entry => entry.activity.projectId ?? null).find(part => part.key), [data, range]);

  const matrix = useMemo(() => hourlyMatrix(data, range.start, range.end), [data, range]);
  // Entries with pauses only carry start, end and tracked total; their hour placement is approximate.
  const hasPausedEntries = useMemo(() => data.some(entry =>
    (Date.parse(entry.endedAt) - Date.parse(entry.startedAt)) / 1000 - entry.durationSeconds > 60), [data]);
  const weekdayOrder = Array.from({ length: 7 }, (_, index) => (weekStartsOn + index) % 7);
  const weekdayLabels = weekdayOrder.map(day => formatDate(new Date(2024, 0, 7 + day), 'weekdayShort').replace('.', '').slice(0, 3));

  const planned = period === 'year' ? null : buckets.map(bucket => {
    const key = dayKey(bucket.start);
    const minutes = (plans.data ?? []).filter(item => item.date === key).reduce((sum, item) => sum + item.durationMinutes, 0);
    return minutes * 60;
  });
  const hasPlans = !!planned?.some(value => value > 0);

  const estimates = useMemo(() => {
    const actual = taskSecondsMap ?? new Map<string, number>();
    return (taskList ?? []).filter(task => task.data.estimatedDurationSeconds && actual.get(task.id))
      .map(task => ({ task, estimate: task.data.estimatedDurationSeconds!, actual: actual.get(task.id)! }))
      .sort((a, b) => Math.abs(b.actual - b.estimate) - Math.abs(a.actual - a.estimate)).slice(0, 5);
  }, [taskList, taskSecondsMap]);

  const label = period === 'year' ? String(range.start.getFullYear()) : period === 'month' ? formatDate(range.start, 'monthYear')
    : `${formatDate(range.start, 'dayMonth')} – ${formatDate(addDays(range.end, -1), 'dayMonth')}`;
  const hours = (value: number) => formatHours(value);

  // Visiting Insights is the tour's "look at your insights" step.
  useFocusEffect(useCallback(() => { markTourStep('insights'); }, []));

  return (
    <AppScreen large title={t('tabs.insights')}>
      <AppSegmentedControl value={period} onChange={value => {
        // Free plan: the last 30 days, so the yearly view is Premium.
        if (value === 'year' && !gate('history')) return;
        setPeriod(value);
        setAnchor(new Date());
      }} options={[
        { value: 'week', label: t('periods.week') }, { value: 'month', label: t('periods.month') }, { value: 'year', label: t('periods.year') },
      ]} />
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <AppIconButton icon={ChevronLeft} label={t('calendar.previous')} hitSlop={8} onPress={() => {
          if (!premium && previous.end <= freeHistoryStart && !gate('history')) return;
          setAnchor(shiftPeriod(period, anchor, -1));
        }} />
        <AppText variant="headline" align="center" style={{ flex: 1 }}>{label}</AppText>
        <AppIconButton icon={ChevronRight} label={t('calendar.next')} hitSlop={8} disabled={range.end > now} onPress={() => setAnchor(shiftPeriod(period, anchor, 1))} />
      </View>
      <AppListGroup>
        <AppListItem icon={Sparkles} iconColor={theme.colors.primary} title={t('analytics.title')} subtitle={t('analytics.entryHint')}
          onPress={() => router.push('/analytics')} />
        <AppListItem icon={Newspaper} iconColor={theme.colors.primary} title={t('recap.entry')} subtitle={t('recap.entryHint')}
          onPress={() => router.push('/recap')} />
      </AppListGroup>

      <GoalsSummary />

      {entries.isPending ? <SkeletonList rows={4} /> : total === 0 && previousTotal === 0 ? (
        <AppEmptyState icon={BarChart3} title={t('insights.emptyTitle')} message={t('insights.emptyBody')}
          action={<AppButton label={t('timer.startNew')} onPress={() => router.push('/timer/start')} />} />
      ) : (
        <>
          <StatRow>
            <StatCard label={t('insights.total')} value={formatDuration(total, { compact: true })}
              trend={<TrendIndicator change={change(total, previousToDate)} />} detail={t('insights.vsPrevious')} />
            <StatCard label={t('insights.dailyAverage')} value={formatDuration(average, { compact: true })}
              detail={t('insights.activeDays', { count: activeDays, total: days.length })} />
          </StatRow>
          <AppListGroup>
            <ListStat label={period === 'year' ? t('insights.mostActiveMonth') : t('insights.mostActiveDay')}
              value={best ? `${period === 'year' ? formatDate(best.start, 'monthYear') : formatDate(best.start, 'long')} · ${formatDuration(best.seconds, { compact: true })}` : '—'} />
            <ListStat label={t('insights.mostActiveProject')}
              value={topProject?.key ? `${lookups.projects.get(topProject.key)?.data.name ?? '—'} · ${formatDuration(topProject.seconds, { compact: true })}` : '—'} />
            <ListStat label={t('insights.previousPeriod')} value={formatDuration(previousTotal, { compact: true })} />
          </AppListGroup>

          <ScreenSection title={period === 'year' ? t('insights.byMonth') : t('insights.byDay')}>
            <BarChart labels={buckets.map(bucket => bucket.label)} series={[{ key: 'tracked', label: t('insights.tracked'), color: theme.chart[0], values: series }]}
              formatValue={value => formatDuration(value, { compact: true })} formatAxis={hours}
              labelEvery={period === 'month' ? 5 : 1}
              reference={average > 0 && period !== 'year' ? { value: average, label: t('insights.average') } : undefined}
              summary={t('insights.chartSummary', { total: formatDuration(total), best: best ? best.label : '—' })} />
          </ScreenSection>

          {slices.length ? (
            <ScreenSection title={t('insights.distribution')}>
              <AppSegmentedControl value={groupBy} onChange={setGroupBy} options={[
                { value: 'project', label: t('fields.project') }, { value: 'category', label: t('fields.category') },
              ]} />
              <DonutChart slices={slices} formatValue={value => formatDuration(value, { compact: true })} centerLabel={t('insights.total')}
                centerValue={formatDuration(total, { compact: true })}
                summary={t('charts.distributionSummary', { items: slices.map(slice => `${slice.label} ${formatPercent(slice.value / Math.max(1, total))}`).join(', ') })} />
            </ScreenSection>
          ) : null}

          {total > 0 ? (
            <ScreenSection title={t('insights.hourly')}>
              <HourHeatmap rows={weekdayOrder.map(day => matrix[day])} rowLabels={weekdayLabels} color={theme.chart[0]}
                formatValue={value => formatDuration(value, { compact: true })} summary={t('insights.hourlySummary')} />
              {hasPausedEntries ? <AppText variant="caption" tone="tertiary">{t('insights.hourlyApproximate')}</AppText> : null}
            </ScreenSection>
          ) : null}

          {planned && hasPlans ? (
            <ScreenSection title={t('insights.plannedVsActual')}>
              <BarChart labels={buckets.map(bucket => bucket.label)} labelEvery={period === 'month' ? 5 : 1}
                series={[
                  { key: 'planned', label: t('insights.planned'), color: theme.chart[6], values: planned },
                  { key: 'actual', label: t('insights.tracked'), color: theme.chart[0], values: series },
                ]}
                formatValue={value => formatDuration(value, { compact: true })} formatAxis={hours}
                summary={t('insights.plannedSummary', {
                  planned: formatDuration(planned.reduce((sum, value) => sum + value, 0)), actual: formatDuration(total),
                })} />
            </ScreenSection>
          ) : null}

          {estimates.length ? (
            <ScreenSection title={t('insights.estimates')}>
              <AppListGroup>
                {estimates.map(item => (
                  <View key={item.task.id} style={{ padding: 14, gap: 6 }}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
                      <AppText numberOfLines={1} style={{ flex: 1 }}>{item.task.data.title}</AppText>
                      <AppText variant="footnote" weight="semibold" tone={item.actual > item.estimate ? 'error' : 'success'} tabular>
                        {item.actual > item.estimate ? '+' : '−'}{formatDuration(Math.abs(item.actual - item.estimate), { compact: true })}
                      </AppText>
                    </View>
                    <AppProgressBar progress={item.actual / item.estimate} color={item.actual > item.estimate ? theme.colors.error : theme.chart[0]}
                      label={t('insights.estimateRow', { actual: formatDuration(item.actual), estimate: formatDuration(item.estimate) })} />
                    <AppText variant="caption" tone="secondary" tabular>
                      {t('insights.estimateRow', { actual: formatDuration(item.actual, { compact: true }), estimate: formatDuration(item.estimate, { compact: true }) })}
                    </AppText>
                  </View>
                ))}
              </AppListGroup>
            </ScreenSection>
          ) : null}

          <AppText variant="caption" tone="tertiary">{t('insights.localNote')}</AppText>
        </>
      )}
    </AppScreen>
  );
}

function ListStat({ label, value }: { label: string; value: string }) {
  return (
    <View accessible accessibilityLabel={`${label}, ${value}`} style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 12, paddingHorizontal: 16, paddingVertical: 12 }}>
      <AppText tone="secondary">{label}</AppText>
      <AppText weight="semibold" numberOfLines={1} style={{ flexShrink: 1, textAlign: 'right' }}>{value}</AppText>
    </View>
  );
}
