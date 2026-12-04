// When to ask for an App Store rating. Pure (no React Native): covered by Node tests.

/** What this device remembers about rating prompts (device-wide, not per account). */
export type ReviewState = {
  /** First time the app was used on this device (epoch ms). */
  firstSeenAt: number;
  lastAskedAt: number | null;
  /** App version of the last prompt: never ask twice for the same version. */
  lastAskedVersion: string | null;
};

/** A happy moment worth asking at: a goal was reached in its current period, or a streak is building. */
export type ReviewMoment = { goalMet: boolean; streak: number };

export const REVIEW_MIN_DAYS_OF_USE = 4;
export const REVIEW_MIN_DAYS_BETWEEN = 120;
export const REVIEW_MIN_STREAK = 3;
const DAY = 86_400_000;

export function initialReviewState(now: number): ReviewState {
  return { firstSeenAt: now, lastAskedAt: null, lastAskedVersion: null };
}

export function normalizeReviewState(input: Partial<ReviewState> | null | undefined, now: number): ReviewState {
  const number = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : null);
  return {
    firstSeenAt: Math.min(number(input?.firstSeenAt) ?? now, now),
    lastAskedAt: number(input?.lastAskedAt),
    lastAskedVersion: typeof input?.lastAskedVersion === 'string' ? input.lastAskedVersion : null,
  };
}

/**
 * Ask only at a good moment (goal reached or a streak of at least 3), once the app has been used for a few days,
 * at most once per app version and with months in between. iOS adds its own limit (3 prompts a year) on top.
 */
export function shouldAskForReview(state: ReviewState, moment: ReviewMoment, now: number, version: string) {
  if (!moment.goalMet && moment.streak < REVIEW_MIN_STREAK) return false;
  if (now - state.firstSeenAt < REVIEW_MIN_DAYS_OF_USE * DAY) return false;
  if (state.lastAskedVersion === version) return false;
  if (state.lastAskedAt !== null && now - state.lastAskedAt < REVIEW_MIN_DAYS_BETWEEN * DAY) return false;
  return true;
}
