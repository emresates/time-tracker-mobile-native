import { useEffect } from 'react';
import { AppState } from 'react-native';
import { haptics } from '@/utils/haptics';
import { schedulePomodoroAlarms } from './alarms';
import { advancePomodoro, onPomodoroChange, phaseEndsAt, usePomodoro } from './pomodoro';

/**
 * Keeps the pomodoro moving while the app is open: completes the phase at its end time, reacts to returning to the
 * foreground (phases that ended meanwhile are recorded at their real end), keeps OS alarms in sync with the session
 * Renders nothing.
 */
export function PomodoroDriver() {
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
    // Taps on alarms are handled by NotificationDriver (they carry a lifetracker://focus link).
    return () => { appState.remove(); stopChanges(); };
  }, []);

  return null;
}
