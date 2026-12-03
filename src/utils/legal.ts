import { Linking } from 'react-native';
import { getApiBaseUrl } from '@/services/api/session';

export type LegalPage = 'privacy' | 'terms';

/**
 * Privacy policy and terms of use. The API serves them at /privacy and /terms; EXPO_PUBLIC_PRIVACY_URL /
 * EXPO_PUBLIC_TERMS_URL override that (e.g. a separate website). Null when no address can be formed.
 */
export function legalUrl(page: LegalPage): string | null {
  const override = (page === 'privacy' ? process.env.EXPO_PUBLIC_PRIVACY_URL : process.env.EXPO_PUBLIC_TERMS_URL)?.trim();
  if (override) return override;
  try {
    return new URL(`/${page}`, getApiBaseUrl()).toString();
  } catch {
    return null;
  }
}

export function openLegal(page: LegalPage, language?: string) {
  const url = legalUrl(page);
  if (!url) return;
  void Linking.openURL(language ? `${url}${url.includes('?') ? '&' : '?'}lang=${language.startsWith('tr') ? 'tr' : 'en'}` : url);
}
