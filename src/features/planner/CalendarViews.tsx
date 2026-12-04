import { addDays, isSameDay, isSameMonth, startOfMonth, startOfWeek } from 'date-fns';
import { AlertTriangle, CalendarCheck, CalendarDays } from 'lucide-react-native';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, ScrollView, View, type GestureResponderEvent } from 'react-native';
import { AppCheckbox, AppEmptyState, AppListGroup, AppText, ColorDot } from '@/components/ui';
import { totalIn } from '@/features/analytics/metrics';
import { eventsOnDay, type CalendarEvent } from '@/features/calendar/events';
import type { Lookups } from '@/features/data/lookups';
import type { Task, TimeEntry } from '@/services/api/contracts';
import { useTheme } from '@/theme/ThemeProvider';
import { dayKey, type WeekStart } from '@/utils/dates';
import { formatDate, formatDuration, formatHourLabel, formatMinuteOfDay, formatTime } from '@/utils/format';
import { haptics } from '@/utils/haptics';
import { clipToDay, placeBlocks, snapMinutes } from './layout';
import type { PlannerItem } from './repository';

function itemRange(item: PlannerItem) {
  const [y, m, d] = item.date.split('-').map(Number);
  const start = new Date(y, m - 1, d).getTime() + item.startMinute * 60_000;
  return { start, end: start + item.durationMinutes * 60_000 };
}

/** Planner items that intersect another item on the same day. Used to flag conflicts. */
export function conflictingIds(items: PlannerItem[]) {
  const ids = new Set<string>();
  const ranges = items.map(item => ({ item, ...itemRange(item) })).sort((a, b) => a.start - b.start);
  for (let i = 0; i < ranges.length; i++) {
    for (let j = i + 1; j < ranges.length && ranges[j].start < ranges[i].end; j++) {
      ids.add(ranges[i].item.id);
      ids.add(ranges[j].item.id);
    }
  }
  return ids;
}

const WEEK_HOUR = 40;

type WeekBlock = { id: string; start: number; end: number; item?: PlannerItem; event?: CalendarEvent };

