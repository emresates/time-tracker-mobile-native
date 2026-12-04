import { addDays, startOfDay } from 'date-fns';
import { useLocalSearchParams, useRouter } from 'expo-router';
import {
  CalendarCheck, ChevronLeft, ChevronRight, Clock3, Flame, Sunrise, Target, Trophy, TrendingDown, TrendingUp, type LucideIcon,
} from 'lucide-react-native';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { BarChart } from '@/components/charts/BarChart';
import { AppButton, AppIconButton, AppProgressBar, AppScreen, AppText, ColorDot, ScreenSection, SkeletonList } from '@/components/ui';
import { useAnalyticsReport } from '@/features/analytics/useReport';
import { useTimeEntries } from '@/features/data/hooks';
import { useLookups, useWeekStart } from '@/features/data/lookups';
import { goalProgress } from '@/features/goals/progress';
import { useGoals } from '@/features/goals/repository';
import { deviceTimeZone } from '@/features/notifications/zone';
import { usePlannerItems } from '@/features/planner/repository';
import { PremiumLockCard } from '@/features/premium/components';
import { usePremiumGate } from '@/features/premium/gate';
import { FREE_LIMITS } from '@/features/premium/plan';
import { usePremium } from '@/features/premium/state';
import { useTheme } from '@/theme/ThemeProvider';
import { dayKey, daysBetween, periodRange, shiftPeriod } from '@/utils/dates';
import { formatDate, formatDuration, formatMinuteOfDay, formatPercent } from '@/utils/format';

const parseDay = (value: unknown) => {
  const match = typeof value === 'string' ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(value) : null;
  return match ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3])) : new Date();
};

/**
 * "Your week": the story of one week (the weekly report notification opens it). The headline numbers, the daily
 * rhythm and the highlights are free; categories, goals, plan adherence and records are the Premium recap.
 */
