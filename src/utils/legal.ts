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

/**
 * Opens the page inside the app (Safari view on iOS, Custom Tab on Android), so the user returns with one tap.
 * Falls back to the system browser if the in-app browser is unavailable (e.g. a dev build made before it was added).
 */
export function openLegal(page: LegalPage, language?: string) {
  const base = legalUrl(page);
  if (!base) return;
  const url = language ? `${base}${base.includes('?') ? '&' : '?'}lang=${language.startsWith('tr') ? 'tr' : 'en'}` : base;
  void (async () => {
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const WebBrowser = require('expo-web-browser') as typeof import('expo-web-browser');
      await WebBrowser.openBrowserAsync(url, { presentationStyle: WebBrowser.WebBrowserPresentationStyle.PAGE_SHEET });
    } catch {
      await Linking.openURL(url).catch(() => undefined);
    }
  })();
}