export function WeekView({ anchor, weekStartsOn, items, onOpen, onCreate, onSelectDay, onDayActions, events = [], onOpenEvent }: {
  anchor: Date; weekStartsOn: WeekStart; items: PlannerItem[]; onDayActions?: (day: Date) => void;
  onOpen: (item: PlannerItem) => void; onCreate: (day: Date, minute: number) => void; onSelectDay: (day: Date) => void;
  /** Device calendar events of the week (Premium calendar integration). */
  events?: CalendarEvent[]; onOpenEvent?: (event: CalendarEvent) => void;
}) {
  const theme = useTheme();
  const { t } = useTranslation();
  const [width, setWidth] = useState(0);
  const days = Array.from({ length: 7 }, (_, index) => addDays(startOfWeek(anchor, { weekStartsOn }), index));
  const gutter = 40;
  // Seven readable columns need ~52pt each; narrower screens scroll horizontally.
  const column = Math.max(52, (width - gutter) / 7);
  const contentWidth = gutter + column * 7;
  const today = new Date();
  const perDay = days.map(day => eventsOnDay(events, day.getTime(), addDays(day, 1).getTime()));
  const hasAllDay = perDay.some(day => day.allDay.length > 0);

  return (
    <View style={{ flex: 1 }} onLayout={event => setWidth(event.nativeEvent.layout.width)}>
      <ScrollView horizontal scrollEnabled={contentWidth > width + 1} showsHorizontalScrollIndicator={false}>
        <View style={{ width: Math.max(contentWidth, width) }}>
          <View style={{ flexDirection: 'row', paddingLeft: gutter, borderBottomWidth: 1, borderColor: theme.colors.border }}>
            {days.map(day => (
              <Pressable key={day.getTime()} accessibilityRole="button" accessibilityLabel={formatDate(day, 'long')} onPress={() => onSelectDay(day)}
                onLongPress={onDayActions ? () => { haptics.impact(); onDayActions(day); } : undefined} accessibilityHint={onDayActions ? t('planner.dayActionsHint') : undefined}
                style={{ width: column, alignItems: 'center', paddingVertical: 6 }}>
                <AppText variant="caption" tone="secondary">{formatDate(day, 'weekdayShort')}</AppText>
                <AppText variant="headline" tabular color={isSameDay(day, today) ? theme.colors.primary : theme.colors.text}>{day.getDate()}</AppText>
              </Pressable>
            ))}
          </View>
          {hasAllDay ? (
            <View style={{ flexDirection: 'row', paddingLeft: gutter, paddingVertical: 3, borderBottomWidth: 1, borderColor: theme.colors.border }}>
              {perDay.map(({ allDay }, index) => (
                <View key={index} style={{ width: column, paddingHorizontal: 1, gap: 2 }}>
                  {allDay.slice(0, 2).map(event => (
                    <Pressable key={event.key} accessibilityRole="button" accessibilityLabel={`${event.title}, ${t('calendarSync.allDay')}`} onPress={() => onOpenEvent?.(event)}
                      style={{ borderRadius: 4, borderWidth: 1, borderStyle: 'dashed', borderColor: event.color, paddingHorizontal: 3, backgroundColor: theme.colors.surface }}>
                      <AppText variant="caption" numberOfLines={1} style={{ fontSize: 10, lineHeight: 13 }}>{event.title}</AppText>
                    </Pressable>
                  ))}
                  {allDay.length > 2 ? (
                    <Pressable accessibilityRole="button" onPress={() => onSelectDay(days[index])}>
                      <AppText variant="caption" tone="tertiary" style={{ fontSize: 10, lineHeight: 12 }}>+{allDay.length - 2}</AppText>
                    </Pressable>
                  ) : null}
                </View>
              ))}
            </View>
          ) : null}
          <ScrollView contentContainerStyle={{ paddingBottom: 80 }} contentOffset={{ x: 0, y: WEEK_HOUR * 7 }}>
            <View style={{ height: WEEK_HOUR * 24, flexDirection: 'row' }}>
              <View style={{ width: gutter }}>
                {Array.from({ length: 24 }, (_, hour) => (
                  <AppText key={hour} variant="caption" tone="tertiary" style={{ position: 'absolute', top: hour * WEEK_HOUR - 6, right: 6 }}>
                    {hour ? formatHourLabel(hour) : ''}
                  </AppText>
                ))}
              </View>
              {days.map((day, dayIndex) => {
                const start = day.getTime();
                const end = addDays(day, 1).getTime();
                const list: WeekBlock[] = [];
                for (const item of items) {
                  const range = itemRange(item);
                  const clip = clipToDay(range.start, range.end, start, end);
                  if (clip) list.push({ id: item.id, item, start: clip.startMinute, end: clip.endMinute });
                }
                for (const event of perDay[dayIndex].timed) {
                  const clip = clipToDay(event.start, event.end, start, end);
                  if (clip) list.push({ id: `event:${event.key}`, event, start: clip.startMinute, end: clip.endMinute });
                }
                const blocks = placeBlocks(list);
                const create = (event: GestureResponderEvent) => onCreate(day, Math.min(1425, Math.max(0, snapMinutes(event.nativeEvent.locationY / WEEK_HOUR * 60 - 15))));
                return (
                  <View key={start} style={{ width: column, borderLeftWidth: 1, borderColor: theme.colors.border }}>
                    {Array.from({ length: 24 }, (_, hour) => (
                      <View key={hour} pointerEvents="none" style={{ position: 'absolute', top: hour * WEEK_HOUR, left: 0, right: 0, height: 1, backgroundColor: theme.colors.border }} />
                    ))}
                    <Pressable accessibilityRole="button" accessibilityLabel={t('planner.createOn', { day: formatDate(day, 'long') })} onPress={create} style={{ ...absoluteFill }} />
                    {blocks.map(block => {
                      const frame = {
                        position: 'absolute' as const, top: block.start / 60 * WEEK_HOUR, height: Math.max(16, (block.end - block.start) / 60 * WEEK_HOUR - 1),
                        left: 1 + (column - 2) / block.columns * block.column, width: (column - 2) / block.columns - 1,
                      };
                      if (block.event) {
                        const event = block.event;
                        return (
                          <Pressable key={block.id} accessibilityRole="button" onPress={() => onOpenEvent?.(event)}
                            accessibilityLabel={t('calendarSync.eventA11y', { title: event.title, range: `${formatTime(event.start)} – ${formatTime(event.end)}` })}
                            style={{ ...frame, borderRadius: 4, paddingHorizontal: 3, paddingTop: 1, borderWidth: 1, borderStyle: 'dashed', borderColor: event.color, backgroundColor: theme.colors.surface }}>
                            <AppText variant="caption" numberOfLines={2} style={{ fontSize: 10, lineHeight: 12 }}>{event.title}</AppText>
                          </Pressable>
                        );
                      }
                      if (!block.item) return null;
                      const item = block.item;
                      const color = theme.entityColor(item.color);
                      return (
                        <Pressable key={block.id} accessibilityRole="button"
                          accessibilityLabel={`${item.title}, ${formatMinuteOfDay(item.startMinute)}`}
                          onPress={() => onOpen(item)}
                          style={{
                            ...frame, borderRadius: 4, paddingHorizontal: 3, paddingTop: 1, backgroundColor: color + (theme.scheme === 'dark' ? '40' : '2E'),
                            borderLeftWidth: 2, borderLeftColor: color, opacity: item.completed ? 0.55 : 1,
                          }}>
                          <AppText variant="caption" numberOfLines={2} style={{ fontSize: 10, lineHeight: 12 }}>{item.title}</AppText>
                        </Pressable>
                      );
                    })}
                  </View>
                );
              })}
            </View>
          </ScrollView>
        </View>
      </ScrollView>
    </View>
  );
}

