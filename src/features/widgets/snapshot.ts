// Builds the home screen widget's timeline from local data. Pure, so it is covered by Node tests.
// The widget itself (src/widgets/TodayWidget.tsx) only lays out these props; "now / next" is decided there from the
// timeline entry's date, and the app adds an entry at every boundary so the widget refreshes on time by itself.
import type { PlannerItem } from '@/features/planner/repository';

/** [light, dark] hex colors. */
export type WidgetColor = [string, string];

export type WidgetItem = { id: string; title: string; time: string; start: number; end: number; color: WidgetColor; done: boolean };

export type WidgetTimer = {
  kind: 'timer' | 'pomodoro';
  title: string;
  /** Second line, e.g. project or pomodoro phase. */
  detail: string;
  color: WidgetColor;
  running: boolean;
  /** Epoch ms such that now − effectiveStart is the elapsed time (count-up), while running. */
  effectiveStart: number;
  /** Pomodoro: when the phase ends (countdown), while running. */
  endsAt: number | null;
  /** Frozen clock while paused or waiting. */
  staticLabel: string;
};

export type TodayWidgetProps = {
  labels: {
    today: string; next: string; now: string; nothingPlanned: string; allDone: string; week: string; startTimer: string;
    paused: string; planned: string; openPlanner: string;
  };
  dayLabel: string;
  /** Saved time today; with a running timer the widget counts up from `todayEffectiveStart`. */
  trackedLabel: string;
  todayEffectiveStart: number | null;
  timer: WidgetTimer | null;
  items: WidgetItem[];
  plannedLabel: string;
  weekLabel: string;
  top: { name: string; label: string; fraction: number; color: WidgetColor }[];
  generatedAt: number;
};

export type WidgetTimelineEntry = { date: Date; props: TodayWidgetProps };

export type WidgetDay = {
  dayStart: number;
  dayLabel: string;
  planner: PlannerItem[];
  /** Saved seconds for that day at generation time (tomorrow: 0). */
  trackedSeconds: number;
};

export type WidgetInput = {
  now: number;
  today: WidgetDay;
  tomorrow: WidgetDay;
  timer: (Omit<WidgetTimer, 'effectiveStart' | 'endsAt' | 'staticLabel'> & { elapsedSeconds: number; remainingSeconds: number | null }) | null;
  week: { totalSeconds: number; top: { name: string; seconds: number; color: WidgetColor }[] };
  labels: TodayWidgetProps['labels'];
  colorOf: (item: PlannerItem) => WidgetColor;
  /** Instant of a wall-clock time on a day (DST-aware, in the device's zone). */
  instantOf: (dayKey: string, minute: number) => number;
  formatDuration: (seconds: number) => string;
  formatClock: (seconds: number) => string;
  formatMinute: (minute: number) => string;
  plannedLabel: (done: number, total: number) => string;
};

const MINUTE = 60_000;
const MAX_ENTRIES = 30;

function items(day: WidgetDay, input: WidgetInput): WidgetItem[] {
  return day.planner
    .filter(item => item.date && item.durationMinutes > 0)
    .map(item => {
      const start = input.instantOf(item.date, item.startMinute);
      return {
        id: item.id, title: item.title, color: input.colorOf(item), done: item.completed,
        time: input.formatMinute(item.startMinute), start, end: start + item.durationMinutes * MINUTE,
      };
    })
    .sort((a, b) => a.start - b.start)
    .slice(0, 12);
}

function propsFor(day: WidgetDay, input: WidgetInput, isToday: boolean): TodayWidgetProps {
  const list = items(day, input);
  const timer = input.timer;
  const running = !!timer?.running;
  const widgetTimer: WidgetTimer | null = timer ? {
    kind: timer.kind, title: timer.title, detail: timer.detail, color: timer.color, running,
    effectiveStart: input.now - timer.elapsedSeconds * 1000,
    endsAt: running && timer.remainingSeconds !== null ? input.now + timer.remainingSeconds * 1000 : null,
    staticLabel: timer.remainingSeconds !== null ? input.formatClock(timer.remainingSeconds) : input.formatClock(timer.elapsedSeconds),
  } : null;
  // Running regular timers add to today's total live; pomodoro focus time is saved as it completes.
  const live = isToday && running && timer?.kind === 'timer';
  return {
    labels: input.labels,
    dayLabel: day.dayLabel,
    trackedLabel: input.formatDuration(day.trackedSeconds),
    todayEffectiveStart: live ? input.now - (day.trackedSeconds + timer.elapsedSeconds) * 1000 : null,
    timer: widgetTimer,
    items: list,
    plannedLabel: input.plannedLabel(list.filter(item => item.done).length, list.length),
    weekLabel: input.formatDuration(input.week.totalSeconds),
    top: (() => {
      const max = Math.max(1, ...input.week.top.map(item => item.seconds));
      return input.week.top.slice(0, 3).map(item => ({ name: item.name, label: input.formatDuration(item.seconds), fraction: item.seconds / max, color: item.color }));
    })(),
    generatedAt: input.now,
  };
}

/**
 * Entries: now, every start/end of today's and tomorrow's planned blocks (so "now / next" moves on time), midnight
 * (the day switches to tomorrow's plan and a zero total) and a pomodoro phase end.
 */
export function buildWidgetTimeline(input: WidgetInput): WidgetTimelineEntry[] {
  const today = propsFor(input.today, input, true);
  const tomorrow = propsFor(input.tomorrow, input, false);
  const midnight = input.tomorrow.dayStart;
  const boundaries = new Set<number>([input.now, midnight]);
  for (const item of [...today.items, ...tomorrow.items]) {
    boundaries.add(item.start);
    boundaries.add(item.end);
  }
  if (today.timer?.endsAt) boundaries.add(today.timer.endsAt);
  return [...boundaries]
    .filter(at => at >= input.now && at < midnight + 86_400_000)
    .sort((a, b) => a - b)
    .slice(0, MAX_ENTRIES)
    .map(at => ({ date: new Date(at), props: at < midnight ? today : tomorrow }));
}
