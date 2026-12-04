import { auth, users } from '@/services/api';
import { ApiError } from '@/services/api/http';
import { clearSession, useSession } from '@/services/api/session';
import { getDatabase, wipeOwner } from '@/services/database/db';
import { resetSyncState, synchronize } from '@/services/sync/engine';
import { resetTimerStore } from '@/features/timer/engine';
import { schedulePomodoroAlarms } from '@/features/focus/alarms';
import { resetPomodoroStore, stopPomodoro } from '@/features/focus/pomodoro';
import { cancelPlannedNotifications, dismissDeliveredNotifications } from '@/features/notifications/scheduler';
import { resetCalendarSettings } from '@/features/calendar/state';
import { resetNotificationSettings } from '@/features/notifications/settings';
import { resetPremium } from '@/features/premium/state';
import { disconnectStore } from '@/features/premium/purchases';
import { sweepExportFiles } from '@/features/export/files';
import { clearWidget, widgetLabels } from '@/features/widgets/WidgetBridge';
import { TimelanceShortcuts } from '../../../modules/timelance-shortcuts';
import i18n from '@/locales/i18n';

export async function pendingChangeCount() {
  const owner = useSession.getState().ownerId;
  if (!owner) return 0;
  const db = await getDatabase();
  const row = await db.getFirstAsync<{ total: number }>('SELECT COUNT(*) AS total FROM mutations WHERE owner_id = ?', owner);
  return row?.total ?? 0;
}

/**
 * Removes everything that shows account data outside the app (home-screen widget, Siri / Control Center state, scheduled reminders and pomodoro
 * alarms, notifications already in the notification centre, export files in the cache) and resets in-memory stores.
 * Local rows stay: after a session expiry the same person can sign back in without losing unsent changes.
 * Runs on sign-out, and whenever the app finds itself signed out (session expiry, boot without a session).
 */
export async function clearDeviceSurfaces() {
  resetTimerStore();
  resetPomodoroStore();
  resetPremium();
  clearWidget({ ...widgetLabels(), nothingPlanned: i18n.t('widget.signedOut'), allDone: '' });
  // Siri's project names, the control's running state and commands queued by Siri / the control (App Group).
  try { TimelanceShortcuts?.clear(); } catch { /* a build without the clear function */ }
  await Promise.allSettled([
    schedulePomodoroAlarms(null),
    // Reminders for this account must not fire for the next person on the device.
    cancelPlannedNotifications(),
    dismissDeliveredNotifications(),
    Promise.resolve().then(sweepExportFiles),
    disconnectStore(),
  ]);
}

/** Removes this account's server-backed local data (or everything, after account deletion) and forgets the session. */
async function forgetLocally(owner: string | null, scope: 'synced' | 'everything' = 'synced') {
  if (owner) await wipeOwner(owner, scope).catch(() => undefined);
  await clearDeviceSurfaces();
  resetNotificationSettings();
  resetCalendarSettings();
  resetSyncState();
  await clearSession();
}

/**
 * Signs out. Tries to deliver pending changes first; the server session is revoked when reachable.
 * Local data for the account is always wiped so the next person on this device cannot read it.
 */
export async function logout(options: { everywhere?: boolean } = {}) {
  const owner = useSession.getState().ownerId;
  // Focus time of a running pomodoro is saved (and pushed below) instead of being lost with the local data.
  await stopPomodoro(true).catch(() => undefined);
  await synchronize({ force: true }).catch(() => undefined);
  try {
    if (options.everywhere) await auth.logoutAll(); else await auth.logout();
  } catch (error) {
    // Logging out everywhere must reach the server; a local-only logout may proceed offline.
    if (options.everywhere && !(error instanceof ApiError && error.status === 401)) throw error;
  }
  await forgetLocally(owner);
}

export async function deleteAccount(password: string) {
  const owner = useSession.getState().ownerId;
  await users.delete(password);
  await forgetLocally(owner, 'everything');
}

/**
 * The backend revokes every session after a password change, so pending changes are delivered first and the local
 * copy is kept: anything that still could not be sent goes out after the user signs in again with the new password.
 */
export async function changePassword(password: string, newPassword: string) {
  await stopPomodoro(true).catch(() => undefined);
  await synchronize({ force: true }).catch(() => undefined);
  await users.changePassword(password, newPassword);
  await clearDeviceSurfaces();
  resetSyncState();
  await clearSession();
}