/** A calendar event in the month grid: a ring in the calendar's color, so it reads apart from the filled plan dots. */
function EventRing({ color }: { color: string }) {
  return <View style={{ width: 6, height: 6, borderRadius: 3, borderWidth: 1.5, borderColor: color }} />;
}

const absoluteFill = { position: 'absolute' as const, top: 0, left: 0, right: 0, bottom: 0 };

export function MonthView({ anchor, weekStartsOn, items, entries, onSelectDay, onDayActions, events = [] }: {
  anchor: Date; weekStartsOn: WeekStart; items: PlannerItem[]; entries: TimeEntry[]; onSelectDay: (day: Date) => void;
  onDayActions?: (day: Date) => void;
  /** Device calendar events of the visible grid (Premium calendar integration), shown as rings next to the plan dots. */
  events?: CalendarEvent[];
}) {
  const theme = useTheme();
  const { t } = useTranslation();
  const first = startOfWeek(startOfMonth(anchor), { weekStartsOn });
  const days = Array.from({ length: 42 }, (_, index) => addDays(first, index));
  const byDay = useMemo(() => {
    const map = new Map<string, PlannerItem[]>();
    for (const item of items) map.set(item.date, [...(map.get(item.date) ?? []), item]);
    return map;
  }, [items]);
  const tracked = useMemo(() => new Map(days.map(day => [dayKey(day), totalIn(entries, day, addDays(day, 1))])), [entries, days]);
  const eventsByDay = useMemo(() => new Map(days.map(day => {
    const onDay = eventsOnDay(events, day.getTime(), addDays(day, 1).getTime());
    return [dayKey(day), [...onDay.allDay, ...onDay.timed]] as const;
  })), [events, days]);
  const max = Math.max(3600, ...tracked.values());
  const today = new Date();
  return (
    <View style={{ paddingHorizontal: 12, gap: 4 }}>
      <View style={{ flexDirection: 'row' }}>
        {days.slice(0, 7).map(day => (
          <AppText key={day.getTime()} variant="caption" tone="tertiary" align="center" style={{ flex: 1 }}>{formatDate(day, 'weekdayShort').slice(0, 2)}</AppText>
        ))}
      </View>
      {Array.from({ length: 6 }, (_, week) => (
        <View key={week} style={{ flexDirection: 'row', gap: 4 }}>
          {days.slice(week * 7, week * 7 + 7).map(day => {
            const key = dayKey(day);
            const plans = byDay.get(key) ?? [];
            const seconds = tracked.get(key) ?? 0;
            const dayEvents = eventsByDay.get(key) ?? [];
            const inMonth = isSameMonth(day, anchor);
            const isToday = isSameDay(day, today);
            return (
              <Pressable key={key} accessibilityRole="button"
                accessibilityLabel={[formatDate(day, 'long'), t('planner.monthCell', { count: plans.length, tracked: formatDuration(seconds) }),
                  dayEvents.length ? t('planner.monthEvents', { count: dayEvents.length }) : null].filter(Boolean).join(', ')}
                onPress={() => onSelectDay(day)}
                onLongPress={onDayActions ? () => { haptics.impact(); onDayActions(day); } : undefined} accessibilityHint={onDayActions ? t('planner.dayActionsHint') : undefined}
                style={({ pressed }) => ({
                  flex: 1, minHeight: 62, borderRadius: 8, padding: 5, gap: 3,
                  backgroundColor: pressed ? theme.colors.surfacePressed : inMonth ? theme.colors.surface : 'transparent',
                  borderWidth: isToday ? 1.5 : 0, borderColor: theme.colors.primary,
                })}>
                <AppText variant="footnote" weight={isToday ? 'bold' : 'medium'} tone={inMonth ? 'primary' : 'tertiary'} tabular>{day.getDate()}</AppText>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 2 }}>
                  {plans.slice(0, 4).map(plan => <ColorDot key={plan.id} color={theme.entityColor(plan.color)} size={6} />)}
                </View>
                {dayEvents.length ? (
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 2 }}>
                    {dayEvents.slice(0, 4).map(event => <EventRing key={event.key} color={event.color} />)}
                  </View>
                ) : null}
                <View style={{ flex: 1 }} />
                {seconds > 0 ? (
                  <View style={{ height: 3, borderRadius: 2, backgroundColor: theme.colors.surfaceSecondary, overflow: 'hidden' }}>
                    <View style={{ width: `${Math.min(1, seconds / max) * 100}%`, height: '100%', backgroundColor: theme.chart[0] }} />
                  </View>
                ) : null}
              </Pressable>
            );
          })}
        </View>
      ))}
      <View style={{ flexDirection: 'row', gap: 16, paddingTop: 8, paddingHorizontal: 4 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}><ColorDot color={theme.colors.textSecondary} size={6} /><AppText variant="caption" tone="secondary">{t('planner.legendPlanned')}</AppText></View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}><View style={{ width: 14, height: 3, borderRadius: 2, backgroundColor: theme.chart[0] }} /><AppText variant="caption" tone="secondary">{t('planner.legendTracked')}</AppText></View>
        {events.length ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}><EventRing color={theme.colors.textSecondary} /><AppText variant="caption" tone="secondary">{t('planner.legendEvents')}</AppText></View>
        ) : null}
      </View>
    </View>
  );
}

