import type { TFunction } from 'i18next';
import { markWalkthroughSeen } from './tour';
import { startSpotlight, stopSpotlight } from './spotlight';

const TAG = 'today';

/** Today walkthrough: each control on the screen and the tabs, in reading order. Missing ones are skipped. */
const todaySteps = [
  ['week', 'today.week'], ['summary', 'today.summary'], ['timer', 'today.timer'], ['pomodoro', 'today.pomodoro'], ['add', 'today.add'],
  ['timeline', 'today.timeline'], ['planner', 'tab.planner'], ['track', 'tab.track'], ['insights', 'tab.insights'], ['profile', 'tab.profile'],
] as const;

export function startTodayWalkthrough(t: TFunction) {
  startSpotlight(todaySteps.map(([key, target]) => ({
    target, title: t(`help.walkthrough.${key}.title`), body: t(`help.walkthrough.${key}.body`),
  })), () => markWalkthroughSeen(), TAG);
}

/** Today was left (another screen opened on top): the walkthrough stops and starts over next time. */
export const stopTodayWalkthrough = () => stopSpotlight(TAG);
