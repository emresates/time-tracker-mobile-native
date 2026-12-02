import type { TFunction } from 'i18next';
import { DomainError } from '@/features/data/service';
import { ClockBusyError, TimerActiveError } from '@/features/timer/engine';
import { ApiError } from '@/services/api/http';
import { apiHostForDiagnostics } from '@/services/api/session';
import { useNetwork } from '@/services/network';

/** Maps any failure to a localized, user-facing sentence. Technical details never reach the UI. */
export function errorMessage(error: unknown, t: TFunction): string {
  if (error instanceof TimerActiveError) return t('errors.timer_active');
  if (error instanceof ClockBusyError) return t('focus.activeTitle');
  if (error instanceof DomainError) return t(`errors.domain.${error.code}`);
  if (error instanceof ApiError) {
    if (error.kind === 'network') {
      // The device has a connection, so the API itself is unreachable (wrong address, server down, firewall).
      if (useNetwork.getState().online !== false) {
        const host = apiHostForDiagnostics();
        return host ? t('errors.serverUnreachableDev', { host }) : t('errors.serverUnreachable');
      }
      // Direct API actions (account, preferences, sessions, sign-in) are not queued, so nothing was saved.
      return t('errors.offline');
    }
    if (error.kind === 'timeout') return t('errors.timeout');
    if (error.kind === 'aborted') return t('errors.aborted');
    switch (error.code) {
      case 'invalid_credentials': return t('errors.invalid_credentials');
      case 'unauthorized': case 'session_changed': return t('errors.unauthorized');
      case 'rate_limited': return t('errors.rate_limited');
      case 'not_found': return t('errors.not_found');
      case 'version_conflict': return t('errors.version_conflict');
      case 'duplicate_resource': return t('errors.duplicate_resource');
      case 'has_children': return t('errors.has_children');
      case 'active_timer': return t('errors.active_timer');
      case 'timer_conflict': return t('errors.timer_active');
      case 'invalid_timer_transition': return t('errors.invalid_timer_transition');
      case 'validation_error': return t('errors.validation');
      case 'quota_exceeded': return t('errors.quota_exceeded');
      case 'premium_required': return t('errors.premium_required');
      case 'billing_unavailable': return t('errors.billing_unavailable');
      case 'internal_error': return t('errors.server');
      default: return error.status >= 500 ? t('errors.server') : t('errors.unknown');
    }
  }
  if (error instanceof Error && error.message === 'sharing_unavailable') return t('errors.sharingUnavailable');
  if (error instanceof Error && error.message === 'not_signed_in') return t('errors.unauthorized');
  return t('errors.unknown');
}

/** Sync failures: queued changes are kept on the device, so "offline" means "will sync later". */
export function syncErrorMessage(code: string | null, t: TFunction) {
  if (!code) return t('errors.unknown');
  if (code === 'network' && useNetwork.getState().online === false) return t('errors.network');
  if (code === 'validation_error') return t('errors.syncRejected');
  return errorMessage(new ApiError('', code === 'network' || code === 'timeout' ? 0 : 400, code,
    code === 'network' ? 'network' : code === 'timeout' ? 'timeout' : 'http'), t);
}
