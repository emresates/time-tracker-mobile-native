import { create } from 'zustand';
import { billingApi } from '@/services/api';
import type { PremiumStatus } from '@/services/api/contracts';
import { useSession } from '@/services/api/session';
import { kvGetJson, kvSetJson, userKey } from '@/services/database/db';
import { isEntitled, type Entitlement } from './plan';

/**
 * Whether the signed-in account has Premium. Three sources, any of which unlocks:
 * - `server`: the profile's `premium` (kept current by the store webhook), cached on the device so it holds offline;
 * - `store`: the store receipt on this device, so a purchase unlocks at once, before the webhook reaches the server;
 * - `dev`: development builds only, a switch on the paywall to try both plans without a store.
 */
type PremiumState = { ready: boolean; server: Entitlement | null; store: Entitlement | null; dev: boolean };
export const usePremiumStore = create<PremiumState>(() => ({ ready: false, server: null, store: null, dev: false }));

const owner = () => useSession.getState().ownerId;
const serverKey = (ownerId: string) => userKey(ownerId, 'premium');
const devKey = (ownerId: string) => userKey(ownerId, 'premiumDev');

export function premiumOf(state: Pick<PremiumState, 'server' | 'store' | 'dev'>, now = Date.now()) {
  return (__DEV__ && state.dev) || isEntitled(state.server, now) || isEntitled(state.store, now);
}

export async function hydratePremium() {
  const ownerId = owner();
  if (!ownerId) { usePremiumStore.setState({ ready: true, server: null, store: null, dev: false }); return; }
  try {
    const [server, dev] = await Promise.all([kvGetJson<Entitlement>(serverKey(ownerId)), kvGetJson<boolean>(devKey(ownerId))]);
    usePremiumStore.setState({ ready: true, server, store: null, dev: __DEV__ && dev === true });
  } catch {
    usePremiumStore.setState({ ready: true });
  }
}

export function resetPremium() {
  usePremiumStore.setState({ ready: false, server: null, store: null, dev: false });
}

/** Called with every fresh profile and billing response. */
export function setServerPremium(status: PremiumStatus | null | undefined) {
  const ownerId = owner();
  if (!ownerId || status === undefined) return;
  usePremiumStore.setState({ server: status });
  void kvSetJson(serverKey(ownerId), status).catch(() => undefined);
}

export function setStorePremium(entitlement: Entitlement) {
  usePremiumStore.setState({ store: entitlement });
}

/** Asks the server to re-read the store after a purchase or restore. Offline, the store receipt covers it meanwhile. */
export async function refreshServerPremium() {
  try { setServerPremium(await billingApi.refresh()); } catch { /* the webhook will catch up */ }
}

/** Development only: unlock or lock Premium on this device and, when the server allows it, on the account. */
export async function setDevPremium(active: boolean) {
  const ownerId = owner();
  if (!__DEV__ || !ownerId) return;
  usePremiumStore.setState({ dev: active });
  await kvSetJson(devKey(ownerId), active);
  try { setServerPremium(await billingApi.devPremium(active)); } catch { /* not a development server: device only */ }
}

export function usePremium() {
  return usePremiumStore(state => premiumOf(state));
}
