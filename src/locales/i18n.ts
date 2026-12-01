import { getLocales } from 'expo-localization';
import { createInstance } from 'i18next';
import { initReactI18next } from 'react-i18next';
import type { LanguagePreference } from '@/stores/preferences';
import { en } from './en';
import { tr } from './tr';

export const supportedLanguages = ['en', 'tr'] as const;
export type AppLanguage = (typeof supportedLanguages)[number];

export function deviceLanguage(): AppLanguage {
  const code = getLocales()[0]?.languageCode?.toLowerCase();
  return code === 'tr' ? 'tr' : 'en';
}

export function resolveLanguage(preference: LanguagePreference): AppLanguage {
  return preference === 'system' ? deviceLanguage() : preference;
}

const i18n = createInstance();
void i18n.use(initReactI18next).init({
  resources: { en: { translation: en }, tr: { translation: tr } },
  lng: deviceLanguage(),
  fallbackLng: 'en',
  interpolation: { escapeValue: false },
  returnNull: false,
});

export function applyLanguage(preference: LanguagePreference) {
  const language = resolveLanguage(preference);
  if (i18n.language !== language) void i18n.changeLanguage(language);
  return language;
}

/** BCP 47 locale used for Intl formatting. Region comes from the device when it matches the language. */
export function currentLocale() {
  const device = getLocales()[0];
  const language = (i18n.language || 'en') as AppLanguage;
  if (device?.languageCode === language && device.languageTag) return device.languageTag;
  return language === 'tr' ? 'tr-TR' : 'en-US';
}

export default i18n;
