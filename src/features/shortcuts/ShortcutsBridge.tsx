import { useRouter } from 'expo-router';
import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { AppState } from 'react-native';
import { TimelanceShortcuts } from '../../../modules/timelance-shortcuts';
import { showToast } from '@/components/ui';
import { useProjects } from '@/features/data/hooks';
import { stopPomodoro, usePomodoro } from '@/features/focus/pomodoro';
import { isActive, startTimer, switchActivity, timerActivity, timerCommand, useTimerStore } from '@/features/timer/engine';
import { useSession } from '@/services/api/session';
import { listTimeEntries } from '@/services/database/entities';
import { errorMessage } from '@/utils/errors';
import { parseCommands, planCommand, type CommandPlan } from './commands';

/**
 * Siri, Shortcuts and the Control Center control (iOS). Their intents queue commands and open the app; this runs
 * them with the app's own timer engine, and publishes what they show: project names (for "Start <project>"),
 * whether a timer runs and its title (for the control), and the app language. Mounted for signed-in users.
 */
export function ShortcutsBridge() {
  const { t, i18n } = useTranslation();
  const router = useRouter();
  const owner = useSession(state => state.ownerId);
  const projects = useProjects();
  const snapshot = useTimerStore(state => state.snapshot);
  const pomodoro = usePomodoro(state => state.session);

  // Published state: the intents read it from the App Group (projects for Siri, running state for the control).
  const running = isActive(snapshot) || !!pomodoro;
  const runningProjectId = isActive(snapshot) ? timerActivity(snapshot).projectId ?? null : null;
  const list = projects.data;
  const startable = (list ?? []).filter(project => !project.isArchived && project.data.status !== 'Completed' && project.data.status !== 'Archived');
  const runningTitle = isActive(snapshot)
    ? (list?.find(project => project.id === runningProjectId)?.data.name ?? timerActivity(snapshot).description ?? null)
    : null;
  const published = JSON.stringify({
    projects: startable.slice(0, 100).map(project => ({ id: project.id, name: project.data.name })),
    running, title: runningTitle, language: i18n.language,
  });
  useEffect(() => {
    if (TimelanceShortcuts && list) TimelanceShortcuts.publish(published);
  }, [published, list]);
  // Unmounted on sign-out (and account switch): a publish racing the sign-out cleanup must not leave names behind.
  useEffect(() => () => { try { TimelanceShortcuts?.clear(); } catch { /* older build */ } }, []);

  // Latest values for the command handler, which is subscribed once.
  const latest = useRef({ t, router, owner, list });
  useEffect(() => { latest.current = { t, router, owner, list }; }, [t, router, owner, list]);

  useEffect(() => {
    const module = TimelanceShortcuts;
    if (!module) return;
    let chain = Promise.resolve();
    let retry: ReturnType<typeof setTimeout> | undefined;

    const execute = async (plan: CommandPlan) => {
      const { t: translate, router: navigate } = latest.current;
      if (plan.kind === 'stop') {
        if (usePomodoro.getState().session) await stopPomodoro(true);
        else await timerCommand('stop');
        showToast(translate('shortcuts.stopped'), { tone: 'success' });
      } else if (plan.kind === 'start') {
        if (usePomodoro.getState().session) { showToast(translate('shortcuts.focusActive')); return; }
        if (plan.replace) await switchActivity(plan.activity);
        else await startTimer(plan.activity);
        const name = latest.current.list?.find(project => project.id === plan.activity.projectId)?.data.name ?? plan.activity.description;
        showToast(name ? translate('shortcuts.startedNamed', { name }) : translate('shortcuts.started'), { tone: 'success' });
      } else if (plan.kind === 'choose') {
        navigate.push('/timer/start');
      } else {
        showToast(translate(plan.kind === 'alreadyRunning' ? 'shortcuts.alreadyRunning' : 'shortcuts.notRunning'));
      }
    };

    const run = async () => {
      const { owner: ownerId, list: projectList } = latest.current;
      // Wait until the timer and the projects are loaded, so the commands see the real state.
      if (!ownerId || !useTimerStore.getState().hydrated || !projectList) {
        if (retry) clearTimeout(retry);
        retry = setTimeout(() => { chain = chain.then(run); }, 500);
        return;
      }
      const commands = parseCommands(module.takeCommands(), Date.now());
      for (const command of commands) {
        const timer = useTimerStore.getState().snapshot;
        const active = isActive(timer);
        const last = active ? null : (await listTimeEntries(ownerId, { limit: 1 }))[0];
        const plan = planCommand(command, {
          running: active || !!usePomodoro.getState().session,
          runningProjectId: active ? timerActivity(timer).projectId ?? null : null,
          projects: new Map(projectList.filter(project => !project.isArchived).map(project => [project.id, { categoryId: project.data.categoryId ?? null }])),
          lastActivity: last ? { ...last.activity, tags: last.activity.tags ?? [] } : null,
        });
        try {
          await execute(plan);
        } catch (error) {
          showToast(errorMessage(error, latest.current.t), { tone: 'error' });
        }
      }
    };
    const schedule = () => { chain = chain.then(run, run); };

    schedule();
    const subscription = module.addListener('onCommand', schedule);
    const appState = AppState.addEventListener('change', state => { if (state === 'active') schedule(); });
    return () => {
      if (retry) clearTimeout(retry);
      subscription.remove();
      appState.remove();
    };
  }, []);

  return null;
}
