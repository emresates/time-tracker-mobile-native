import * as Notifications from 'expo-notifications';
import { useRouter, type Href } from 'expo-router';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import i18n from '@/locales/i18n';
import { AppState } from 'react-native';
import { showToast } from '@/components/ui';
import { schedulePomodoroAlarms } from '@/features/focus/alarms';
import { onPomodoroChange, usePomodoro } from '@/features/focus/pomodoro';
import { activeTimerId, startTimer, timerCommand, useTimerStore } from '@/features/timer/engine';
import type { Activity } from '@/services/api/contracts';
import { useSession } from '@/services/api/session';
import { onEntitiesChanged } from '@/services/database/entities';
import { errorMessage } from '@/utils/errors';
import { gatherPlanInput } from './gather';
import { notificationPermission } from './os';
import { buildNotificationPlan } from './plan';
import { applyNotificationPlan } from './scheduler';
import { loadNotificationSettings, onNotificationSettingsChanged, useNotificationSettings } from './settings';

let running: Promise<void> | null = null;
let again = false;

/** Rebuilds the OS schedule from local data. Coalesces bursts: at most one run plus one follow-up. */
export function refreshNotifications() {
  if (running) { again = true; return running; }
  running = (async () => {
    do {
      again = false;
      const owner = useSession.getState().ownerId;
      if (!owner) return;
      const { settings } = useNotificationSettings.getState();
      const granted = (await notificationPermission()) === 'granted';
      const plan = buildNotificationPlan(await gatherPlanInput(owner, settings));
      await applyNotificationPlan(plan, granted);
      await schedulePomodoroAlarms(usePomodoro.getState().session);
    } while (again);
  })().catch(() => undefined).finally(() => { running = null; });
  return running;
}

/**
 * Keeps scheduled notifications in step with the planner, timer, tracked time and settings while signed in,
 * and handles taps and action buttons (open the related screen, start or stop the timer). Renders nothing.
 */
export function NotificationDriver() {
  const router = useRouter();
  const { t } = useTranslation();

  useEffect(() => {
    let debounce: ReturnType<typeof setTimeout> | undefined;
    const schedule = (delay = 1200) => {
      if (debounce) clearTimeout(debounce);
      debounce = setTimeout(() => { void refreshNotifications(); }, delay);
    };
    void loadNotificationSettings().then(() => schedule(300));
    const stopEntities = onEntitiesChanged(() => schedule());
    const stopSettings = onNotificationSettingsChanged(() => schedule(100));
    const stopPomodoro = onPomodoroChange(() => schedule());
    const stopTimer = useTimerStore.subscribe((state, previous) => { if (state.snapshot !== previous.snapshot) schedule(); });
    const appState = AppState.addEventListener('change', state => { if (state === 'active') schedule(500); });
    // Scheduled notifications carry their text: re-plan them in the new language.
    const onLanguage = () => schedule(300);
    i18n.on('languageChanged', onLanguage);
    return () => {
      if (debounce) clearTimeout(debounce);
      stopEntities(); stopSettings(); stopPomodoro(); stopTimer(); appState.remove(); i18n.off('languageChanged', onLanguage);
    };
  }, []);

  useEffect(() => {
    const handle = (response: Notifications.NotificationResponse) => {
      const data = response.notification.request.content.data ?? {};
      const url = typeof data.url === 'string' ? data.url : null;
      const action = response.actionIdentifier;
      if (action === 'start-timer' && data.activity) {
        void startTimer(data.activity as Activity).then(() => router.push('/timer'),
          error => { showToast(errorMessage(error, t), { tone: 'error' }); if (url) router.push(url.replace('lifetracker://', '/') as Href); });
        return;
      }
      // "Still on it": the answer is the dismissal itself, the timer keeps running.
      if (action === 'keep-going') return;
      if (action === 'stop-timer') {
        // A reminder from an earlier timer session (still in the notification centre) must not stop a newer timer.
        const current = activeTimerId();
        if (!current || typeof data.timerId !== 'string' || data.timerId !== current) {
          showToast(t(current ? 'notifications.staleTimer' : 'notifications.noTimer'), { tone: 'neutral' });
          router.push('/timer');
          return;
        }
        void timerCommand('stop').then(() => showToast(t('timer.saved'), { tone: 'success' }), error => showToast(errorMessage(error, t), { tone: 'error' }));
        return;
      }
      if (url) router.push(url.replace('lifetracker://', '/') as Href);
    };
    let subscription: { remove: () => void } | undefined;
    try {
      subscription = Notifications.addNotificationResponseReceivedListener(handle);
      // A tap that launched the app from a closed state.
      void Notifications.getLastNotificationResponseAsync?.().then(response => {
        if (response) { handle(response); void Notifications.clearLastNotificationResponseAsync?.(); }
      }).catch(() => undefined);
    } catch {
      // Notifications module unavailable.
    }
    return () => subscription?.remove();
  }, [router, t]);

  return null;
}
