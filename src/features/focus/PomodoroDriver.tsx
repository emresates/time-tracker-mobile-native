import * as Notifications from 'expo-notifications';
import { useRouter } from 'expo-router';
import { useEffect } from 'react';
import { AppState } from 'react-native';
import { haptics } from '@/utils/haptics';
import { schedulePomodoroAlarms } from './alarms';
import { advancePomodoro, onPomodoroChange, phaseEndsAt, usePomodoro } from './pomodoro';

/**
 * Keeps the pomodoro moving while the app is open: completes the phase at its end time, reacts to returning to the
 * foreground (phases that ended meanwhile are recorded at their real end), keeps OS alarms in sync with the session
 * and opens Focus mode from an alarm. Renders nothing.
 */
export function PomodoroDriver() {
  const router = useRouter();
  const session = usePomodoro(state => state.session);
  const endsAt = session ? phaseEndsAt(session) : null;

  useEffect(() => {
    if (endsAt === null) return;
    const timeout = setTimeout(() => { void advancePomodoro(); }, Math.max(0, endsAt - Date.now()) + 50);
    return () => clearTimeout(timeout);
  }, [endsAt]);

  useEffect(() => {
    const appState = AppState.addEventListener('change', state => { if (state === 'active') void advancePomodoro(); });
    const stopChanges = onPomodoroChange((completed, next) => {
      if (completed.length && AppState.currentState === 'active') haptics.success();
      void schedulePomodoroAlarms(next);
    });
    void schedulePomodoroAlarms(usePomodoro.getState().session);
    let response: { remove: () => void } | undefined;
    try {
      response = Notifications.addNotificationResponseReceivedListener(event => {
        if (event.notification.request.identifier.startsWith('pomodoro-')) router.push('/focus');
      });
    } catch {
      // Notifications module unavailable.
    }
    return () => { appState.remove(); stopChanges(); response?.remove(); };
  }, [router]);

  return null;
}
