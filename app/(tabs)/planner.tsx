import { useQueryClient } from '@tanstack/react-query';
import { addDays, addMonths, isSameDay, startOfDay, startOfMonth, startOfWeek } from 'date-fns';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { CalendarCog, CalendarDays, ChevronLeft, ChevronRight, Move, Plus } from 'lucide-react-native';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, ScrollView, View } from 'react-native';
import { markKey, WeekStrip } from '@/components/calendar/WeekStrip';
import { AppBanner, AppErrorState, AppIconButton, AppLink, AppScreen, AppSegmentedControl, AppText, showToast, SkeletonList } from '@/components/ui';
import { useTasks, useTimeEntries } from '@/features/data/hooks';
import { useLookups, useWeekStart } from '@/features/data/lookups';
import { AgendaView, MonthView, WeekView } from '@/features/planner/CalendarViews';
import { TourHint } from '@/features/help/components';
import { SpotlightTarget } from '@/features/help/spotlight';
import { DayActionsSheet } from '@/features/planner/DayActionsSheet';
import { DayTimeline } from '@/features/planner/DayTimeline';
import { eventsOnDay, type CalendarEvent } from '@/features/calendar/events';
import { useCalendarEvents } from '@/features/calendar/state';
import { movePlannerItem, setPlannerCompleted, usePlannerItems, usePlannerMutation, type PlannerItem } from '@/features/planner/repository';
import { useStartTimer } from '@/features/timer/components';
import { useSession } from '@/services/api/session';
import { kvGet, kvSet, userKey } from '@/services/database/db';
import { useTheme } from '@/theme/ThemeProvider';
import { dayKey, fromDayKey } from '@/utils/dates';
import { errorMessage } from '@/utils/errors';
import { formatDate } from '@/utils/format';
import { haptics } from '@/utils/haptics';

type PlannerView = 'day' | 'week' | 'month' | 'agenda';
const AGENDA_DAYS = 14;

export default function Planner() {
  const params = useLocalSearchParams<{ date?: string; view?: string }>();
  const view = (['day', 'week', 'month', 'agenda'] as const).find(value => value === params.view) ?? 'day';
  return <PlannerScreen key={`${params.date ?? 'today'}-${view}`} initial={params.date ? fromDayKey(params.date) : startOfDay(new Date())} initialView={view} />;
}

