// Builds the home screen widget's timeline from local data. Pure, so it is covered by Node tests.
// The widget itself (src/widgets/TodayWidget.tsx) only lays out these props; "now / next" is decided there from the
// timeline entry's date, and the app adds an entry at every boundary so the widget refreshes on time by itself.
import type { PlannerItem } from '@/features/planner/repository';

/** [light, dark] hex colors. */
export type WidgetColor = [string, string];

export type WidgetItem = { id: string; title: string; time: string; start: number; end: number; color: WidgetColor; done: boolean };

export type WidgetTimer = {
  /** Timer or pomodoro session id: a widget command applies only to the session it was pressed for. */
  id: string;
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
  /** Seconds elapsed / left (pomodoro) as of the entry, so the widget can apply its own controls without the app. */
  elapsedSeconds: number;
  remainingSeconds: number | null;
  /** Pomodoro: the phase a "skip" leads to, so the widget can show it right away. */
  next?: { detail: string; seconds: number; autoStart: boolean } | null;
};

/** A control pressed on the widget, recorded with the moment it was pressed. */
export type WidgetCommand = { action: 'pause' | 'resume' | 'stop' | 'skip'; at: number; target: string };

export type TodayWidgetProps = {
  labels: {
    today: string; next: string; now: string; nothingPlanned: string; allDone: string; week: string; startTimer: string;
    running: string; paused: string; planned: string; openPlanner: string; pause: string; resume: string; stop: string; skip: string; ready: string;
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
  /** Controls pressed on the widget since the app last wrote the timeline (applied by the app on its next run). */
  commands?: WidgetCommand[];
};

export type WidgetTimelineEntry = { date: Date; props: TodayWidgetProps };

export type WidgetDay = {
  dayStart: number;
  dayLabel: string;
  planner: PlannerItem[];
  /** Saved seconds for that day at generation time (tomorrow: 0). */
  trackedSeconds: number;
};

/** Timer state as of `asOf` (default: `now`). */
export type TimerInput = Omit<WidgetTimer, 'effectiveStart' | 'endsAt' | 'staticLabel'> & { asOf?: number };

export type WidgetInput = {
  now: number;
  today: WidgetDay;
  tomorrow: WidgetDay;
  timer: TimerInput | null;
  /**
   * Pomodoro states at future phase boundaries (computed by the app), so the widget moves on to the next phase by
   * itself. `addedSeconds`: focus time saved by then, added to today's total.
   */
  timerStates?: { at: number; timer: TimerInput | null; addedSeconds: number }[];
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

function propsFor(day: WidgetDay, input: WidgetInput, isToday: boolean, timer: TimerInput | null, addedSeconds: number): TodayWidgetProps {
  const list = items(day, input);
  const running = !!timer?.running;
  const asOf = timer?.asOf ?? input.now;
  const widgetTimer: WidgetTimer | null = timer ? {
    id: timer.id, kind: timer.kind, title: timer.title, detail: timer.detail, color: timer.color, running, next: timer.next ?? null,
    elapsedSeconds: timer.elapsedSeconds, remainingSeconds: timer.remainingSeconds,
    effectiveStart: asOf - timer.elapsedSeconds * 1000,
    endsAt: running && timer.remainingSeconds !== null ? asOf + timer.remainingSeconds * 1000 : null,
    staticLabel: timer.remainingSeconds !== null ? input.formatClock(timer.remainingSeconds) : input.formatClock(timer.elapsedSeconds),
  } : null;
  const tracked = day.trackedSeconds + (isToday ? addedSeconds : 0);
  // Running regular timers add to today's total live; pomodoro focus time is saved as each phase completes.
  const live = isToday && running && timer?.kind === 'timer';
  return {
    labels: input.labels,
    dayLabel: day.dayLabel,
    trackedLabel: input.formatDuration(tracked),
    todayEffectiveStart: live ? asOf - (tracked + timer.elapsedSeconds) * 1000 : null,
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
  const midnight = input.tomorrow.dayStart;
  const states = [{ at: input.now, timer: input.timer, addedSeconds: 0 }, ...(input.timerStates ?? []).filter(state => state.at > input.now)]
    .sort((a, b) => a.at - b.at);
  const stateAt = (at: number) => states.filter(state => state.at <= at).pop() ?? states[0];
  const cache = new Map<string, TodayWidgetProps>();
  const propsAt = (at: number) => {
    const state = stateAt(at);
    const isToday = at < midnight;
    const key = `${states.indexOf(state)}:${isToday}`;
    let props = cache.get(key);
    if (!props) {
      props = propsFor(isToday ? input.today : input.tomorrow, input, isToday, state.timer, state.addedSeconds);
      cache.set(key, props);
    }
    return props;
  };

  const base = propsFor(input.today, input, true, input.timer, 0);
  const tomorrowItems = items(input.tomorrow, input);
  const boundaries = new Set<number>([input.now, midnight, ...states.map(state => state.at)]);
  for (const item of [...base.items, ...tomorrowItems]) {
    boundaries.add(item.start);
    boundaries.add(item.end);
  }
  if (base.timer?.endsAt) boundaries.add(base.timer.endsAt);
  return [...boundaries]
    .filter(at => at >= input.now && at < midnight + 86_400_000)
    .sort((a, b) => a - b)
    .slice(0, MAX_ENTRIES)
    .map(at => ({ date: new Date(at), props: propsAt(at) }));
}

/** Controls pressed on the widget after `since`, oldest first, without duplicates (they can repeat across entries). */
export function pendingWidgetCommands(entries: { props: Partial<TodayWidgetProps> }[], since: number): WidgetCommand[] {
  const seen = new Map<string, WidgetCommand>();
  for (const entry of entries) {
    for (const command of entry.props.commands ?? []) {
      if (!command || typeof command.at !== 'number' || command.at <= since) continue;
      if (!['pause', 'resume', 'stop', 'skip'].includes(command.action)) continue;
      seen.set(`${command.action}@${command.at}@${command.target}`, command);
    }
  }
  return [...seen.values()].sort((a, b) => a.at - b.at);
}
