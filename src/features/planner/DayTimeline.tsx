import { AlertTriangle, CalendarDays, Check, Clock, Play, Repeat } from 'lucide-react-native';
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Animated, PanResponder, Pressable, ScrollView, View, type GestureResponderEvent, type ScrollViewInstance } from 'react-native';
import { AppText } from '@/components/ui';
import type { CalendarEvent } from '@/features/calendar/events';
import type { Lookups } from '@/features/data/lookups';
import type { TimeEntry } from '@/services/api/contracts';
import { useTheme } from '@/theme/ThemeProvider';
import { readableOn } from '@/theme/tokens';
import { formatHourLabel, formatMinuteOfDay } from '@/utils/format';
import { haptics } from '@/utils/haptics';
import { clamp, clipToDay, placeBlocks, snapMinutes } from './layout';
import type { PlannerItem } from './repository';

const HOUR = 64;
const GUTTER = 52;
const minuteToY = (minute: number) => (minute / 60) * HOUR;

export type TimelineBlock = { item: PlannerItem; start: number; end: number; continuesBefore: boolean; continuesAfter: boolean; editable: boolean };

type Props = {
  day: Date;
  items: PlannerItem[];
  entries: TimeEntry[];
  lookups: Lookups;
  onCreate: (startMinute: number) => void;
  onOpen: (item: PlannerItem) => void;
  onMove: (item: PlannerItem, startMinute: number, durationMinutes: number) => void;
  onToggle: (item: PlannerItem) => void;
  onStartTimer: (item: PlannerItem) => void;
  /** Timed device calendar events (Premium calendar integration), laid out next to planned blocks. */
  events?: CalendarEvent[];
  onOpenEvent?: (event: CalendarEvent) => void;
};

type EventBlock = { id: string; event: CalendarEvent; start: number; end: number; continuesBefore: boolean; continuesAfter: boolean };

/**
 * Vertical day timeline. Planned blocks are laid out in side-by-side columns when they overlap;
 * tracked time entries are drawn behind them across the full width, tinted with their category's color and labelled with
 * the category (or the activity when it has none), so the day's actual time reads at a glance.
 * Long-press a block to drag it, drag the bottom handle to resize; both snap to 15 minutes.
 */
