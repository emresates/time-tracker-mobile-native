// In-memory stand-in for expo-notifications: records scheduled local notifications.
type Request = { identifier: string; content: Record<string, unknown>; trigger: { date: Date } };
export const scheduled = new Map<string, Request>();
export const permission = { granted: true, canAskAgain: true };
export const SchedulableTriggerInputTypes = { DATE: 'date' };
export function setNotificationHandler() { /* no UI in tests */ }
export async function getPermissionsAsync() { return { ...permission }; }
export async function requestPermissionsAsync() { return { ...permission }; }
export async function getAllScheduledNotificationsAsync() { return [...scheduled.values()]; }
export async function cancelScheduledNotificationAsync(identifier: string) { scheduled.delete(identifier); }
export async function scheduleNotificationAsync(request: Request) { scheduled.set(request.identifier, request); return request.identifier; }
export function addNotificationResponseReceivedListener() { return { remove() { /* noop */ } }; }
