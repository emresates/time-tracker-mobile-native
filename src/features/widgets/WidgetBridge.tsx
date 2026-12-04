import { requireOptionalNativeModule } from 'expo';
import { useEffect } from 'react';
import { AppState, Platform } from 'react-native';
import type { Widget } from 'expo-widgets';
import { overlapSeconds } from '@/features/analytics/metrics';
import {
  advance, onPomodoroChange, pausePomodoro, phaseElapsedMs, phaseLengthMs, phaseRemainingMs, resumePomodoro, skipPomodoroPhase,
  stopPomodoro, usePomodoro, type PomodoroSession,
} from '@/features/focus/pomodoro';
import { upcomingTransitions } from '@/features/focus/schedule';
import { listPlannerItems } from '@/features/planner/repository';
import { elapsedSeconds, isActive, timerActivity, timerCommandAt, timerStatus, useTimerStore } from '@/features/timer/engine';
import { addDaysToDayKey, deviceTimeZone, zonedParts, zonedTimeToInstant } from '@/features/notifications/zone';
import i18n from '@/locales/i18n';
import type { Profile } from '@/services/api/contracts';
import { useSession } from '@/services/api/session';
import { kvGetJson, kvSetJson, userKey } from '@/services/database/db';
import { listEntities, listTimeEntries, onEntitiesChanged } from '@/services/database/entities';
import { resolveEntityColor } from '@/theme/tokens';
import { weekStartIndex } from '@/utils/dates';
import { formatClock, formatDate, formatDuration, formatMinuteOfDay } from '@/utils/format';
import { buildWidgetTimeline, pendingWidgetCommands, type TimerInput, type TodayWidgetProps, type WidgetColor, type WidgetInput } from './snapshot';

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

/** Same guard as the widget: importing expo-widgets eagerly crashes where its native module is missing. */
function onWidgetInteraction(listener: () => void): { remove: () => void } | undefined {
  if (!getWidget()) return undefined;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { addUserInteractionListener } = require('expo-widgets') as typeof import('expo-widgets');
    return addUserInteractionListener(listener);
  } catch {
    return undefined;
  }
}
const getWidget = () => (widget === undefined ? (widget = loadWidget()) : widget);

const brand: WidgetColor = ['#4F63D9', '#8998FF'];
const color = (value: string | null | undefined): WidgetColor => value
  ? [resolveEntityColor(value, 'light'), resolveEntityColor(value, 'dark')] : brand;

type T = (key: string, options?: Record<string, unknown>) => string;
const translate = () => i18n.t.bind(i18n) as unknown as T;

export function widgetLabels(t: T = translate()): TodayWidgetProps['labels'] {
  return {
    today: t('widget.today'), next: t('widget.next'), now: t('widget.now'), nothingPlanned: t('widget.nothingPlanned'),
    allDone: t('widget.allDone'), week: t('widget.week'), startTimer: t('widget.startTimer'), running: t('timer.running'), paused: t('timer.paused'),
    planned: t('widget.planned'), openPlanner: t('widget.openPlanner'), pause: t('timer.pause'), resume: t('timer.resume'),
    stop: t('timer.stop'), skip: t('focus.skip'), ready: t('focus.ready'),
  };
}

const focusGreen: WidgetColor = ['#3A9D78', '#65C39B'];

/** Pomodoro state for the widget as of `at`, plus the phase a skip would lead to. */
function pomodoroInput(session: PomodoroSession, at: number, title: string, focusColor: WidgetColor, t: T): TimerInput {
  const lengthOf = (phase: PomodoroSession['phase']) => phaseLengthMs({ phase, config: session.config }) / 1000;
  const skipTo = session.phase === 'focus' ? 'shortBreak' : 'focus';
  return {
    id: session.id, kind: 'pomodoro', title, asOf: at,
    detail: session.status === 'ready' ? `${t(`focus.phases.${session.phase}`)} · ${t('focus.ready')}` : t(`focus.phases.${session.phase}`),
    color: session.phase === 'focus' ? focusColor : focusGreen,
    running: session.status === 'running', elapsedSeconds: phaseElapsedMs(session, at) / 1000,
    remainingSeconds: Math.min(phaseLengthMs(session), phaseRemainingMs(session, at)) / 1000,
    next: {
      detail: t(`focus.phases.${skipTo}`), seconds: lengthOf(skipTo),
      autoStart: skipTo === 'focus' ? session.config.autoStartFocus : session.config.autoStartBreaks,
    },
  };
}