export default function WeeklyRecap() {
  const { t } = useTranslation();
  const router = useRouter();
  const theme = useTheme();
  const { colors, radius } = theme;
  const params = useLocalSearchParams<{ week?: string }>();
  const weekStartsOn = useWeekStart();
  const lookups = useLookups();
  const premium = usePremium();
  const gate = usePremiumGate();
  const [anchor, setAnchor] = useState(() => parseDay(params.week));
  const [timeZone] = useState(deviceTimeZone);
  const [openedAt] = useState(() => Date.now());

  const range = useMemo(() => periodRange('week', anchor, weekStartsOn), [anchor, weekStartsOn]);
  const from = dayKey(range.start);
  const to = dayKey(addDays(range.end, -1));
  const now = new Date();
  const current = range.end > now;
  const { report, loading } = useAnalyticsReport({ from, to, timeZone, bucket: 'day', weekStartsOn });
  const plans = usePlannerItems(from, to);
  const goals = useGoals();
  const entries = useTimeEntries({ from: addDays(range.start, -1), until: range.end });

  const days = daysBetween(range.start, range.end);
  const perDay = new Map((report?.trend ?? []).map(point => [point.start, point.seconds]));
  const values = days.map(day => (day > now ? null : perDay.get(dayKey(day)) ?? 0));
  const labels = days.map(day => formatDate(day, 'weekdayShort').replace('.', '').slice(0, 3));
  const totals = report?.totals;
  const total = totals?.seconds ?? 0;
  const bestIndex = values.reduce<number>((best, value, index) => ((value ?? 0) > (values[best] ?? 0) ? index : best), 0);
  const best = (values[bestIndex] ?? 0) > 0 ? { day: days[bestIndex], seconds: values[bestIndex]! } : null;
  const topProject = report?.projects.find(item => item.id);
  const topCategories = (report?.categories ?? []).filter(item => item.seconds > 0).slice(0, 5);

  const goalWeek = useMemo(() => {
    if (!goals.data?.length || !entries.data) return null;
    const until = Math.min(openedAt, range.end.getTime() - 1);
    const rows = goals.data.map(goal => {
      const progress = goalProgress(goal.data, entries.data, { now: until, timeZone, weekStartsOn, historyLength: 7 });
      const periods = goal.data.period === 'Weekly' ? progress.history.slice(-1) : progress.history.filter(period => period.key >= from);
      return { goal, met: periods.filter(period => period.met).length, total: periods.length };
    });
    return { rows, met: rows.reduce((sum, row) => sum + row.met, 0), total: rows.reduce((sum, row) => sum + row.total, 0) };
  }, [goals.data, entries.data, range.end, timeZone, weekStartsOn, from, openedAt]);

  // Longest single entry that started this week. (The report's record is all-time: a longer entry from another
  // week hid this week's, and a later week's record showed up when looking back.)
  const longestSeconds = useMemo(() => {
    const start = range.start.getTime();
    const end = range.end.getTime();
    let longest = 0;
    for (const entry of entries.data ?? []) {
      const at = Date.parse(entry.startedAt);
      if (at >= start && at < end && entry.durationSeconds > longest) longest = entry.durationSeconds;
    }
    return longest;
  }, [entries.data, range.start, range.end]);

  const planned = plans.data ?? [];
  const plannedDone = planned.filter(item => item.completed).length;
  const plannedSeconds = planned.reduce((sum, item) => sum + item.durationMinutes * 60, 0);

  const freeHistoryStart = addDays(startOfDay(now), -(FREE_LIMITS.insightDays - 1));
  const previous = () => {
    const target = shiftPeriod('week', anchor, -1);
    if (!premium && periodRange('week', target, weekStartsOn).end <= freeHistoryStart && !gate('history')) return;
    setAnchor(target);
  };

  const label = `${formatDate(range.start, 'dayMonth')} – ${formatDate(addDays(range.end, -1), 'dayMonth')}`;
  const changeValue = totals?.change ?? null;
  // A week in progress is not compared with a whole one until its last day.
  const comparable = !current || dayKey(now) === to;
  const headline = !total ? t('recap.headlineEmpty')
    : !comparable ? t('recap.headlineSoFar', { days: days.filter(day => day <= now).length })
    : changeValue !== null && changeValue >= 0.1 ? t('recap.headlineUp', { percent: Math.round(changeValue * 100) })
      : changeValue !== null && changeValue <= -0.1 ? t('recap.headlineDown', { percent: Math.round(-changeValue * 100) })
        : t('recap.headlineSteady');

  const details = (
    <View style={{ gap: 16 }}>
      {topCategories.length ? (
        <ScreenSection title={t('recap.categories')}>
          <View style={{ gap: 12 }}>
            {topCategories.map(item => {
              const category = item.id ? lookups.categories.get(item.id) : undefined;
              const color = category ? theme.entityColor(category.data.color) : theme.chartOther;
              return (
                <View key={item.id ?? 'none'} style={{ gap: 6 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <ColorDot color={color} />
                    <AppText numberOfLines={1} style={{ flex: 1 }}>{category?.data.name ?? t('insights.noCategory')}</AppText>
                    <AppText variant="footnote" tone="secondary" tabular>{formatPercent(item.share)}</AppText>
                    <AppText variant="footnote" weight="semibold" tabular>{formatDuration(item.seconds, { compact: true })}</AppText>
                  </View>
                  <AppProgressBar progress={item.share} color={color} label={category?.data.name ?? t('insights.noCategory')} />
                </View>
              );
            })}
          </View>
        </ScreenSection>
      ) : null}

      <View style={{ flexDirection: 'row', gap: 12 }}>
        <Highlight icon={Target} color={colors.success} label={t('recap.goals')}
          value={goalWeek?.total ? `${goalWeek.met}/${goalWeek.total}` : '—'}
          detail={goalWeek?.total ? t('recap.goalsDetail', { percent: Math.round((goalWeek.met / goalWeek.total) * 100) }) : t('recap.noGoals')} />
        <Highlight icon={CalendarCheck} color={colors.primary} label={t('recap.plan')}
          value={planned.length ? `${plannedDone}/${planned.length}` : '—'}
          detail={planned.length ? t('recap.planDetail', { planned: formatDuration(plannedSeconds, { compact: true }) }) : t('recap.noPlans')} />
      </View>
      <View style={{ flexDirection: 'row', gap: 12 }}>
        <Highlight icon={Trophy} color={colors.warning} label={t('recap.longest')}
          value={longestSeconds > 0 ? formatDuration(longestSeconds, { compact: true }) : '—'}
          detail={t('recap.longestDetail')} />
        <Highlight icon={Sunrise} color={theme.chart[3]} label={t('recap.peak')}
          value={report?.hourly.peakHour != null ? formatMinuteOfDay(report.hourly.peakHour * 60) : '—'}
          detail={report?.pomodoro.focusSeconds ? t('recap.focus', { duration: formatDuration(report.pomodoro.focusSeconds, { compact: true }) }) : t('recap.peakDetail')} />
      </View>
      {goalWeek?.rows.length ? (
        <View style={{ gap: 8 }}>
          {goalWeek.rows.map(row => (
            <View key={row.goal.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Flame size={14} color={row.met === row.total && row.total ? colors.warning : colors.textTertiary} />
              <AppText variant="footnote" numberOfLines={1} style={{ flex: 1 }}>{row.goal.data.title}</AppText>
              <AppText variant="footnote" tone="secondary" tabular>
                {t(row.goal.data.period === 'Daily' ? 'recap.goalDays' : 'recap.goalWeek', { met: row.met, total: row.total })}
              </AppText>
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );

  return (
    <AppScreen back="back" title={t('recap.title')}>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <AppIconButton icon={ChevronLeft} label={t('calendar.previous')} hitSlop={8} onPress={previous} />
        <AppText variant="headline" align="center" style={{ flex: 1 }}>{current ? t('recap.thisWeek') : label}</AppText>
        <AppIconButton icon={ChevronRight} label={t('calendar.next')} hitSlop={8} disabled={current} onPress={() => setAnchor(shiftPeriod('week', anchor, 1))} />
      </View>

      {loading ? <SkeletonList rows={4} /> : (
        <>
          <View style={{ padding: 20, gap: 6, borderRadius: radius.xl, backgroundColor: colors.primarySoft }}>
            <AppText variant="footnote" weight="semibold" tone="accent">{current ? label : t('recap.weekOf', { range: label })}</AppText>
            <AppText style={{ fontSize: 40, lineHeight: 46 }} weight="bold" tabular>{formatDuration(total, { compact: true })}</AppText>
            <AppText tone="secondary">{headline}</AppText>
            <View style={{ flexDirection: 'row', gap: 16, marginTop: 6 }}>
              <HeroStat icon={changeValue !== null && changeValue < 0 ? TrendingDown : TrendingUp}
                text={changeValue === null ? t('recap.noPrevious') : t('recap.vsLast', { duration: formatDuration(totals?.previousSeconds ?? 0, { compact: true }) })} />
              <HeroStat icon={Clock3} text={t('recap.activeDays', { count: totals?.activeDays ?? 0, total: 7 })} />
            </View>
          </View>

          <ScreenSection title={t('recap.rhythm')}>
            <BarChart labels={labels} series={[{ key: 'tracked', label: t('insights.tracked'), color: theme.chart[0], values }]}
              formatValue={value => formatDuration(value, { compact: true })} formatAxis={value => formatDuration(value, { compact: true })}
              initialSelection={best ? bestIndex : null}
              summary={t('insights.chartSummary', { total: formatDuration(total), best: best ? formatDate(best.day, 'weekday') : '—' })} />
          </ScreenSection>

          <View style={{ flexDirection: 'row', gap: 12 }}>
            <Highlight icon={Trophy} color={colors.warning} label={t('recap.bestDay')}
              value={best ? formatDate(best.day, 'weekday') : '—'} detail={best ? formatDuration(best.seconds, { compact: true }) : t('recap.nothingYet')} />
            <Highlight icon={Flame} color={colors.primary} label={t('recap.topProject')}
              value={topProject?.id ? lookups.projects.get(topProject.id)?.data.name ?? '—' : '—'}
              detail={topProject?.id ? formatDuration(topProject.seconds, { compact: true }) : t('recap.nothingYet')} />
          </View>

          {premium ? details : <PremiumLockCard feature="weeklyRecap" preview={details} />}

          {!total && current ? <AppButton label={t('timer.startNew')} onPress={() => router.push('/timer/start')} /> : null}
          <AppButton label={t('recap.openInsights')} variant="secondary" onPress={() => router.push('/insights')} />
        </>
      )}
    </AppScreen>
  );
}

function HeroStat({ icon: Icon, text }: { icon: LucideIcon; text: string }) {
  const { colors } = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, flexShrink: 1 }}>
      <Icon size={14} color={colors.primary} />
      <AppText variant="footnote" tone="secondary" numberOfLines={1} style={{ flexShrink: 1 }}>{text}</AppText>
    </View>
  );
}

function Highlight({ icon: Icon, color, label, value, detail }: { icon: LucideIcon; color: string; label: string; value: string; detail: string }) {
  const { colors, radius } = useTheme();
  return (
    <View style={{ flex: 1, padding: 14, gap: 6, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface }}
      accessible accessibilityLabel={`${label}: ${value}, ${detail}`}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        <Icon size={15} color={color} />
        <AppText variant="caption" tone="secondary" numberOfLines={1} style={{ flex: 1 }}>{label}</AppText>
      </View>
      <AppText variant="headline" numberOfLines={1}>{value}</AppText>
      <AppText variant="caption" tone="tertiary" numberOfLines={1}>{detail}</AppText>
    </View>
  );
}
