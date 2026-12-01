import { advance, phaseEndsAt, type PomodoroPhase, type PomodoroSession } from './pomodoro';

export type UpcomingTransition = { at: number; ended: PomodoroPhase; next: PomodoroPhase; nextStarts: boolean; completedFocus: number };

/** Future phase boundaries of a running session (auto-started phases included), for alarms scheduled in advance. */
export function upcomingTransitions(session: PomodoroSession | null, limit = 8): UpcomingTransition[] {
  const result: UpcomingTransition[] = [];
  let current = session;
  while (current && result.length < limit) {
    const at = phaseEndsAt(current);
    if (at === null) break;
    const next = advance(current, at).session;
    result.push({ at, ended: current.phase, next: next.phase, nextStarts: next.status === 'running', completedFocus: next.completedFocus });
    current = next;
  }
  return result;
}
