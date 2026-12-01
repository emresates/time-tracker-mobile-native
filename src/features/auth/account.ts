import { auth, users } from '@/services/api';
import { ApiError } from '@/services/api/http';
import { clearSession, useSession } from '@/services/api/session';
import { getDatabase, wipeOwner } from '@/services/database/db';
import { resetSyncState, synchronize } from '@/services/sync/engine';
import { resetTimerStore } from '@/features/timer/engine';
import { schedulePomodoroAlarms } from '@/features/focus/alarms';
import { resetPomodoroStore, stopPomodoro } from '@/features/focus/pomodoro';
import { cancelPlannedNotifications } from '@/features/notifications/scheduler';
import { resetNotificationSettings } from '@/features/notifications/settings';
import { clearWidget } from '@/features/widgets/WidgetBridge';
import i18n from '@/locales/i18n';

export async function pendingChangeCount() {
  const owner = useSession.getState().ownerId;
  if (!owner) return 0;
  const db = await getDatabase();
  const row = await db.getFirstAsync<{ total: number }>('SELECT COUNT(*) AS total FROM mutations WHERE owner_id = ?', owner);
  return row?.total ?? 0;
}

/** Removes this account's server-backed local data (or everything, after account deletion) and forgets the session. */
async function forgetLocally(owner: string | null, scope: 'synced' | 'everything' = 'synced') {
  if (owner) await wipeOwner(owner, scope).catch(() => undefined);
  resetTimerStore();
  resetPomodoroStore();
  void schedulePomodoroAlarms(null);
  // Reminders for this account must not fire for the next person on the device.
  void cancelPlannedNotifications().catch(() => undefined);
  resetNotificationSettings();
  clearWidget({
    today: i18n.t('widget.today'), next: i18n.t('widget.next'), now: i18n.t('widget.now'), nothingPlanned: i18n.t('widget.signedOut'),
    allDone: '', week: i18n.t('widget.week'), startTimer: i18n.t('widget.startTimer'), paused: '', planned: i18n.t('widget.planned'), openPlanner: '',
  });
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

export async function changePassword(password: string, newPassword: string) {
  const owner = useSession.getState().ownerId;
  await users.changePassword(password, newPassword);
  // The backend revokes every session after a password change.
  await synchronize({ force: true }).catch(() => undefined);
  await forgetLocally(owner);
}
