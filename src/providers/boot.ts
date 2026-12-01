import { applyLanguage } from '@/locales/i18n';
import { hydrateSession, useSession } from '@/services/api/session';
import { getDatabase, wipeOtherOwners } from '@/services/database/db';
import { startNetworkMonitoring } from '@/services/network';
import { refreshSyncCounts } from '@/services/sync/engine';
import { usePreferences } from '@/stores/preferences';
import { hydrateTimer } from '@/features/timer/engine';
import { hydratePomodoro } from '@/features/focus/pomodoro';
import { loadOnboarding, useOnboarding } from '@/features/onboarding/state';

const withTimeout = <T,>(promise: Promise<T>, ms: number) =>
  Promise.race([promise, new Promise<undefined>(resolve => setTimeout(() => resolve(undefined), ms))]);

/**
 * Local-only startup: database + migrations, preferences, language, session, timer and queue state.
 * Nothing here waits for the network, so the splash screen never hangs on a bad connection.
 */
export async function bootLocal() {
  startNetworkMonitoring();
  await withTimeout(Promise.allSettled([
    getDatabase().then(() => usePreferences.getState().hydrate()),
    hydrateSession(),
  ]), 5000);
  applyLanguage(usePreferences.getState().language);
  if (useSession.getState().status === 'loading') useSession.setState({ status: 'signedOut' });
  await prepareAccount();
}

/** Restores per-account state. Runs at boot and after every sign-in. */
export async function prepareAccount() {
  const owner = useSession.getState().ownerId;
  if (!owner) { useOnboarding.setState({ ownerId: null, done: null }); return; }
  await withTimeout(Promise.allSettled([
    wipeOtherOwners(owner),
    hydrateTimer(),
    hydratePomodoro(),
    loadOnboarding(owner),
    refreshSyncCounts(owner),
  ]), 4000);
  if (useOnboarding.getState().done === null) useOnboarding.setState({ ownerId: owner, done: false });
}