export function DayTimeline({ day, items, entries, lookups, onCreate, onOpen, onMove, onToggle, onStartTimer, events, onOpenEvent }: Props) {
  const { colors } = useTheme();
  const { t } = useTranslation();
  const [width, setWidth] = useState(0);
  const [scrollEnabled, setScrollEnabled] = useState(true);
  const scroll = useRef<ScrollViewInstance>(null);
  const dayStart = day.getTime();
  const dayEnd = new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1).getTime();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const id = setInterval(() => setNow(Date.now()), 60_000); return () => clearInterval(id); }, []);
  const isToday = now >= dayStart && now < dayEnd;

  useEffect(() => {
    const target = isToday ? (now - dayStart) / 60_000 - 90 : 7 * 60;
    const id = setTimeout(() => scroll.current?.scrollTo({ y: Math.max(0, minuteToY(target)), animated: false }), 50);
    return () => clearTimeout(id);
    // Scroll once per day change, not every minute.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dayStart]);

  const blocks = useMemo(() => {
    const list: ((TimelineBlock & { id: string }) | EventBlock)[] = [];
    for (const item of items) {
      const [y, m, d] = item.date.split('-').map(Number);
      const start = new Date(y, m - 1, d).getTime() + item.startMinute * 60_000;
      const clip = clipToDay(start, start + item.durationMinutes * 60_000, dayStart, dayEnd);
      if (!clip) continue;
      list.push({
        id: item.id, item, start: clip.startMinute, end: clip.endMinute, continuesBefore: clip.continuesBefore,
        continuesAfter: clip.continuesAfter, editable: !clip.continuesBefore,
      });
    }
    // Calendar events share the columns with planned blocks, so a meeting next to a plan reads as a conflict.
    for (const event of events ?? []) {
      if (event.allDay) continue;
      const clip = clipToDay(event.start, event.end, dayStart, dayEnd);
      if (!clip) continue;
      list.push({ id: `event:${event.key}`, event, start: clip.startMinute, end: clip.endMinute, continuesBefore: clip.continuesBefore, continuesAfter: clip.continuesAfter });
    }
    return placeBlocks(list);
  }, [items, events, dayStart, dayEnd]);

  const actual = useMemo(() => entries.map(entry => {
    const clip = clipToDay(Date.parse(entry.startedAt), Date.parse(entry.endedAt), dayStart, dayEnd);
    return clip ? { entry, ...clip } : null;
  }).filter(Boolean) as ({ entry: TimeEntry } & NonNullable<ReturnType<typeof clipToDay>>)[], [entries, dayStart, dayEnd]);

  const gridWidth = Math.max(0, width - GUTTER - 6);
  const createAt = (event: GestureResponderEvent) => {
    const minute = clamp(snapMinutes(event.nativeEvent.locationY / HOUR * 60 - 15, 15), 0, 1440 - 15);
    haptics.selection();
    onCreate(minute);
  };

  return (
    <ScrollView ref={scroll} scrollEnabled={scrollEnabled} contentContainerStyle={{ paddingBottom: 80 }}
      onLayout={event => setWidth(event.nativeEvent.layout.width)}>
      <View style={{ height: HOUR * 24 + 16, marginTop: 8 }}>
        {Array.from({ length: 25 }, (_, hour) => (
          <View key={hour} style={{ position: 'absolute', top: hour * HOUR, left: 0, right: 0, flexDirection: 'row', alignItems: 'center' }} pointerEvents="none">
            <AppText variant="caption" tone="tertiary" style={{ width: GUTTER - 8, textAlign: 'right', marginTop: -2 }} tabular>
              {hour < 24 ? formatHourLabel(hour) : ''}
            </AppText>
            <View style={{ flex: 1, height: 1, marginLeft: 8, backgroundColor: colors.border }} />
          </View>
        ))}
        {/* Empty-slot target. Sits under the blocks, so taps on blocks never create items. */}
        <Pressable accessibilityRole="button" accessibilityLabel={t('planner.tapToCreate')} onPress={createAt}
          style={{ position: 'absolute', top: 0, left: GUTTER + 6, right: 0, height: HOUR * 24 }} />

        {gridWidth > 0 ? actual.map(({ entry, startMinute, endMinute }) => (
          <TrackedBand key={entry.id} entry={entry} lookups={lookups} startMinute={startMinute} endMinute={endMinute} left={GUTTER + 6} width={gridWidth - 3} />
        )) : null}

        {gridWidth > 0 ? blocks.map(block => 'event' in block ? (
          <EventView key={block.id} block={block} left={GUTTER + 6 + (gridWidth / block.columns) * block.column}
            width={gridWidth / block.columns - 3} onOpen={onOpenEvent} />
        ) : (
          <Block key={block.id} block={block} left={GUTTER + 6 + (gridWidth / block.columns) * block.column}
            width={gridWidth / block.columns - 3} onOpen={onOpen} onMove={onMove} onToggle={onToggle} onStartTimer={onStartTimer}
            setScrollEnabled={setScrollEnabled} />
        )) : null}

        {isToday ? (
          <View pointerEvents="none" style={{ position: 'absolute', top: minuteToY((now - dayStart) / 60_000) - 5, left: GUTTER - 6, right: 0, flexDirection: 'row', alignItems: 'center' }}
            accessible accessibilityLabel={t('planner.now')}>
            <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: colors.timelineNow }} />
            <View style={{ flex: 1, height: 2, backgroundColor: colors.timelineNow }} />
          </View>
        ) : null}
      </View>
    </ScrollView>
  );
}

/**
 * A tracked time entry: a full-width band in its category's color (the project's or a neutral color without one),
 * with the category and the time range when it is tall enough. Taps pass through to the empty-slot target.
 */