function PlannerScreen({ initial, initialView }: { initial: Date; initialView: PlannerView }) {
  const { t } = useTranslation();
  const router = useRouter();
  const { colors, spacing } = useTheme();
  const client = useQueryClient();
  const weekStartsOn = useWeekStart();
  const lookups = useLookups();
  const start = useStartTimer();
  const [view, setView] = useState<PlannerView>(initialView);
  const [anchor, setAnchor] = useState(initial);
  // The day the day-actions sheet is open for (Day view: the shown day; Week/Month: a long-pressed day).
  const [actionsDay, setActionsDay] = useState<Date | null>(null);
  const gestureHint = useGestureHint();

  // One query window covering what the current view shows (plus the previous day for items crossing midnight).
  const window = useMemo(() => {
    if (view === 'day') return { from: addDays(anchor, -1), to: anchor };
    if (view === 'week') { const first = startOfWeek(anchor, { weekStartsOn }); return { from: addDays(first, -1), to: addDays(first, 6) }; }
    if (view === 'month') { const first = startOfWeek(startOfMonth(anchor), { weekStartsOn }); return { from: first, to: addDays(first, 41) }; }
    return { from: anchor, to: addDays(anchor, AGENDA_DAYS - 1) };
  }, [view, anchor, weekStartsOn]);
  const items = usePlannerItems(dayKey(window.from), dayKey(window.to));
  const entries = useTimeEntries({ from: window.from, until: addDays(window.to, 1) });
  const tasks = useTasks();
  // Premium calendar integration: the day's device calendar events (empty when off).
  // Premium calendar integration: device calendar events of what the view shows (empty when off; none on the month view).
  const eventRange = useMemo(() => {
    if (view === 'week') { const first = startOfWeek(anchor, { weekStartsOn }); return { from: first, to: addDays(first, 7) }; }
    if (view === 'agenda') return { from: anchor, to: addDays(anchor, AGENDA_DAYS) };
    // The month grid always shows 6 weeks from the week of the 1st.
    if (view === 'month') { const first = startOfWeek(startOfMonth(anchor), { weekStartsOn }); return { from: first, to: addDays(first, 42) }; }
    return { from: anchor, to: addDays(anchor, 1) };
  }, [view, anchor, weekStartsOn]);
  const calendarEvents = useCalendarEvents(eventRange.from, eventRange.to);
  const dayEvents = useMemo(() => eventsOnDay(calendarEvents, anchor.getTime(), addDays(anchor, 1).getTime()), [calendarEvents, anchor]);
  const openEvent = (event: CalendarEvent) => router.push({
    pathname: '/calendar/event',
    params: { id: event.id, title: event.title, start: String(event.start), end: String(event.end), allDay: event.allDay ? '1' : '0', location: event.location ?? '', color: event.color },
  });
  const weekItems = usePlannerItems(dayKey(startOfWeek(anchor, { weekStartsOn })), dayKey(addDays(startOfWeek(anchor, { weekStartsOn }), 6)));

  const toggle = usePlannerMutation((item: PlannerItem) => setPlannerCompleted(item, !item.completed));
  const persistMove = (item: PlannerItem, startMinute: number, durationMinutes: number) => {
    // Optimistic: update the cached rows immediately, then persist.
    client.setQueriesData<PlannerItem[]>({ queryKey: ['planner'] }, rows => rows?.map(row => row.id === item.id ? { ...row, startMinute, durationMinutes } : row));
    return movePlannerItem(item, startMinute, durationMinutes)
      .finally(() => { void client.invalidateQueries({ queryKey: ['planner'] }); });
  };
  const move = (item: PlannerItem, startMinute: number, durationMinutes: number) => {
    gestureHint.dismiss();
    persistMove(item, startMinute, durationMinutes).then(() => {
      // A drag on a recurring block changes only that date; say so, and offer Undo like other quick edits.
      showToast(item.seriesId ? t('planner.movedOccurrence') : t('planner.moved'), {
        action: {
          label: t('common.undo'),
          onPress: () => {
            persistMove({ ...item, startMinute, durationMinutes }, item.startMinute, item.durationMinutes)
              .catch(error => showToast(errorMessage(error, t), { tone: 'error' }));
          },
        },
      });
    }, error => showToast(errorMessage(error, t), { tone: 'error' }));
  };

  const openItem = (item: PlannerItem) => router.push({ pathname: '/planner/edit', params: { id: item.id } });
  const create = (day: Date, minute: number) => router.push({ pathname: '/planner/edit', params: { date: dayKey(day), minute: String(minute) } });
  const toggleItem = (item: PlannerItem) => { if (!item.completed) haptics.success(); toggle.mutate(item); };
  const startFor = (item: PlannerItem) => { void start({ description: item.title, projectId: item.projectId, categoryId: item.categoryId }); };
  const step = (amount: number) => setAnchor(current => view === 'day' ? addDays(current, amount)
    : view === 'week' ? addDays(current, amount * 7)
      : view === 'month' ? startOfMonth(addMonths(current, amount))
        : addDays(current, amount * AGENDA_DAYS));

  const title = view === 'month' ? formatDate(anchor, 'monthYear') : view === 'day' ? formatDate(anchor, 'long')
    : `${formatDate(window.from, 'dayMonth')} – ${formatDate(window.to, 'dayMonth')}`;
  const marked = new Set((weekItems.data ?? []).map(item => markKey(fromDayKey(item.date))));
  const today = startOfDay(new Date());

  return (
    <AppScreen large title={t('tabs.planner')} scroll={false}
      headerRight={(
        <>
          {!isSameDay(anchor, today) ? (
            <AppLink label={t('calendar.today')} role="button" onPress={() => setAnchor(today)} style={{ paddingHorizontal: 8 }} />
          ) : null}
          {view === 'day' ? <AppIconButton icon={CalendarCog} label={t('dayPlan.actions')} onPress={() => setActionsDay(anchor)} /> : null}
          <SpotlightTarget id="planner.add"><AppIconButton icon={Plus} label={t('planner.add')} variant="tinted" onPress={() => create(anchor, Math.min(1380, Math.ceil((new Date().getHours() * 60 + new Date().getMinutes()) / 15) * 15))} /></SpotlightTarget>
        </>
      )}
      toolbar={(
        <View style={{ paddingHorizontal: spacing.xl, gap: spacing.md, paddingBottom: spacing.sm }}>
          <TourHint step="plan" />
          {view === 'day' && gestureHint.visible && (items.data ?? []).some(item => item.date === dayKey(anchor)) ? (
            <AppBanner icon={Move} message={t('planner.gestureHint')} action={{ label: t('planner.gotIt'), onPress: gestureHint.dismiss }} />
          ) : null}
          <AppSegmentedControl value={view} onChange={setView} options={[
            { value: 'day', label: t('planner.views.day') }, { value: 'week', label: t('planner.views.week') },
            { value: 'month', label: t('planner.views.month') }, { value: 'agenda', label: t('planner.views.agenda') },
          ]} />
          {view === 'day' ? (
            <WeekStrip date={anchor} onChange={setAnchor} weekStartsOn={weekStartsOn} marked={marked} />
          ) : (
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              <AppIconButton icon={ChevronLeft} label={t('calendar.previous')} hitSlop={8} onPress={() => step(-1)} />
              <AppText variant="headline" align="center" numberOfLines={1} style={{ flex: 1 }}>{title}</AppText>
              <AppIconButton icon={ChevronRight} label={t('calendar.next')} hitSlop={8} onPress={() => step(1)} />
            </View>
          )}
        </View>
      )}>
      <View style={{ flex: 1, borderTopWidth: 1, borderColor: colors.border }}>
        {items.isError ? (
          <AppErrorState error={items.error} onRetry={() => void items.refetch()} />
        ) : items.isPending ? (
          <View style={{ padding: 20 }}><SkeletonList rows={4} /></View>
        ) : view === 'day' ? (
          <>
            {dayEvents.allDay.length ? <AllDayEvents events={dayEvents.allDay} onOpen={openEvent} /> : null}
            <DayTimeline day={anchor} items={items.data ?? []} entries={entries.data ?? []} lookups={lookups}
              onCreate={minute => create(anchor, minute)} onOpen={openItem} onMove={move} onToggle={toggleItem} onStartTimer={startFor}
              events={dayEvents.timed} onOpenEvent={openEvent} />
          </>
        ) : view === 'week' ? (
          <WeekView anchor={anchor} weekStartsOn={weekStartsOn} items={items.data ?? []} onOpen={openItem} onCreate={create}
            onSelectDay={day => { setAnchor(day); setView('day'); }} onDayActions={setActionsDay}
            events={calendarEvents} onOpenEvent={openEvent} />
        ) : view === 'month' ? (
          <ScrollView contentContainerStyle={{ paddingVertical: 12, paddingBottom: 80 }}>
            <MonthView anchor={anchor} weekStartsOn={weekStartsOn} items={items.data ?? []} entries={entries.data ?? []} events={calendarEvents}
              onSelectDay={day => { setAnchor(day); setView('day'); }} onDayActions={setActionsDay} />
          </ScrollView>
        ) : (
          <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 80 }}>
            <AgendaView start={anchor} days={AGENDA_DAYS} items={items.data ?? []} events={calendarEvents} onOpenEvent={openEvent} tasks={tasks.data ?? []} lookups={lookups}
              onOpen={openItem} onToggle={toggleItem} onOpenTask={task => router.push({ pathname: '/tasks/[id]', params: { id: task.id } })} />
          </ScrollView>
        )}
      </View>
      {actionsDay ? (
        <DayActionsSheet visible onClose={() => setActionsDay(null)} day={actionsDay} items={items.data ?? []} />
      ) : null}
    </AppScreen>
  );
}

