// The getting-started tour, as pure data and rules (covered by Node tests). Each step is done when the user has really
// done it: most are read from local data, so existing users start with what they already use ticked off.

export const tourSteps = ['timer', 'plan', 'pomodoro', 'project', 'insights', 'notifications', 'widget'] as const;
export type TourStepId = (typeof tourSteps)[number];

/** Where "Show me" goes for each step. */
export const tourTargets: Record<TourStepId, string> = {
  timer: '/timer/start',
  plan: '/planner',
  pomodoro: '/pomodoro',
  project: '/projects',
  insights: '/insights',
  notifications: '/settings/notifications',
  widget: '/help/tour',
};

/** What the app knows from local data and the OS. */
export type TourFacts = {
  entries: number;
  plannerBlocks: number;
  projects: number;
  pomodoroEntries: number;
  pomodoroRunning: boolean;
  notificationsGranted: boolean;
  notificationsEnabled: boolean;
};

/** Steps recorded on this device: ones without data behind them (insights visited, widget added) or already seen done. */
export type TourFlags = Partial<Record<TourStepId, boolean>>;

/** Widgets exist on iOS only; the step is left out elsewhere. */
export const stepsFor = (platform: string): TourStepId[] => tourSteps.filter(step => step !== 'widget' || platform === 'ios');

export function tourStatus(facts: TourFacts | null, flags: TourFlags, platform: string) {
  const derived: Record<TourStepId, boolean> = {
    timer: !!facts && facts.entries > 0,
    plan: !!facts && facts.plannerBlocks > 0,
    pomodoro: !!facts && (facts.pomodoroEntries > 0 || facts.pomodoroRunning),
    project: !!facts && facts.projects > 0,
    insights: false,
    notifications: !!facts && facts.notificationsGranted && facts.notificationsEnabled,
    widget: false,
  };
  const steps = stepsFor(platform).map(id => ({ id, done: derived[id] || !!flags[id] }));
  const done = steps.filter(step => step.done).length;
  return { steps, done, total: steps.length, complete: done === steps.length, next: steps.find(step => !step.done)?.id ?? null };
}