export function AgendaView({ start, days, items, tasks, lookups, onOpen, onToggle, onOpenTask, events = [], onOpenEvent }: {
  start: Date; days: number; items: PlannerItem[]; tasks: Task[]; lookups: Lookups;
  onOpen: (item: PlannerItem) => void; onToggle: (item: PlannerItem) => void; onOpenTask: (task: Task) => void;
  /** Device calendar events in the range (Premium calendar integration). */
  events?: CalendarEvent[]; onOpenEvent?: (event: CalendarEvent) => void;
}) {
  const theme = useTheme();
  const { t } = useTranslation();
  const conflicts = useMemo(() => conflictingIds(items), [items]);
  const range = Array.from({ length: days }, (_, index) => addDays(start, index));
  const sections = range.map(day => {
    const key = dayKey(day);
    const plans = items.filter(item => item.date === key);
    const dayStart = day.getTime();
    const onDay = eventsOnDay(events, dayStart, addDays(day, 1).getTime());
    // Plans and timed events in one list by start time (an event that began the day before sorts first).
    const rows = [
      ...plans.map(plan => ({ key: plan.id, at: plan.startMinute, plan, event: undefined as CalendarEvent | undefined })),
      ...onDay.timed.map(event => ({ key: `event:${event.key}`, at: Math.max(0, (event.start - dayStart) / 60_000), plan: undefined as PlannerItem | undefined, event })),
    ].sort((a, b) => a.at - b.at || a.key.localeCompare(b.key));
    return {
      day, rows, allDay: onDay.allDay,
      due: tasks.filter(task => task.data.dueDate === key && task.data.status !== 'Completed' && task.data.status !== 'Cancelled'),
    };
  }).filter(section => section.rows.length || section.due.length || section.allDay.length);

  if (!sections.length) return <AppEmptyState icon={CalendarDays} title={t('planner.agendaEmptyTitle')} message={t('planner.agendaEmptyBody')} />;
  return (
    <View style={{ gap: 18 }}>
      {sections.map(section => (
        <View key={section.day.getTime()} style={{ gap: 6 }}>
          <AppText variant="footnote" weight="semibold" tone={isSameDay(section.day, new Date()) ? 'accent' : 'secondary'}>{formatDate(section.day, 'long')}</AppText>
          <AppListGroup>
            {section.due.map(task => (
              <Pressable key={task.id} accessibilityRole="button" onPress={() => onOpenTask(task)}
                style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 11 }}>
                <CalendarCheck size={18} color={theme.colors.textSecondary} />
                <View style={{ flex: 1 }}>
                  <AppText numberOfLines={1}>{task.data.title}</AppText>
                  <AppText variant="footnote" tone="secondary" numberOfLines={1}>
                    {t('planner.allDayTask')}{lookups.projects.get(task.data.projectId) ? ` · ${lookups.projects.get(task.data.projectId)?.data.name}` : ''}
                  </AppText>
                </View>
              </Pressable>
            ))}
            {section.allDay.map(event => <AgendaEvent key={event.key} event={event} onOpen={onOpenEvent} />)}
            {section.rows.map(({ key, plan, event }) => event ? <AgendaEvent key={key} event={event} onOpen={onOpenEvent} /> : plan ? (
              <View key={plan.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 10 }}>
                <AppCheckbox checked={plan.completed} label={plan.title} color={theme.entityColor(plan.color)} onPress={() => onToggle(plan)} />
                <Pressable style={{ flex: 1 }} accessibilityRole="button" onPress={() => onOpen(plan)}>
                  <AppText numberOfLines={1} strike={plan.completed}>{plan.title}</AppText>
                  <AppText variant="footnote" tone="secondary" tabular>
                    {formatMinuteOfDay(plan.startMinute)} – {formatMinuteOfDay((plan.startMinute + plan.durationMinutes) % 1440)}
                    {plan.startMinute + plan.durationMinutes > 1440 ? ` · ${t('planner.endsNextDay')}` : ''}
                    {plan.seriesId ? ` · ${t('recurrence.recurring')}` : ''}
                  </AppText>
                </Pressable>
                {conflicts.has(plan.id) ? (
                  <View accessible accessibilityLabel={t('planner.conflict')} style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                    <AlertTriangle size={14} color={theme.colors.warning} />
                    <AppText variant="caption" tone="warning">{t('planner.conflict')}</AppText>
                  </View>
                ) : null}
              </View>
            ) : null)}
          </AppListGroup>
        </View>
      ))}
    </View>
  );
}

/** A device calendar event in the agenda: calendar icon in its color, time (or all day) and place; tap for actions. */
function AgendaEvent({ event, onOpen }: { event: CalendarEvent; onOpen?: (event: CalendarEvent) => void }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const when = event.allDay ? t('calendarSync.allDay') : `${formatTime(event.start)} – ${formatTime(event.end)}`;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={t('calendarSync.eventA11y', { title: event.title, range: when })} onPress={() => onOpen?.(event)}
      style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 10, backgroundColor: pressed ? theme.colors.surfacePressed : 'transparent' })}>
      <View style={{ width: 24, height: 24, borderRadius: 6, borderWidth: 1.5, borderStyle: 'dashed', borderColor: event.color, alignItems: 'center', justifyContent: 'center' }}>
        <CalendarDays size={13} color={event.color} />
      </View>
      <View style={{ flex: 1 }}>
        <AppText numberOfLines={1}>{event.title}</AppText>
        <AppText variant="footnote" tone="secondary" tabular numberOfLines={1}>{event.location ? `${when} · ${event.location}` : when}</AppText>
      </View>
    </Pressable>
  );
}