/** All-day calendar events of the shown day, as a scrollable row of chips above the timeline. */
function AllDayEvents({ events, onOpen }: { events: CalendarEvent[]; onOpen: (event: CalendarEvent) => void }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }}
      contentContainerStyle={{ paddingHorizontal: 16, paddingVertical: 8, gap: 8, alignItems: 'center' }}>
      <AppText variant="caption" tone="tertiary">{t('calendarSync.allDay')}</AppText>
      {events.map(event => (
        <Pressable key={event.key} accessibilityRole="button" accessibilityLabel={`${event.title}, ${t('calendarSync.allDay')}`} onPress={() => onOpen(event)}
          style={({ pressed }) => ({
            flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999,
            borderWidth: 1.5, borderStyle: 'dashed', borderColor: event.color, backgroundColor: pressed ? colors.surfacePressed : colors.surface,
          })}>
          <CalendarDays size={12} color={event.color} />
          <AppText variant="footnote" weight="semibold" numberOfLines={1} style={{ maxWidth: 180 }}>{event.title}</AppText>
        </Pressable>
      ))}
    </ScrollView>
  );
}

/** One-time hint that blocks can be dragged and resized; dismissed with "Got it" or after the first drag. */
function useGestureHint() {
  const ownerId = useSession(state => state.ownerId);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    if (!ownerId) return;
    kvGet(userKey(ownerId, 'plannerGestureHint')).then(value => setVisible(value !== 'seen'), () => undefined);
  }, [ownerId]);
  return {
    visible,
    dismiss: () => {
      if (!visible || !ownerId) return;
      setVisible(false);
      void kvSet(userKey(ownerId, 'plannerGestureHint'), 'seen').catch(() => undefined);
    },
  };
}
