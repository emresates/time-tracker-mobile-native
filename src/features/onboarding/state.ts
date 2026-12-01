import { create } from 'zustand';
import { kvGet, kvSet, userKey } from '@/services/database/db';

type OnboardingState = { ownerId: string | null; done: boolean | null };
export const useOnboarding = create<OnboardingState>(() => ({ ownerId: null, done: null }));

export async function loadOnboarding(ownerId: string) {
  const value = await kvGet(userKey(ownerId, 'onboarded')).catch(() => null);
  useOnboarding.setState({ ownerId, done: value === '1' });
}

export async function completeOnboarding(ownerId: string, purposes: string[]) {
  await kvSet(userKey(ownerId, 'onboarded'), '1');
  await kvSet(userKey(ownerId, 'purposes'), JSON.stringify(purposes));
  useOnboarding.setState({ ownerId, done: true });
}
