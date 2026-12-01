import { requireOptionalNativeModule } from 'expo';
import { useEffect } from 'react';
import { AppState, Platform } from 'react-native';
import type { Widget } from 'expo-widgets';
import { overlapSeconds } from '@/features/analytics/metrics';
import { phaseLengthMs, phaseElapsedMs, phaseRemainingMs, onPomodoroChange, usePomodoro } from '@/features/focus/pomodoro';
import { listPlannerItems } from '@/features/planner/repository';
import { elapsedSeconds, isActive, timerActivity, timerStatus, useTimerStore } from '@/features/timer/engine';
import { addDaysToDayKey, deviceTimeZone, zonedParts, zonedTimeToInstant } from '@/features/notifications/zone';
import i18n from '@/locales/i18n';
import type { Profile } from '@/services/api/contracts';
import { useSession } from '@/services/api/session';
import { kvGetJson, userKey } from '@/services/database/db';
import { listEntities, listTimeEntries, onEntitiesChanged } from '@/services/database/entities';
import { resolveEntityColor } from '@/theme/tokens';
import { weekStartIndex } from '@/utils/dates';
import { formatClock, formatDate, formatDuration, formatMinuteOfDay } from '@/utils/format';
import { buildWidgetTimeline, type TodayWidgetProps, type WidgetColor, type WidgetInput } from './snapshot';

/** The widget module exists only in development/production iOS builds (not in Expo Go or on Android). */
function loadWidget(): Widget<TodayWidgetProps> | null {
  if (Platform.OS !== 'ios' || !requireOptionalNativeModule('ExpoWidgets')) return null;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return (require('../../widgets/TodayWidget') as { default: Widget<TodayWidgetProps> }).default;
  } catch {
    return null;
  }
}
let widget: Widget<TodayWidgetProps> | null | undefined;
const getWidget = () => (widget === undefined ? (widget = loadWidget()) : widget);

const brand: WidgetColor = ['#4F63D9', '#8998FF'];
const color = (value: string | null | undefined): WidgetColor => value
  ? [resolveEntityColor(value, 'light'), resolveEntityColor(value, 'dark')] : brand;

/** Collects today's and tomorrow's data from SQLite and the timer stores (device time zone, like the planner UI). */
export async function gatherWidgetInput(ownerId: string, now = Date.now()): Promise<WidgetInput> {
  const zone = deviceTimeZone();
  const t = i18n.t.bind(i18n) as unknown as (key: string, options?: Record<string, unknown>) => string;
  const todayKey = zonedParts(now, zone).dayKey;
  const tomorrowKey = addDaysToDayKey(todayKey, 1);
  const dayStart = zonedTimeToInstant(todayKey, 0, zone);
  const tomorrowStart = zonedTimeToInstant(tomorrowKey, 0, zone);
  const planner = await listPlannerItems(todayKey, tomorrowKey);

  const profile = await kvGetJson<Profile>(userKey(ownerId, 'profile')).catch(() => null);
  const back = (zonedParts(now, zone).weekday - weekStartIndex(profile?.weekStartDay) + 7) % 7;
  const weekStart = zonedTimeToInstant(addDaysToDayKey(todayKey, -back), 0, zone);
  const entries = await listTimeEntries(ownerId, { from: new Date(weekStart), until: new Date(now) });
  const projects = new Map((await listEntities(ownerId, 'Project')).map(project => [project.id, project]));
  const byProject = new Map<string, number>();
  let weekSeconds = 0;
  let todaySeconds = 0;
  for (const entry of entries) {
    const seconds = overlapSeconds(entry, weekStart, now);
    weekSeconds += seconds;
    todaySeconds += overlapSeconds(entry, dayStart, now);
    if (entry.activity.projectId) byProject.set(entry.activity.projectId, (byProject.get(entry.activity.projectId) ?? 0) + seconds);
  }
  const top = [...byProject.entries()].filter(([id, seconds]) => seconds > 0 && projects.has(id)).sort((a, b) => b[1] - a[1]).slice(0, 3)
    .map(([id, seconds]) => ({ name: projects.get(id)!.data.name, seconds, color: color(projects.get(id)!.data.color) }));

  // The regular timer, or else the pomodoro.
  const snapshot = useTimerStore.getState().snapshot;
  const session = usePomodoro.getState().session;
  let timer: WidgetInput['timer'] = null;
  if (snapshot && isActive(snapshot)) {
    const activity = timerActivity(snapshot);
    const project = activity.projectId ? projects.get(activity.projectId) : undefined;
    timer = {
      kind: 'timer', title: activity.description?.trim() || project?.data.name || t('timer.untitled'),
      detail: project && activity.description?.trim() ? project.data.name : t(timerStatus(snapshot) === 'Running' ? 'timer.running' : 'timer.paused'),
      color: color(project?.data.color), running: timerStatus(snapshot) === 'Running', elapsedSeconds: elapsedSeconds(snapshot, now), remainingSeconds: null,
    };
  } else if (session) {
    const project = session.activity.projectId ? projects.get(session.activity.projectId) : undefined;
    timer = {
      kind: 'pomodoro', title: session.activity.description?.trim() || project?.data.name || t('focus.pomodoro'),
      detail: t(`focus.phases.${session.phase}`), color: session.phase === 'focus' ? color(project?.data.color) : ['#3A9D78', '#65C39B'],
      running: session.status === 'running', elapsedSeconds: phaseElapsedMs(session, now) / 1000,
      remainingSeconds: Math.min(phaseLengthMs(session), phaseRemainingMs(session, now)) / 1000,
    };
  }

  return {
    now,
    today: { dayStart, dayLabel: formatDate(dayStart, 'long'), planner: planner.filter(item => item.date === todayKey), trackedSeconds: todaySeconds },
    tomorrow: { dayStart: tomorrowStart, dayLabel: formatDate(tomorrowStart, 'long'), planner: planner.filter(item => item.date === tomorrowKey), trackedSeconds: 0 },
    timer,
    week: { totalSeconds: weekSeconds, top },
    labels: {
      today: t('widget.today'), next: t('widget.next'), now: t('widget.now'), nothingPlanned: t('widget.nothingPlanned'),
      allDone: t('widget.allDone'), week: t('widget.week'), startTimer: t('widget.startTimer'), paused: t('timer.paused'),
      planned: t('widget.planned'), openPlanner: t('widget.openPlanner'),
    },
    colorOf: item => color(item.color ?? (item.projectId ? projects.get(item.projectId)?.data.color : null)),
    instantOf: (key, minute) => zonedTimeToInstant(key, minute, zone),
    formatDuration: seconds => formatDuration(seconds, { compact: true }),
    formatClock: seconds => formatClock(Math.round(seconds)),
    formatMinute: formatMinuteOfDay,
    plannedLabel: (done, total) => `${done}/${total}`,
  };
}