function TrackedBand({ entry, lookups, startMinute, endMinute, left, width }: {
  entry: TimeEntry; lookups: Lookups; startMinute: number; endMinute: number; left: number; width: number;
}) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const category = entry.activity.categoryId ? lookups.categories.get(entry.activity.categoryId) : undefined;
  const color = category ? lookups.colorOf({ ...entry.activity, projectId: null }) : lookups.colorOf(entry.activity);
  const name = lookups.nameOf(entry.activity, t('entries.untitled'));
  const title = category?.data.name ?? name;
  const detail = category && name !== title ? name : null;
  const height = Math.max(4, minuteToY(endMinute - startMinute) - 1);
  const range = `${formatMinuteOfDay(Math.floor(startMinute))} – ${formatMinuteOfDay(Math.floor(endMinute) % 1440)}`;
  return (
    <View pointerEvents="none" accessible accessibilityLabel={t('planner.trackedBlock', { name: detail ? `${title}, ${detail}` : title, from: range.split(' – ')[0], to: range.split(' – ')[1] })}
      style={{
        position: 'absolute', left, width, top: minuteToY(startMinute), height, borderRadius: 6, overflow: 'hidden',
        backgroundColor: color + '4D', borderLeftWidth: 4, borderLeftColor: color, paddingHorizontal: 8, paddingVertical: height >= 34 ? 4 : 0,
        justifyContent: height >= 34 ? 'flex-start' : 'center',
      }}>
      {height >= 18 ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          {/* The clock tells tracked time apart from planned blocks, which share the timeline. */}
          <Clock size={11} color={colors.text} strokeWidth={2.5} />
          <AppText variant="caption" weight="semibold" numberOfLines={1} style={{ flexShrink: 1, color: colors.text }}>{title}</AppText>
          {detail && height < 34 ? <AppText variant="caption" tone="secondary" numberOfLines={1} style={{ flexShrink: 1 }}>{detail}</AppText> : null}
        </View>
      ) : null}
      {height >= 34 ? (
        <AppText variant="caption" tone="secondary" numberOfLines={1} tabular>{detail ? `${detail} · ${range}` : range}</AppText>
      ) : null}
    </View>
  );
}

/** A device calendar event: read-only, outlined in its calendar's color with a calendar icon, tap for actions. */
function EventView({ block, left, width, onOpen }: { block: EventBlock & { columns: number }; left: number; width: number; onOpen?: (event: CalendarEvent) => void }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const { event } = block;
  const height = Math.max(22, minuteToY(block.end - block.start));
  const compact = height < 44;
  const range = `${formatMinuteOfDay(Math.floor(block.start))} – ${formatMinuteOfDay(Math.floor(block.end) % 1440)}`;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={t('calendarSync.eventA11y', { title: event.title, range })} onPress={() => onOpen?.(event)}
      style={({ pressed }) => ({
        position: 'absolute', top: minuteToY(block.start), left, width, height, zIndex: 1, overflow: 'hidden',
        borderRadius: 8, borderWidth: 1.5, borderStyle: 'dashed', borderColor: event.color,
        backgroundColor: pressed ? theme.colors.surfacePressed : theme.colors.surface,
        paddingHorizontal: 8, paddingVertical: compact ? 2 : 6,
        borderTopLeftRadius: block.continuesBefore ? 0 : 8, borderTopRightRadius: block.continuesBefore ? 0 : 8,
        borderBottomLeftRadius: block.continuesAfter ? 0 : 8, borderBottomRightRadius: block.continuesAfter ? 0 : 8,
      })}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
        <CalendarDays size={11} color={event.color} strokeWidth={2.5} />
        <AppText variant={compact ? 'caption' : 'footnote'} weight="semibold" numberOfLines={height >= 84 ? 2 : 1} style={{ flexShrink: 1 }}>{event.title}</AppText>
      </View>
      {!compact ? (
        <AppText variant="caption" tone="secondary" tabular numberOfLines={1}>{event.location ? `${range} · ${event.location}` : range}</AppText>
      ) : null}
    </Pressable>
  );
}

