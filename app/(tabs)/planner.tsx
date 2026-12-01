import { useQueryClient } from '@tanstack/react-query';
import { addDays, addMonths, isSameDay, startOfDay, startOfMonth, startOfWeek } from 'date-fns';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { CalendarCog, ChevronLeft, ChevronRight, Plus } from 'lucide-react-native';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ScrollView, View } from 'react-native';
import { markKey, WeekStrip } from '@/components/calendar/WeekStrip';
import { AppIconButton, AppScreen, AppSegmentedControl, AppText, showToast } from '@/components/ui';
import { useTasks, useTimeEntries } from '@/features/data/hooks';
import { useLookups, useWeekStart } from '@/features/data/lookups';
import { AgendaView, MonthView, WeekView } from '@/features/planner/CalendarViews';
import { TourHint } from '@/features/help/components';
import { SpotlightTarget } from '@/features/help/spotlight';
import { DayActionsSheet } from '@/features/planner/DayActionsSheet';
import { DayTimeline } from '@/features/planner/DayTimeline';
import { movePlannerItem, setPlannerCompleted, usePlannerItems, usePlannerMutation, type PlannerItem } from '@/features/planner/repository';
import { useStartTimer } from '@/features/timer/components';
import { useTheme } from '@/theme/ThemeProvider';
import { dayKey, fromDayKey } from '@/utils/dates';
import { errorMessage } from '@/utils/errors';
import { formatDate } from '@/utils/format';
import { haptics } from '@/utils/haptics';

type PlannerView = 'day' | 'week' | 'month' | 'agenda';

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
  const [dayActions, setDayActions] = useState(false);

  // One query window covering what the current view shows (plus the previous day for items crossing midnight).
  const window = useMemo(() => {
    if (view === 'day') return { from: addDays(anchor, -1), to: anchor };
    if (view === 'week') { const first = startOfWeek(anchor, { weekStartsOn }); return { from: addDays(first, -1), to: addDays(first, 6) }; }
    if (view === 'month') { const first = startOfWeek(startOfMonth(anchor), { weekStartsOn }); return { from: first, to: addDays(first, 41) }; }
    return { from: anchor, to: addDays(anchor, 13) };
  }, [view, anchor, weekStartsOn]);
  const items = usePlannerItems(dayKey(window.from), dayKey(window.to));
  const entries = useTimeEntries({ from: window.from, until: addDays(window.to, 1) });
  const tasks = useTasks();
  const weekItems = usePlannerItems(dayKey(startOfWeek(anchor, { weekStartsOn })), dayKey(addDays(startOfWeek(anchor, { weekStartsOn }), 6)));

  const toggle = usePlannerMutation((item: PlannerItem) => setPlannerCompleted(item, !item.completed));
  const move = (item: PlannerItem, startMinute: number, durationMinutes: number) => {
    // Optimistic: update the cached rows immediately, then persist.
    client.setQueriesData<PlannerItem[]>({ queryKey: ['planner'] }, rows => rows?.map(row => row.id === item.id ? { ...row, startMinute, durationMinutes } : row));
    movePlannerItem(item, startMinute, durationMinutes)
      .catch(error => showToast(errorMessage(error, t), { tone: 'error' }))
      .finally(() => { void client.invalidateQueries({ queryKey: ['planner'] }); });
  };

  const openItem = (item: PlannerItem) => router.push({ pathname: '/planner/edit', params: { id: item.id } });
  const create = (day: Date, minute: number) => router.push({ pathname: '/planner/edit', params: { date: dayKey(day), minute: String(minute) } });
  const toggleItem = (item: PlannerItem) => { if (!item.completed) haptics.success(); toggle.mutate(item); };
  const startFor = (item: PlannerItem) => { void start({ description: item.title, projectId: item.projectId, categoryId: item.categoryId }); };
  const step = (amount: number) => setAnchor(current => view === 'day' ? addDays(current, amount)
    : view === 'week' ? addDays(current, amount * 7)
      : view === 'month' ? startOfMonth(addMonths(current, amount))
        : addDays(current, amount * 14));

  const title = view === 'month' ? formatDate(anchor, 'monthYear') : view === 'day' ? formatDate(anchor, 'long')
    : `${formatDate(window.from, 'dayMonth')} – ${formatDate(window.to, 'dayMonth')}`;
  const marked = new Set((weekItems.data ?? []).map(item => markKey(fromDayKey(item.date))));
  const today = startOfDay(new Date());

  return (
    <AppScreen large title={t('tabs.planner')} scroll={false}
      headerRight={(
        <>
          {!isSameDay(anchor, today) ? (
            <AppText variant="subhead" tone="accent" weight="semibold" accessibilityRole="button" onPress={() => setAnchor(today)} style={{ paddingHorizontal: 8 }}>
              {t('calendar.today')}
            </AppText>
          ) : null}
          {view === 'day' ? <AppIconButton icon={CalendarCog} label={t('dayPlan.actions')} onPress={() => setDayActions(true)} /> : null}
          <SpotlightTarget id="planner.add"><AppIconButton icon={Plus} label={t('planner.add')} variant="tinted" onPress={() => create(anchor, Math.min(1380, Math.ceil((new Date().getHours() * 60 + new Date().getMinutes()) / 15) * 15))} /></SpotlightTarget>
        </>
      )}
      toolbar={(
        <View style={{ paddingHorizontal: spacing.xl, gap: spacing.md, paddingBottom: spacing.sm }}>
          <TourHint step="plan" />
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
        {view === 'day' ? (
          <DayTimeline day={anchor} items={items.data ?? []} entries={entries.data ?? []} lookups={lookups}
            onCreate={minute => create(anchor, minute)} onOpen={openItem} onMove={move} onToggle={toggleItem} onStartTimer={startFor} />
        ) : view === 'week' ? (
          <WeekView anchor={anchor} weekStartsOn={weekStartsOn} items={items.data ?? []} onOpen={openItem} onCreate={create}
            onSelectDay={day => { setAnchor(day); setView('day'); }} />
        ) : view === 'month' ? (
          <ScrollView contentContainerStyle={{ paddingVertical: 12, paddingBottom: 80 }}>
            <MonthView anchor={anchor} weekStartsOn={weekStartsOn} items={items.data ?? []} entries={entries.data ?? []}
              onSelectDay={day => { setAnchor(day); setView('agenda'); }} />
          </ScrollView>
        ) : (
          <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 80 }}>
            <AgendaView start={anchor} days={14} items={items.data ?? []} tasks={tasks.data ?? []} lookups={lookups}
              onOpen={openItem} onToggle={toggleItem} onOpenTask={task => router.push({ pathname: '/tasks/[id]', params: { id: task.id } })} />
          </ScrollView>
        )}
      </View>
      {view === 'day' ? (
        <DayActionsSheet visible={dayActions} onClose={() => setDayActions(false)} day={anchor} items={items.data ?? []} />
      ) : null}
    </AppScreen>
  );
}
