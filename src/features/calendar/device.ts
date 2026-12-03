import type * as CalendarModule from 'expo-calendar';

/**
 * Access to the device calendars (EventKit / Calendar Provider), read-only. The native module is required lazily so a
 * build without it (an older development client) shows the feature as unavailable instead of crashing.
 */
let sdk: typeof CalendarModule | null | undefined;
function getSdk() {
  if (sdk !== undefined) return sdk;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    sdk = require('expo-calendar') as typeof CalendarModule;
  } catch {
    sdk = null;
  }
  return sdk;
}

export const calendarAvailable = () => !!getSdk();

export type CalendarPermission = 'granted' | 'denied' | 'undetermined' | 'unavailable';

export async function calendarPermission(): Promise<CalendarPermission> {
  const Calendar = getSdk();
  if (!Calendar) return 'unavailable';
  try {
    const status = await Calendar.getCalendarPermissions();
    if (status.granted) return 'granted';
    return status.canAskAgain ? 'undetermined' : 'denied';
  } catch {
    return 'unavailable';
  }
}

export async function requestCalendarPermission() {
  const Calendar = getSdk();
  if (!Calendar) return false;
  try {
    return (await Calendar.requestCalendarPermissions()).granted;
  } catch {
    return false;
  }
}

export type DeviceCalendar = { id: string; title: string; color: string | null; source: string };

export async function listDeviceCalendars(): Promise<DeviceCalendar[]> {
  const Calendar = getSdk();
  if (!Calendar) return [];
  const calendars = await Calendar.getCalendars(Calendar.EntityTypes.EVENT);
  return calendars
    .map(calendar => ({ id: calendar.id, title: calendar.title, color: calendar.color ?? null, source: calendar.source?.name ?? '' }))
    .sort((a, b) => a.source.localeCompare(b.source) || a.title.localeCompare(b.title));
}

export async function listDeviceEvents(calendarIds: string[], from: Date, to: Date) {
  const Calendar = getSdk();
  if (!Calendar || !calendarIds.length) return [];
  const events = await Calendar.listEvents(calendarIds, from, to);
  return events.map(event => ({
    id: event.id, calendarId: event.calendarId, title: event.title, startDate: event.startDate, endDate: event.endDate,
    allDay: event.allDay, location: event.location, notes: event.notes,
  }));
}

/** Opens the event in the system calendar app (iOS shows it in a sheet). */
export async function openDeviceEvent(id: string, start: number) {
  const Calendar = getSdk();
  if (!Calendar) return;
  const event = await Calendar.ExpoCalendarEvent.get(id);
  await event.openInCalendar({ instanceStartDate: new Date(start) });
}