const Block = memo(function Block({ block, left, width, onOpen, onMove, onToggle, onStartTimer, setScrollEnabled }: {
  block: TimelineBlock & { columns: number }; left: number; width: number; setScrollEnabled: (value: boolean) => void;
} & Pick<Props, 'onOpen' | 'onMove' | 'onToggle' | 'onStartTimer'>) {
  const theme = useTheme();
  const { t } = useTranslation();
  const { item } = block;
  const color = theme.entityColor(item.color);
  const top = minuteToY(block.start);
  const height = Math.max(22, minuteToY(block.end - block.start));
  const [offset] = useState(() => new Animated.Value(0));
  const [grow] = useState(() => new Animated.Value(0));
  const armed = useRef(false);
  const dragging = useRef(false);
  const [preview, setPreview] = useState<{ start: number; duration: number } | null>(null);

  // Keep the latest values for responders created once.
  const latest = useRef({ block, onMove, setScrollEnabled });
  useLayoutEffect(() => { latest.current = { block, onMove, setScrollEnabled }; });

  const finish = (startMinute: number, duration: number) => {
    armed.current = false;
    dragging.current = false;
    latest.current.setScrollEnabled(true);
    setPreview(null);
    const { block: current, onMove: move } = latest.current;
    if (startMinute !== current.item.startMinute || duration !== current.item.durationMinutes) {
      haptics.selection();
      move(current.item, startMinute, duration);
    }
    offset.setValue(0);
    grow.setValue(0);
  };

  // eslint-disable-next-line react-hooks/refs -- PanResponder calls these handlers from touch events only, never during render.
  const [drag] = useState(() => PanResponder.create({
    onStartShouldSetPanResponder: () => false,
    onMoveShouldSetPanResponderCapture: () => armed.current,
    onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: () => { dragging.current = true; },
    onPanResponderMove: (_, gesture) => {
      const { item: current } = latest.current.block;
      const delta = snapMinutes(gesture.dy / HOUR * 60, 15);
      const start = clamp(current.startMinute + delta, 0, 1440 - 15);
      offset.setValue(minuteToY(start - current.startMinute));
      setPreview(previous => (previous?.start === start ? previous : { start, duration: current.durationMinutes }));
    },
    onPanResponderRelease: (_, gesture) => {
      const { item: current } = latest.current.block;
      finish(clamp(current.startMinute + snapMinutes(gesture.dy / HOUR * 60, 15), 0, 1440 - 15), current.durationMinutes);
    },
    onPanResponderTerminate: () => finish(latest.current.block.item.startMinute, latest.current.block.item.durationMinutes),
  }));

  // eslint-disable-next-line react-hooks/refs -- PanResponder calls these handlers from touch events only, never during render.
  const [resize] = useState(() => PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: () => { latest.current.setScrollEnabled(false); haptics.impact(); },
    onPanResponderMove: (_, gesture) => {
      const { item: current } = latest.current.block;
      const duration = clamp(current.durationMinutes + snapMinutes(gesture.dy / HOUR * 60, 15), 15, 24 * 60);
      grow.setValue(minuteToY(duration - current.durationMinutes));
      setPreview(previous => (previous?.duration === duration ? previous : { start: current.startMinute, duration }));
    },
    onPanResponderRelease: (_, gesture) => {
      const { item: current } = latest.current.block;
      finish(current.startMinute, clamp(current.durationMinutes + snapMinutes(gesture.dy / HOUR * 60, 15), 15, 24 * 60));
    },
    onPanResponderTerminate: () => finish(latest.current.block.item.startMinute, latest.current.block.item.durationMinutes),
  }));

  const timeLabel = preview
    ? `${formatMinuteOfDay(preview.start)} – ${formatMinuteOfDay((preview.start + preview.duration) % 1440)}`
    : `${formatMinuteOfDay(item.startMinute)} – ${formatMinuteOfDay((item.startMinute + item.durationMinutes) % 1440)}`;
  const compact = height < 44;
  // Overlapping blocks are laid out side by side; flag them like the agenda does.
  const overlaps = block.columns > 1;

  return (
    <Animated.View {...(block.editable ? drag.panHandlers : {})}
      style={{ position: 'absolute', top, left, width, height: Animated.add(height, grow), transform: [{ translateY: offset }], zIndex: preview ? 10 : 1 }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${item.title}, ${timeLabel}${item.completed ? ', ' + t('planner.completed') : ''}${overlaps ? ', ' + t('planner.conflict') : ''}`}
        accessibilityHint={block.editable ? t('planner.blockHint') : undefined}
        accessibilityActions={[{ name: 'toggle', label: item.completed ? t('planner.markOpen') : t('planner.markDone') }, { name: 'timer', label: t('planner.startTimer') }]}
        onAccessibilityAction={event => (event.nativeEvent.actionName === 'toggle' ? onToggle(item) : onStartTimer(item))}
        onPress={() => onOpen(item)}
        onLongPress={() => { if (!block.editable) return; armed.current = true; setScrollEnabled(false); haptics.impact(); setPreview({ start: item.startMinute, duration: item.durationMinutes }); }}
        onPressOut={() => {
          // Long-pressed but released without dragging: disarm. When a drag takes over, the grant runs in the same
          // event dispatch, so by the next tick `dragging` tells the two cases apart.
          setTimeout(() => { if (armed.current && !dragging.current) { armed.current = false; setScrollEnabled(true); setPreview(null); } }, 0);
        }}
        delayLongPress={280}
        style={{
          flex: 1, borderRadius: 8, paddingHorizontal: 8, paddingVertical: compact ? 2 : 6, overflow: 'hidden',
          backgroundColor: item.completed ? theme.colors.surfaceSecondary : color + (theme.scheme === 'dark' ? '33' : '22'),
          borderLeftWidth: 3, borderLeftColor: color,
          borderTopLeftRadius: block.continuesBefore ? 0 : 8, borderTopRightRadius: block.continuesBefore ? 0 : 8,
          borderBottomLeftRadius: block.continuesAfter ? 0 : 8, borderBottomRightRadius: block.continuesAfter ? 0 : 8,
          opacity: preview ? 0.92 : 1,
        }}>
        <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 4 }}>
          <View style={{ flex: 1 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3 }}>
              {overlaps ? <AlertTriangle size={11} color={theme.colors.warning} /> : null}
              <AppText variant={compact ? 'caption' : 'footnote'} weight="semibold" numberOfLines={height >= 84 ? 2 : 1} strike={item.completed} style={{ flexShrink: 1 }}>{item.title}</AppText>
            </View>
            {!compact ? (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                {item.seriesId ? <Repeat size={11} color={theme.colors.textSecondary} accessibilityLabel={t('recurrence.recurring')} /> : null}
                <AppText variant="caption" tone="secondary" tabular numberOfLines={1}>{timeLabel}</AppText>
              </View>
            ) : null}
          </View>
          {!compact && width > 120 ? (
            <View style={{ flexDirection: 'row', gap: 2 }}>
              <Pressable accessibilityElementsHidden importantForAccessibility="no" hitSlop={9} onPress={() => onStartTimer(item)}
                style={{ width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center' }}>
                <Play size={13} color={color} fill={color} />
              </Pressable>
              <Pressable accessibilityElementsHidden importantForAccessibility="no" hitSlop={9} onPress={() => onToggle(item)}
                style={{ width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center', borderWidth: 1.5, borderColor: color, backgroundColor: item.completed ? color : 'transparent' }}>
                {item.completed ? <Check size={13} color={readableOn(color)} strokeWidth={3} /> : null}
              </Pressable>
            </View>
          ) : null}
        </View>
      </Pressable>
      {block.editable && !block.continuesAfter ? (
        <View {...resize.panHandlers} accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
          style={{ position: 'absolute', left: 0, right: 0, bottom: -6, height: 18, alignItems: 'center', justifyContent: 'center' }}>
          <View style={{ width: 28, height: 4, borderRadius: 2, backgroundColor: color, opacity: 0.7 }} />
        </View>
      ) : null}
    </Animated.View>
  );
});
