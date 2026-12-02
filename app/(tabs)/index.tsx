import { addDays, isSameDay, startOfDay } from 'date-fns';
import { useFocusEffect, useRouter } from 'expo-router';
import { CalendarPlus, CircleCheck, ClipboardList, Clock, ListPlus, Play, Plus } from 'lucide-react-native';
import { useCallback, useMemo, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';
import { DistributionBar, foldSlices } from '@/components/charts/Distribution';
import { markKey, WeekStrip } from '@/components/calendar/WeekStrip';
import {
  AppAvatar, AppBottomSheet, AppCheckbox, AppEmptyState, AppErrorState, AppIconButton, AppLink, AppListGroup, AppListItem, AppProgressBar,
  AppScreen, AppText, ScreenSection, SkeletonList,
} from '@/components/ui';
import { breakdown, totalIn } from '@/features/analytics/metrics';
import { CustomizeSheet } from '@/features/dashboard/CustomizeSheet';
import { useTodayLayout, type TodayWidget } from '@/features/dashboard/layout';
import { useProfile, useTasks, useTimeEntries, useTrackedTotals } from '@/features/data/hooks';
import { useLookups, useWeekStart } from '@/features/data/lookups';
import { useToday } from '@/features/data/useToday';
import { setPlannerCompleted, usePlannerItems, usePlannerMutation, type PlannerItem } from '@/features/planner/repository';
import { GoalsSummary } from '@/features/goals/components';
import { TourCard } from '@/features/help/components';
import { usePremiumGate } from '@/features/premium/gate';
import { isSpotlightActive, SpotlightTarget } from '@/features/help/spotlight';
import { useTour } from '@/features/help/tour';
import { startTodayWalkthrough, stopTodayWalkthrough } from '@/features/help/walkthrough';
import { OfflineBanner, SyncIndicator } from '@/features/synchronization/SyncIndicator';
import { TaskRow } from '@/features/tasks/TaskRow';
import { useSecondTick, useStartTimer } from '@/features/timer/components';
import { TimerCard } from '@/features/timer/TimerCard';
import { EntryRow } from '@/features/time-tracking/EntryRow';
import { synchronize } from '@/services/sync/engine';
import { useTheme } from '@/theme/ThemeProvider';
import { dayKey } from '@/utils/dates';
import { formatDate, formatDuration, formatMinuteOfDay } from '@/utils/format';
import { haptics } from '@/utils/haptics';

const emptyTotals = new Map<string, number>();
const TIMELINE_ROWS = 5;
const TASK_ROWS = 3;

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
  // Follows the current day (also across midnight) unless the user picked another day.
  const today = useToday();
  const [picked, setPicked] = useState<Date | null>(null);
  const date = picked ?? today;
  const setDate = (next: Date) => setPicked(isSameDay(next, today) ? null : startOfDay(next));
  const [customizing, setCustomizing] = useState(false);
  const [adding, setAdding] = useState(false);
  const [allTimeline, setAllTimeline] = useState(false);
  const [allTasks, setAllTasks] = useState(false);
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
  const gate = usePremiumGate();
  const start = useStartTimer();
  const togglePlan = usePlannerMutation((item: PlannerItem) => setPlannerCompleted(item, !item.completed));

  const entryList = entries.data;
  const taskList = tasks.data;
  const tracked = entryList ? totalIn(entryList, dayStart, dayEnd) : 0;
  const planItems = useMemo(() => plans.data ?? [], [plans.data]);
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
  }).sort((a, b) => (a.data.dueDate ?? '9999').localeCompare(b.data.dueDate ?? '9999')), [taskList, key]);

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
  ].sort((a, b) => b.at - a.at), [planItems, entryList, dayStart]);

  // Newest first. Collapsed, today starts at the latest row that has already begun (later plans are under "show all");
  // other days start at the top.
  // Read on render (no ticking): the window only needs to be right when the screen updates.
  const nowSecond = useSecondTick(false);
  const visibleTimeline = useMemo(() => {
    if (allTimeline || timeline.length <= TIMELINE_ROWS) return timeline;
    if (!isToday) return timeline.slice(0, TIMELINE_ROWS);
    const now = (nowSecond * 1000 - dayStart.getTime()) / 60_000;
    const started = timeline.findIndex(row => row.at <= now);
    const from = Math.min(started === -1 ? timeline.length : started, timeline.length - TIMELINE_ROWS);
    return timeline.slice(from, from + TIMELINE_ROWS);
  }, [timeline, allTimeline, isToday, dayStart, nowSecond]);

  // The Today walkthrough starts by itself once, the first time this screen is shown after the tour state loads.
  const tourLoaded = useTour(state => state.loaded);
  const walkthroughSeen = useTour(state => state.walkthrough);
  // Leaving Today (another screen on top) stops a running walkthrough, also one replayed from Help.
  useFocusEffect(useCallback(() => {
    const timer = tourLoaded && !walkthroughSeen ? setTimeout(() => { if (!isSpotlightActive()) startTodayWalkthrough(t); }, 900) : undefined;
    return () => { if (timer) clearTimeout(timer); stopTodayWalkthrough(); };
  }, [tourLoaded, walkthroughSeen, t]));

  const refresh = async () => {
    setRefreshing(true);
    await synchronize({ force: true }).finally(() => setRefreshing(false));
  };

  const name = profile.data?.displayName?.split(' ')[0];
  const sections: Record<TodayWidget, ReactNode> = {
    overview: (
      <SpotlightTarget id="today.summary">
      <View style={{ gap: 10, paddingHorizontal: 14, paddingVertical: 12, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface }}
        accessible accessibilityLabel={[`${formatDuration(tracked)} ${t('today.trackedToday')}`, planItems.length ? t('today.plansSummary', { done: plansDone, total: planItems.length }) : null, t('today.tasksSummary', { count: completedToday })].filter(Boolean).join(', ')}>
        <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 6 }}>
          <AppText variant="title" tabular>{formatDuration(tracked, { compact: true })}</AppText>
          <AppText variant="footnote" tone="secondary" style={{ flex: 1 }} numberOfLines={1}>{t('today.trackedToday')}</AppText>
          <AppText variant="footnote" tone="secondary" tabular numberOfLines={1}>
            {[planItems.length ? t('today.plansSummary', { done: plansDone, total: planItems.length }) : null, t('today.tasksSummary', { count: completedToday })].filter(Boolean).join(' · ')}
          </AppText>
        </View>
        {planItems.length ? <AppProgressBar progress={plansDone / planItems.length} label={t('today.planProgress')} color={colors.success} height={4} /> : null}
      </View>
      </SpotlightTarget>
    ),
    timer: isToday ? <TimerCard /> : null,
    // Shown once the account has goals (the Goals screen and Insights invite to create the first one).
    goals: <GoalsSummary limit={2} hideWhenEmpty />,
    timeline: (
      <SpotlightTarget id="today.timeline">
      <ScreenSection title={t('today.timeline')} action={<AppLink label={t('today.openPlanner')} onPress={() => router.push({ pathname: '/planner', params: { date: key } })} />}>
        {entries.isError || plans.isError ? <AppErrorState compact error={entries.error ?? plans.error} onRetry={() => { void entries.refetch(); void plans.refetch(); }} />
          : entries.isPending || plans.isPending ? <SkeletonList rows={3} /> : timeline.length === 0 ? (
          <AppEmptyState compact icon={CalendarPlus} title={t('today.emptyTimelineTitle')} message={t('today.emptyTimelineBody')} />
        ) : (
          <AppListGroup>
            {visibleTimeline.map(row => row.kind === 'entry' ? <EntryRow key={'e' + row.entry.id} entry={row.entry} lookups={lookups} /> : (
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
        <MoreToggle total={timeline.length} limit={TIMELINE_ROWS} expanded={allTimeline} onToggle={() => setAllTimeline(value => !value)} />
      </ScreenSection>
      </SpotlightTarget>
    ),
    tasks: (
      <ScreenSection title={t('today.dueTasks')} action={<AppLink label={t('today.allProjects')} onPress={() => router.push('/projects')} />}>
        {tasks.isError ? <AppErrorState compact error={tasks.error} onRetry={() => void tasks.refetch()} />
          : tasks.isPending ? <SkeletonList rows={2} /> : dueTasks.length === 0 ? (
          <AppEmptyState compact icon={CircleCheck} title={t('today.noDueTasks')} message={t('today.noDueTasksBody')} />
        ) : (
          <AppListGroup>
            {(allTasks ? dueTasks : dueTasks.slice(0, TASK_ROWS)).map(task => {
              const project = lookups.projects.get(task.data.projectId);
              return <TaskRow key={task.id} task={task} color={theme.entityColor(project?.data.color)} projectName={project?.data.name} trackedSeconds={tracking.get(task.id)} />;
            })}
          </AppListGroup>
        )}
        <MoreToggle total={dueTasks.length} limit={TASK_ROWS} expanded={allTasks} onToggle={() => setAllTasks(value => !value)} />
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
      headerLeft={<SyncIndicator />}
      headerRight={(
        <>
          <SpotlightTarget id="today.add"><AppIconButton icon={Plus} label={t('today.add')} onPress={() => setAdding(true)} /></SpotlightTarget>
          <Pressable accessibilityRole="button" accessibilityLabel={t('tabs.profile')} onPress={() => router.navigate('/profile')} hitSlop={6}>
            <AppAvatar name={profile.data?.displayName ?? ''} size={34} />
          </Pressable>
        </>
      )}
      onRefresh={refresh}
      refreshing={refreshing}>
      <OfflineBanner />
      <SpotlightTarget id="today.week">
        <WeekStrip date={date} onChange={next => setDate(startOfDay(next))} weekStartsOn={weekStartsOn} marked={marked} />
      </SpotlightTarget>
      {!isToday ? (
        <AppLink label={t('calendar.backToToday')} role="button" onPress={() => setDate(today)} />
      ) : null}
      {isToday ? <TourCard /> : null}
      {layout.widgets.filter(widget => widget.visible).map(widget => <View key={widget.id}>{sections[widget.id]}</View>)}
      {layout.widgets.every(widget => !widget.visible) ? (
        <AppEmptyState icon={ClipboardList} title={t('today.allHidden')} message={t('today.allHiddenBody')} />
      ) : null}
      {layout.widgets.some(widget => widget.visible) ? (
        <AppLink label={t('today.customize')} role="button" align="center" onPress={() => { if (gate('customize')) setCustomizing(true); }} />
      ) : null}
      <AppBottomSheet visible={adding} onClose={() => setAdding(false)} title={t('today.add')}>
        <AppListGroup>
          {[
            { icon: ListPlus, label: t('today.actions.task'), go: () => router.push('/tasks/edit') },
            { icon: CalendarPlus, label: t('today.actions.plan'), go: () => router.push({ pathname: '/planner/edit', params: { date: key } }) },
            { icon: Clock, label: t('today.actions.manual'), go: () => router.push({ pathname: '/entries/edit', params: { date: key } }) },
          ].map(action => (
            <AppListItem key={action.label} icon={action.icon} title={action.label} onPress={() => { setAdding(false); action.go(); }} />
          ))}
        </AppListGroup>
      </AppBottomSheet>
      <CustomizeSheet visible={customizing} onClose={() => setCustomizing(false)} widgets={layout.widgets} onChange={layout.save}
        onReset={layout.reset} />
    </AppScreen>
  );
}


function MoreToggle({ total, limit, expanded, onToggle }: { total: number; limit: number; expanded: boolean; onToggle: () => void }) {
  const { t } = useTranslation();
  if (total <= limit) return null;
  return (
    <AppLink label={expanded ? t('today.showLess') : t('today.showAll', { count: total })} role="button" onPress={onToggle} />
  );
}
