import { addDays, isSameDay, startOfDay } from 'date-fns';
import { useRouter } from 'expo-router';
import { CalendarPlus, CircleCheck, ClipboardList, Clock, LayoutGrid, ListPlus, Play } from 'lucide-react-native';
import { useMemo, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';
import { DistributionBar, foldSlices } from '@/components/charts/Distribution';
import { markKey, WeekStrip } from '@/components/calendar/WeekStrip';
import {
  AppAvatar, AppCheckbox, AppEmptyState, AppIconButton, AppListGroup, AppProgressBar, AppScreen, AppText, ScreenSection,
  SkeletonList, StatCard, StatRow,
} from '@/components/ui';
import { breakdown, totalIn } from '@/features/analytics/metrics';
import { CustomizeSheet } from '@/features/dashboard/CustomizeSheet';
import { useTodayLayout, type TodayWidget } from '@/features/dashboard/layout';
import { useProfile, useTasks, useTimeEntries, useTrackedTotals } from '@/features/data/hooks';
import { useLookups, useWeekStart } from '@/features/data/lookups';
import { setPlannerCompleted, usePlannerItems, usePlannerMutation, type PlannerItem } from '@/features/planner/repository';
import { OfflineBanner, SyncIndicator } from '@/features/synchronization/SyncIndicator';
import { TaskRow } from '@/features/tasks/TaskRow';
import { useStartTimer } from '@/features/timer/components';
import { TimerCard } from '@/features/timer/TimerCard';
import { EntryRow } from '@/features/time-tracking/EntryRow';
import { synchronize } from '@/services/sync/engine';
import { useTheme } from '@/theme/ThemeProvider';
import { dayKey } from '@/utils/dates';
import { formatDate, formatDuration, formatMinuteOfDay, formatPercent } from '@/utils/format';
import { haptics } from '@/utils/haptics';

const emptyTotals = new Map<string, number>();

function greetingKey(hour: number) {
  if (hour < 5) return 'today.greetingNight' as const;
  if (hour < 12) return 'today.greetingMorning' as const;
  if (hour < 18) return 'today.greetingAfternoon' as const;
  return 'today.greetingEvening' as const;
}

export default function Today() {
  const { t } = useTranslation();
  const router = useRouter();
  const theme = useTheme();
  const { colors, radius } = theme;
  const weekStartsOn = useWeekStart();
  const [date, setDate] = useState(() => startOfDay(new Date()));
  const [customizing, setCustomizing] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const dayStart = date;
  const dayEnd = useMemo(() => addDays(date, 1), [date]);
  const key = dayKey(date);
  const isToday = isSameDay(date, new Date());

  const profile = useProfile();
  const entries = useTimeEntries({ from: dayStart, until: dayEnd });
  const weekEntries = useTimeEntries({ from: addDays(date, -7), until: addDays(date, 8) });
  const taskTotals = useTrackedTotals('task');
  const plans = usePlannerItems(key, key);
  const weekPlans = usePlannerItems(dayKey(addDays(date, -7)), dayKey(addDays(date, 7)));
  const tasks = useTasks();
  const lookups = useLookups();
  const layout = useTodayLayout();
  const start = useStartTimer();
  const togglePlan = usePlannerMutation((item: PlannerItem) => setPlannerCompleted(item, !item.completed));

  const entryList = entries.data;
  const taskList = tasks.data;
  const tracked = entryList ? totalIn(entryList, dayStart, dayEnd) : 0;
  const planItems = useMemo(() => plans.data ?? [], [plans.data]);
  const plannedMinutes = planItems.reduce((sum, item) => sum + item.durationMinutes, 0);
  const remainingMinutes = planItems.filter(item => !item.completed).reduce((sum, item) => sum + item.durationMinutes, 0);
  const plansDone = planItems.filter(item => item.completed).length;
  const completedToday = (taskList ?? []).filter(task => task.completedAt && isSameDay(new Date(task.completedAt), date)).length;

  const marked = useMemo(() => {
    const set = new Set<string>();
    for (const entry of weekEntries.data ?? []) set.add(markKey(new Date(entry.startedAt)));
    for (const plan of weekPlans.data ?? []) { const [y, m, d] = plan.date.split('-').map(Number); set.add(`${y}-${m - 1}-${d}`); }
    return set;
  }, [weekEntries.data, weekPlans.data]);

  const dueTasks = useMemo(() => (taskList ?? []).filter(task => {
    if (task.data.status === 'Completed' || task.data.status === 'Cancelled') return false;
    if (task.data.dueDate) return task.data.dueDate <= key;
    return task.data.status === 'InProgress';
  }).sort((a, b) => (a.data.dueDate ?? '9999').localeCompare(b.data.dueDate ?? '9999')).slice(0, 6), [taskList, key]);

  const tracking = taskTotals.data ?? emptyTotals;

  const slices = useMemo(() => {
    if (!entryList) return [];
    const parts = breakdown(entryList, dayStart, dayEnd, entry => entry.activity.projectId ?? null);
    return foldSlices(parts.map(part => {
      const project = part.key ? lookups.projects.get(part.key) : undefined;
      return { key: part.key ?? 'none', label: project?.data.name ?? t('today.noProject'), value: part.seconds, color: project ? theme.entityColor(project.data.color) : theme.chartOther };
    }), t('charts.other'), theme.chartOther);
  }, [entryList, dayStart, dayEnd, lookups, t, theme]);

  type TimelineRow = { kind: 'plan'; at: number; plan: PlannerItem } | { kind: 'entry'; at: number; entry: NonNullable<typeof entries.data>[number] };
  const timeline = useMemo<TimelineRow[]>(() => [
    ...planItems.map(plan => ({ kind: 'plan' as const, at: plan.startMinute, plan })),
    ...(entryList ?? []).map(entry => ({ kind: 'entry' as const, at: Math.max(0, (Date.parse(entry.startedAt) - dayStart.getTime()) / 60_000), entry })),
  ].sort((a, b) => a.at - b.at), [planItems, entryList, dayStart]);

  const refresh = async () => {
    setRefreshing(true);
    await synchronize({ force: true }).finally(() => setRefreshing(false));
  };

  const name = profile.data?.displayName?.split(' ')[0];
  const sections: Record<TodayWidget, ReactNode> = {
    overview: (
      <View style={{ gap: 12 }}>
        <StatRow>
          <StatCard label={t('today.tracked')} value={formatDuration(tracked, { compact: true })} />
          <StatCard label={t('today.planned')} value={formatDuration(plannedMinutes * 60, { compact: true })}
            detail={plannedMinutes ? t('today.remaining', { value: formatDuration(remainingMinutes * 60, { compact: true }) }) : undefined} />
          <StatCard label={t('today.tasksDone')} value={String(completedToday)} />
        </StatRow>
        {planItems.length ? (
          <View style={{ gap: 6 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <AppText variant="footnote" tone="secondary">{t('today.planProgress')}</AppText>
              <AppText variant="footnote" weight="semibold" tabular>{plansDone}/{planItems.length} · {formatPercent(plansDone / planItems.length)}</AppText>
            </View>
            <AppProgressBar progress={plansDone / planItems.length} label={t('today.planProgress')} color={colors.success} />
          </View>
        ) : null}
      </View>
    ),
    timer: isToday ? <TimerCard /> : null,
    quickActions: (
      <View style={{ flexDirection: 'row', gap: 8 }}>
        {[
          { icon: Play, label: t('today.actions.timer'), onPress: () => router.push('/timer/start') },
          { icon: ListPlus, label: t('today.actions.task'), onPress: () => router.push('/tasks/edit') },
          { icon: CalendarPlus, label: t('today.actions.plan'), onPress: () => router.push({ pathname: '/planner/edit', params: { date: key } }) },
          { icon: Clock, label: t('today.actions.manual'), onPress: () => router.push({ pathname: '/entries/edit', params: { date: key } }) },
        ].map(action => (
          <Pressable key={action.label} accessibilityRole="button" accessibilityLabel={action.label} onPress={action.onPress}
            style={({ pressed }) => ({ flex: 1, alignItems: 'center', gap: 6, paddingVertical: 12, borderRadius: radius.md, backgroundColor: pressed ? colors.surfacePressed : colors.surface, borderWidth: 1, borderColor: colors.border })}>
            <action.icon size={19} color={colors.primary} />
            <AppText variant="caption" weight="semibold" numberOfLines={1} align="center">{action.label}</AppText>
          </Pressable>
        ))}
      </View>
    ),
    timeline: (
      <ScreenSection title={t('today.timeline')} action={<AppText variant="footnote" tone="accent" weight="semibold" onPress={() => router.push({ pathname: '/planner', params: { date: key } })} accessibilityRole="link">{t('today.openPlanner')}</AppText>}>
        {entries.isPending || plans.isPending ? <SkeletonList rows={3} /> : timeline.length === 0 ? (
          <AppEmptyState compact icon={CalendarPlus} title={t('today.emptyTimelineTitle')} message={t('today.emptyTimelineBody')} />
        ) : (
          <AppListGroup>
            {timeline.map(row => row.kind === 'entry' ? <EntryRow key={'e' + row.entry.id} entry={row.entry} lookups={lookups} /> : (
              <View key={'p' + row.plan.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 10, minHeight: 56 }}>
                <AppCheckbox checked={row.plan.completed} label={row.plan.title} color={theme.entityColor(row.plan.color)}
                  onPress={() => { if (!row.plan.completed) haptics.success(); togglePlan.mutate(row.plan); }} />
                <Pressable style={{ flex: 1, gap: 2 }} accessibilityRole="button" accessibilityHint={t('planner.editHint')}
                  onPress={() => router.push({ pathname: '/planner/edit', params: { id: row.plan.id } })}>
                  <AppText numberOfLines={1} strike={row.plan.completed} tone={row.plan.completed ? 'secondary' : 'primary'}>{row.plan.title}</AppText>
                  <AppText variant="footnote" tone="secondary">
                    {formatMinuteOfDay(row.plan.startMinute)} – {formatMinuteOfDay((row.plan.startMinute + row.plan.durationMinutes) % 1440)} · {row.plan.seriesId ? t('recurrence.recurring') : t('today.plannedBadge')}
                  </AppText>
                </Pressable>
                <AppIconButton icon={Play} label={t('planner.startTimer')} size={17} variant="tinted"
                  onPress={() => { void start({ description: row.plan.title, projectId: row.plan.projectId, categoryId: row.plan.categoryId }); }} />
              </View>
            ))}
          </AppListGroup>
        )}
      </ScreenSection>
    ),
    tasks: (
      <ScreenSection title={t('today.dueTasks')} action={<AppText variant="footnote" tone="accent" weight="semibold" onPress={() => router.push('/projects')} accessibilityRole="link">{t('today.allProjects')}</AppText>}>
        {tasks.isPending ? <SkeletonList rows={2} /> : dueTasks.length === 0 ? (
          <AppEmptyState compact icon={CircleCheck} title={t('today.noDueTasks')} message={t('today.noDueTasksBody')} />
        ) : (
          <AppListGroup>
            {dueTasks.map(task => {
              const project = lookups.projects.get(task.data.projectId);
              return <TaskRow key={task.id} task={task} color={theme.entityColor(project?.data.color)} projectName={project?.data.name} trackedSeconds={tracking.get(task.id)} />;
            })}
          </AppListGroup>
        )}
      </ScreenSection>
    ),
    distribution: slices.length ? (
      <ScreenSection title={t('today.distribution')}>
        <DistributionBar slices={slices} formatValue={value => formatDuration(value, { compact: true })}
          summary={t('charts.distributionSummary', { items: slices.map(slice => `${slice.label} ${formatDuration(slice.value)}`).join(', ') })} />
      </ScreenSection>
    ) : null,
  };

  return (
    <AppScreen
      large
      title={isToday ? (name ? t(greetingKey(new Date().getHours()), { name }) : t('tabs.today')) : formatDate(date, 'long')}
      subtitle={formatDate(date, 'long')}
      headerLeft={<SyncIndicator />}
      headerRight={(
        <>
          <AppIconButton icon={LayoutGrid} label={t('today.customize')} onPress={() => setCustomizing(true)} />
          <Pressable accessibilityRole="button" accessibilityLabel={t('tabs.profile')} onPress={() => router.navigate('/profile')} hitSlop={6}>
            <AppAvatar name={profile.data?.displayName ?? ''} size={34} />
          </Pressable>
        </>
      )}
      onRefresh={refresh}
      refreshing={refreshing}>
      <OfflineBanner />
      <WeekStrip date={date} onChange={next => setDate(startOfDay(next))} weekStartsOn={weekStartsOn} marked={marked} />
      {!isToday ? (
        <AppText variant="footnote" tone="accent" weight="semibold" accessibilityRole="button" onPress={() => setDate(startOfDay(new Date()))}>
          {t('calendar.backToToday')}
        </AppText>
      ) : null}
      {layout.widgets.filter(widget => widget.visible).map(widget => <View key={widget.id}>{sections[widget.id]}</View>)}
      {layout.widgets.every(widget => !widget.visible) ? (
        <AppEmptyState icon={ClipboardList} title={t('today.allHidden')} message={t('today.allHiddenBody')} />
      ) : null}
      <CustomizeSheet visible={customizing} onClose={() => setCustomizing(false)} widgets={layout.widgets} onChange={layout.save}
        onReset={layout.reset} />
    </AppScreen>
  );
}