/**
 * The widget timeline is stored in the app group's UserDefaults, which cannot hold null: drop null fields
 * (the widget treats a missing field like null).
 */
export function withoutNulls<T>(value: T): T {
  return JSON.parse(JSON.stringify(value, (_key, field: unknown) => (field === null ? undefined : field))) as T;
}

let updating: Promise<void> | null = null;
/** Pushes a fresh timeline to the home screen widget (no-op where widgets are unavailable). */
export function refreshWidget() {
  const live = getWidget();
  const owner = useSession.getState().ownerId;
  if (!live || !owner || updating) return updating ?? Promise.resolve();
  updating = gatherWidgetInput(owner)
    .then(input => { live.updateTimeline(buildWidgetTimeline(input).map(entry => ({ date: entry.date, props: withoutNulls(entry.props) }))); })
    .catch(() => undefined)
    .finally(() => { updating = null; });
  return updating;
}

/** Clears the widget after sign-out so no account data stays on the home screen. */
export function clearWidget(labels: TodayWidgetProps['labels']) {
  const live = getWidget();
  if (!live) return;
  try {
    live.updateSnapshot(withoutNulls({
      labels, dayLabel: '', trackedLabel: '—', todayEffectiveStart: null, timer: null, items: [], plannedLabel: '—', weekLabel: '—', top: [], generatedAt: Date.now(),
    }));
  } catch {
    // Widget extension not installed.
  }
}

/** Keeps the widget in step with the planner, entries, timer and pomodoro. Renders nothing. */
export function WidgetBridge() {
  useEffect(() => {
    if (!getWidget()) return;
    let debounce: ReturnType<typeof setTimeout> | undefined;
    const schedule = (delay = 1500) => {
      if (debounce) clearTimeout(debounce);
      debounce = setTimeout(() => { void refreshWidget(); }, delay);
    };
    schedule(500);
    const stopEntities = onEntitiesChanged(() => schedule());
    const stopPomodoro = onPomodoroChange(() => schedule(300));
    const stopTimer = useTimerStore.subscribe((state, previous) => { if (state.snapshot !== previous.snapshot) schedule(300); });
    const appState = AppState.addEventListener('change', state => { if (state !== 'unknown') schedule(state === 'active' ? 300 : 0); });
    return () => {
      if (debounce) clearTimeout(debounce);
      stopEntities(); stopPomodoro(); stopTimer(); appState.remove();
    };
  }, []);
  return null;
}
