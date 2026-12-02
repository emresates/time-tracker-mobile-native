import { useRouter } from 'expo-router';
import { useCallback } from 'react';
import { canAdd, featureOfLimit, type LimitedResource, type PremiumFeature } from './plan';
import { usePremium } from './state';

/**
 * Gate for premium features: returns true when the account may use `feature`; otherwise opens the paywall on it and
 * returns false. `limit` checks a free-plan limit instead (e.g. `{ resource: 'projects', count }`).
 */
export function usePremiumGate() {
  const premium = usePremium();
  const router = useRouter();
  return useCallback((feature: PremiumFeature | { resource: LimitedResource; count: number }) => {
    if (typeof feature === 'object') {
      if (canAdd(feature.resource, feature.count, premium)) return true;
      router.push({ pathname: '/premium', params: { feature: featureOfLimit[feature.resource], limit: feature.resource } });
      return false;
    }
    if (premium) return true;
    router.push({ pathname: '/premium', params: { feature } });
    return false;
  }, [premium, router]);
}