/** Collects today's and tomorrow's data from SQLite and the timer stores (device time zone, like the planner UI). */
export async function gatherWidgetInput(ownerId: string, now = Date.now()): Promise<WidgetInput> {
  const zone = deviceTimeZone();
  const t = translate();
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
  const categories = new Map((await listEntities(ownerId, 'Category')).map(category => [category.id, category]));
  // What the timer tracks: its project, else its category (so the widget never just says "Time tracking").
  const scopeOf = (activity: { projectId?: string | null; categoryId?: string | null }) => {
    const project = activity.projectId ? projects.get(activity.projectId) : undefined;
    const category = activity.categoryId ? categories.get(activity.categoryId) : undefined;
    return { name: project?.data.name ?? category?.data.name ?? null, color: color(project?.data.color ?? category?.data.color) };
  };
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

  // The regular timer, or else the pomodoro (with its future phases, so the widget moves on without the app).
  const snapshot = useTimerStore.getState().snapshot;
  const session = usePomodoro.getState().session;
  let timer: WidgetInput['timer'] = null;
  const timerStates: NonNullable<WidgetInput['timerStates']> = [];
  if (snapshot && isActive(snapshot)) {
    const activity = timerActivity(snapshot);
    const scope = scopeOf(activity);
    const description = activity.description?.trim();
    timer = {
      id: snapshot.kind === 'local' ? snapshot.id : snapshot.timer.id,
      kind: 'timer', title: description || scope.name || t('timer.untitled'),
      // Empty unless the title is the description: the widget adds the running / paused state itself.
      detail: description && scope.name ? scope.name : '',
      color: scope.color, running: timerStatus(snapshot) === 'Running', elapsedSeconds: elapsedSeconds(snapshot, now), remainingSeconds: null,
    };
  } else if (session) {
    const scope = scopeOf(session.activity);
    const title = session.activity.description?.trim() || scope.name || t('focus.pomodoro');
    timer = pomodoroInput(session, now, title, scope.color, t);
    let added = 0;
    let current = session;
    for (const transition of upcomingTransitions(session, 12)) {
      if (transition.at >= tomorrowStart + 86_400_000) break;
      const step = advance(current, transition.at);
      added += step.records.filter(record => record.end > dayStart && record.end <= tomorrowStart)
        .reduce((sum, record) => sum + (record.end - record.start) / 1000, 0);
      current = step.session;
      timerStates.push({ at: transition.at, timer: pomodoroInput(current, transition.at, title, scope.color, t), addedSeconds: transition.at < tomorrowStart ? added : 0 });
    }
  }

  return {
    now,
    today: { dayStart, dayLabel: formatDate(dayStart, 'long'), planner: planner.filter(item => item.date === todayKey), trackedSeconds: todaySeconds },
    tomorrow: { dayStart: tomorrowStart, dayLabel: formatDate(tomorrowStart, 'long'), planner: planner.filter(item => item.date === tomorrowKey), trackedSeconds: 0 },
    timer,
    timerStates,
    week: { totalSeconds: weekSeconds, top },
    labels: widgetLabels(t),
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

const appliedKey = (owner: string) => userKey(owner, 'widgetCommandsApplied');

/**
 * Applies controls pressed on the widget (stored in its timeline because the widget cannot reach the app while it is
 * closed), each at the moment it was pressed, and only for the timer or pomodoro it was pressed for.
 */
async function applyWidgetCommands(live: Widget<TodayWidgetProps>, owner: string) {
  const since = (await kvGetJson<number>(appliedKey(owner)).catch(() => null)) ?? 0;
  const commands = pendingWidgetCommands(await live.getTimeline(), since);
  if (!commands.length) return false;
  for (const command of commands) {
    const snapshot = useTimerStore.getState().snapshot;
    const session = usePomodoro.getState().session;
    try {
      if (session?.id === command.target) {
        if (command.action === 'pause') await pausePomodoro(command.at);
        else if (command.action === 'resume') await resumePomodoro(command.at);
        else if (command.action === 'skip') await skipPomodoroPhase(command.at);
        else await stopPomodoro(true, command.at);
      } else if (snapshot && isActive(snapshot) && (snapshot.kind === 'local' ? snapshot.id : snapshot.timer.id) === command.target && command.action !== 'skip') {
        await timerCommandAt(command.action, command.at);
      }
    } catch {
      // The session changed meanwhile (e.g. stopped on another device): nothing left to apply.
    }
  }
  await kvSetJson(appliedKey(owner), commands[commands.length - 1].at);
  return true;
}

let updating: Promise<void> | null = null;
/**
 * Bumped by clearWidget. A refresh that started before the widget was cleared (sign-out, session expiry) must not
 * write the previous account's timeline back onto the home screen when it finishes.
 */
let epoch = 0;

/** Applies pending widget controls, then pushes a fresh timeline (no-op where widgets are unavailable). */
export function refreshWidget() {
  const live = getWidget();
  const owner = useSession.getState().ownerId;
  if (!live || !owner || updating) return updating ?? Promise.resolve();
  const started = epoch;
  const current = () => started === epoch && useSession.getState().ownerId === owner;
  updating = applyWidgetCommands(live, owner)
    .catch(() => false)
    .then(() => gatherWidgetInput(owner))
    .then(input => {
      if (!current()) return;
      live.updateTimeline(buildWidgetTimeline(input).map(entry => ({ date: entry.date, props: withoutNulls(entry.props) })));
    })
    .catch(() => undefined)
    .finally(() => { updating = null; });
  return updating;
}

/** Clears the widget after sign-out so no account data stays on the home screen. */
export function clearWidget(labels: TodayWidgetProps['labels'] = widgetLabels()) {
  epoch++;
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
    const appState = AppState.addEventListener('change', state => { if (state !== 'unknown') schedule(0); });
    // Delivered only when the widget's button ran while this process was alive; otherwise commands wait in the timeline.
    const interaction = onWidgetInteraction(() => schedule(0));
    // The widget shows translated labels: refresh it in the new language.
    const onLanguage = () => schedule(0);
    i18n.on('languageChanged', onLanguage);
    return () => {
      if (debounce) clearTimeout(debounce);
      stopEntities(); stopPomodoro(); stopTimer(); appState.remove(); interaction?.remove(); i18n.off('languageChanged', onLanguage);
    };
  }, []);
  return null;
}

/** Free plan: the widget stays installed but shows that it is a Premium feature instead of the day. */
export function LockedWidget() {
  useEffect(() => {
    clearWidget({ ...widgetLabels(), nothingPlanned: i18n.t('widget.premium'), allDone: '' });
  }, []);
  return null;
}
