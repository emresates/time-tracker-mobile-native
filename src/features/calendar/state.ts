import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { AppState } from 'react-native';
import { create } from 'zustand';
import i18n from '@/locales/i18n';
import { usePremium } from '@/features/premium/state';
import { useSession } from '@/services/api/session';
import { kvGetJson, kvSetJson, userKey } from '@/services/database/db';
import { useTheme } from '@/theme/ThemeProvider';
import { calendarPermission, listDeviceCalendars, listDeviceEvents } from './device';
import { defaultCalendarSettings, normalizeCalendarSettings, toCalendarEvents, type CalendarSettings } from './events';

/**
 * Calendar integration (Premium): which device calendars the planner shows. Stored per account on this device, like
 * notification settings; events themselves are read from the OS on demand and never stored or uploaded.
 */
const settingsKey = 'calendarSettings';
type Store = { settings: CalendarSettings; loaded: boolean };
export const useCalendarSettings = create<Store>(() => ({ settings: defaultCalendarSettings, loaded: false }));

export async function loadCalendarSettings(ownerId: string) {
  const stored = await kvGetJson<Partial<CalendarSettings>>(userKey(ownerId, settingsKey)).catch(() => null);
  useCalendarSettings.setState({ settings: normalizeCalendarSettings(stored), loaded: true });
}

export async function updateCalendarSettings(patch: Partial<CalendarSettings>) {
  const settings = normalizeCalendarSettings({ ...useCalendarSettings.getState().settings, ...patch });
  useCalendarSettings.setState({ settings });
  const owner = useSession.getState().ownerId;
  if (owner) await kvSetJson(userKey(owner, settingsKey), settings);
}

export function resetCalendarSettings() {
  useCalendarSettings.setState({ settings: defaultCalendarSettings, loaded: false });
}

/** Loads the settings for the signed-in account (kept fresh when the account changes). */
function useLoadedSettings() {
  const ownerId = useSession(state => state.ownerId);
  const { settings, loaded } = useCalendarSettings();
  useEffect(() => { if (ownerId) void loadCalendarSettings(ownerId); }, [ownerId]);
  return loaded ? settings : null;
}

export function useCalendarPermission() {
  const query = useQuery({ queryKey: ['calendar', 'permission'], queryFn: calendarPermission });
  const { refetch } = query;
  useEffect(() => {
    // Returning from system settings may have changed the permission.
    const subscription = AppState.addEventListener('change', state => { if (state === 'active') void refetch(); });
    return () => subscription.remove();
  }, [refetch]);
  return query;
}

export function useDeviceCalendars(enabled: boolean) {
  return useQuery({ queryKey: ['calendar', 'calendars'], queryFn: listDeviceCalendars, enabled });
}

/** Whether the planner should show calendar events at all: Premium, switched on and allowed by the OS. */
export function useCalendarActive() {
  const premium = usePremium();
  const settings = useLoadedSettings();
  const permission = useCalendarPermission();
  return premium && !!settings?.enabled && permission.data === 'granted';
}

/** Events of the visible calendars between two instants; empty while the integration is off. */
export function useCalendarEvents(from: Date, to: Date) {
  const active = useCalendarActive();
  const settings = useCalendarSettings(state => state.settings);
  const theme = useTheme();
  const client = useQueryClient();
  const calendars = useDeviceCalendars(active);
  const visible = (calendars.data ?? []).filter(calendar => !settings.hidden.includes(calendar.id));
  const ids = visible.map(calendar => calendar.id);
  const query = useQuery({
    queryKey: ['calendar', 'events', from.getTime(), to.getTime(), ids],
    enabled: active && calendars.isSuccess,
    staleTime: 60_000,
    queryFn: async () => {
      const colors = new Map(visible.map(calendar => [calendar.id, calendar.color ?? theme.colors.primary]));
      return toCalendarEvents(await listDeviceEvents(ids, from, to), colors, theme.colors.primary, i18n.t('calendarSync.untitled'));
    },
  });
  useEffect(() => {
    // Events change in other apps: re-read them when coming back.
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') void client.invalidateQueries({ queryKey: ['calendar', 'events'] });
    });
    return () => subscription.remove();
  }, [client]);
  return active ? query.data ?? [] : [];
}
