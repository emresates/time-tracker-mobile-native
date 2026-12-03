/**
 * What LifeTracker Premium unlocks, and the limits of the free plan. Pure: shared by the app and the tests.
 *
 * Limits are enforced on the device (the app is offline-first, so the server never rejects a queued change because
 * of a plan): an expired subscription keeps everything already created working and visible, it only stops adding
 * more above the free limit.
 */
export type Entitlement = { active: boolean; expiresAt: string | null; productId: string | null; willRenew: boolean };

export const FREE_LIMITS = {
  /** Projects that are not archived. */
  projects: 3,
  /** Categories that are not archived. */
  categories: 8,
  dayTemplates: 1,
  goals: 1,
  /** Days back the Insights tab can show. */
  insightDays: 30,
  /** Advanced analytics: the summary of the last 7 days. */
  analyticsDays: 7,
} as const;
export type LimitedResource = 'projects' | 'categories' | 'dayTemplates' | 'goals';

/** Features shown on the paywall, in order. `feature` params name one of these to open the paywall on it. */
export const premiumFeatures = [
  'analytics', 'weeklyRecap', 'goals', 'calendar', 'earnings', 'pomodoroStats', 'widgets', 'unlimited', 'history', 'splitMerge', 'tags', 'export',
  'customize', 'pomodoroCustom',
] as const;
export type PremiumFeature = (typeof premiumFeatures)[number];
export const isPremiumFeature = (value: unknown): value is PremiumFeature => premiumFeatures.includes(value as PremiumFeature);

/** Limited resources are sold as "unlimited …" on the paywall. */
export const featureOfLimit: Record<LimitedResource, PremiumFeature> = {
  projects: 'unlimited', categories: 'unlimited', dayTemplates: 'unlimited', goals: 'goals',
};

/** An entitlement counts until it expires, even when the device is offline and the server can't be asked. */
export function isEntitled(entitlement: Entitlement | null | undefined, now: number) {
  if (!entitlement?.active) return false;
  return !entitlement.expiresAt || Date.parse(entitlement.expiresAt) > now;
}

/** Whether `count` existing items still leave room for one more on the given plan. */
export function canAdd(resource: LimitedResource, count: number, premium: boolean) {
  return premium || count < FREE_LIMITS[resource];
}

/** Percentage saved by paying yearly instead of 12 monthly payments, rounded down (never overstated). */
export function yearlySavings(monthlyPrice: number, yearlyPrice: number) {
  if (!(monthlyPrice > 0) || !(yearlyPrice > 0)) return 0;
  const saved = 1 - yearlyPrice / (monthlyPrice * 12);
  return saved > 0 ? Math.floor(saved * 100) : 0;
}

