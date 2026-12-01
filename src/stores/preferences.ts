import { create } from 'zustand';
import { kvGetJson, kvSetJson } from '@/services/database/db';

export type ThemePreference = 'system' | 'light' | 'dark';
export type LanguagePreference = 'system' | 'en' | 'tr';
export type TimeFormat = 'system' | '24h' | '12h';

export type Preferences = {
  theme: ThemePreference;
  language: LanguagePreference;
  timeFormat: TimeFormat;
  haptics: boolean;
  reduceMotion: boolean;
};

const defaults: Preferences = { theme: 'system', language: 'system', timeFormat: 'system', haptics: true, reduceMotion: false };
const storageKey = 'device:preferences';

type State = Preferences & {
  hydrated: boolean;
  hydrate: () => Promise<void>;
  update: (patch: Partial<Preferences>) => void;
};

/** Device-level appearance and behaviour preferences. Small, non-sensitive, stored in SQLite `kv`. */
export const usePreferences = create<State>((set, get) => ({
  ...defaults,
  hydrated: false,
  hydrate: async () => {
    const stored = await kvGetJson<Partial<Preferences>>(storageKey).catch(() => null);
    set({ ...defaults, ...stored, hydrated: true });
  },
  update: patch => {
    set(patch);
    const { theme, language, timeFormat, haptics, reduceMotion } = { ...get(), ...patch };
    void kvSetJson(storageKey, { theme, language, timeFormat, haptics, reduceMotion }).catch(() => undefined);
  },
}));
