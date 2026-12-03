// Device calendar events as the planner shows them. Pure (no React Native): covered by Node tests.

/** One occurrence of a calendar event (recurring events come back once per occurrence). */
export type CalendarEvent = {
  /** Unique per occurrence: the event id and its start. */
  key: string;
  id: string;
  calendarId: string;
  title: string;
  start: number;
  end: number;
  allDay: boolean;
  color: string;
  location: string | null;
  notes: string | null;
};

/** The device calendars the user chose to see; `hidden` (not `shown`) so calendars added later appear by default. */
export type CalendarSettings = { enabled: boolean; hidden: string[] };
export const defaultCalendarSettings: CalendarSettings = { enabled: false, hidden: [] };

export function normalizeCalendarSettings(input: Partial<CalendarSettings> | null | undefined): CalendarSettings {
  return {
    enabled: input?.enabled === true,
    hidden: Array.isArray(input?.hidden) ? input.hidden.filter((id): id is string => typeof id === 'string') : [],
  };
}

type RawEvent = {
  id: string; calendarId: string; title?: string | null; startDate: string | Date; endDate: string | Date; allDay?: boolean;
  location?: string | null; notes?: string | null;
};

/** Normalizes events from the OS: valid times only, sorted, with the calendar's color; zero-length events last a minute. */
export function toCalendarEvents(raw: RawEvent[], colors: Map<string, string>, fallbackColor: string, untitled: string): CalendarEvent[] {
  const events: CalendarEvent[] = [];
  for (const item of raw) {
    const start = new Date(item.startDate).getTime();
    let end = new Date(item.endDate).getTime();
    if (!Number.isFinite(start) || !Number.isFinite(end)) continue;
    if (end <= start) end = start + 60_000;
    events.push({
      key: `${item.id}@${start}`, id: item.id, calendarId: item.calendarId, title: item.title?.trim() || untitled,
      start, end, allDay: !!item.allDay, color: colors.get(item.calendarId) ?? fallbackColor,
      location: item.location?.trim() || null, notes: item.notes?.trim() || null,
    });
  }
  return events.sort((a, b) => a.start - b.start || a.end - b.end || a.key.localeCompare(b.key));
}

/** A day's events: all-day ones (shown above the timeline) and timed ones overlapping [dayStart, dayEnd). */
export function eventsOnDay(events: CalendarEvent[], dayStart: number, dayEnd: number) {
  const allDay: CalendarEvent[] = [];
  const timed: CalendarEvent[] = [];
  for (const event of events) {
    if (event.end <= dayStart || event.start >= dayEnd) continue;
    (event.allDay ? allDay : timed).push(event);
  }
  return { allDay, timed };
}

/** Whether `now` falls inside the event (its timer can be started "now" for what is happening). */
export const isHappening = (event: Pick<CalendarEvent, 'start' | 'end' | 'allDay'>, now: number) => !event.allDay && event.start <= now && now < event.end;
