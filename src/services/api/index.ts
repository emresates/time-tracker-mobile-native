import type {
  Category, CategoryInput, DayTemplateInput, DayTemplateView, DeviceSession, GoalInput, GoalView, Mutation, MutationResult, Page, PlannerItemInput, PlannerItemView, PlannerOccurrenceInput,
  PlannerOccurrenceView, PlannerSeriesInput, PomodoroSessionInput, PomodoroSessionView, PlannerSeriesView, PremiumStatus, Profile, ProfileUpdate, Project, ProjectInput,
  ProjectSummary, Registration, SyncEntityType, SyncPage, SyncStatus, Task, TaskInput, TimeEntry, TimeEntryInput, Timer,
  TimerAction, TimerCommand, TimerSwitch, TimerStart,
} from './contracts';
import type { AnalyticsReport, ReportQuery } from '../../features/analytics/report';
import { authenticatedRequest as send, publicRequest } from './session';

type Filters = Record<string, string | boolean | number | null | undefined>;

export function query(params: Filters) {
  const result = Object.entries(params).filter(([, value]) => value !== undefined && value !== null)
    .map(([key, value]) => encodeURIComponent(key) + '=' + encodeURIComponent(String(value))).join('&');
  return result ? '?' + result : '';
}

function resource<Input, View extends { id: string; version: number }>(path: string) {
  return {
    list: (filters: Filters = {}, signal?: AbortSignal) => send<Page<View>>(path + query(filters), { signal }),
    get: (id: string, signal?: AbortSignal) => send<View>(path + '/' + id, { signal }),
    create: (data: Input, id?: string) => send<View>(path, { method: 'POST', body: { id, data } }),
    update: (id: string, version: number, data: Input) => send<View>(path + '/' + id, { method: 'PUT', body: { version, data } }),
    remove: (id: string, version: number) => send<void>(path + '/' + id + query({ version }), { method: 'DELETE' }),
  };
}

export const auth = {
  register: (body: Registration) => publicRequest<null>('/auth/register', { method: 'POST', body }),
  requestVerification: (email: string) => publicRequest<null>('/auth/request-verification', { method: 'POST', body: { email } }),
  verifyEmail: (token: string) => publicRequest<void>('/auth/verify-email', { method: 'POST', body: { token } }),
  forgotPassword: (email: string) => publicRequest<null>('/auth/forgot-password', { method: 'POST', body: { email } }),
  resetPassword: (token: string, newPassword: string) =>
    publicRequest<void>('/auth/reset-password', { method: 'POST', body: { token, newPassword } }),
  logout: () => send<void>('/auth/logout', { method: 'POST' }),
  logoutAll: () => send<void>('/auth/logout-all', { method: 'POST' }),
  sessions: () => send<DeviceSession[]>('/auth/sessions'),
  revokeSession: (id: string) => send<void>('/auth/sessions/' + id, { method: 'DELETE' }),
};

export const users = {
  me: (signal?: AbortSignal) => send<Profile>('/users/me', { signal }),
  update: (body: ProfileUpdate) => send<Profile>('/users/me', { method: 'PUT', body }),
  changePassword: (password: string, newPassword: string) =>
    send<void>('/users/me/change-password', { method: 'POST', body: { password, newPassword } }),
  delete: (password: string) => send<void>('/users/me', { method: 'DELETE', body: { password } }),
};

export const categoriesApi = resource<CategoryInput, Category>('/categories');
export const projectsApi = {
  ...resource<ProjectInput, Project>('/projects'),
  summary: (id: string, signal?: AbortSignal) => send<ProjectSummary>('/projects/' + id + '/summary', { signal }),
};
export const tasksApi = resource<TaskInput, Task>('/tasks');
export const timeEntriesApi = resource<TimeEntryInput, TimeEntry>('/time-entries');
export const plannerItemsApi = resource<PlannerItemInput, PlannerItemView>('/planner/items');
export const plannerSeriesApi = resource<PlannerSeriesInput, PlannerSeriesView>('/planner/series');
export const plannerOccurrencesApi = resource<PlannerOccurrenceInput, PlannerOccurrenceView>('/planner/occurrences');
export const dayTemplatesApi = resource<DayTemplateInput, DayTemplateView>('/planner/templates');
export const pomodoroSessionsApi = resource<PomodoroSessionInput, PomodoroSessionView>('/pomodoro/sessions');
export const goalsApi = resource<GoalInput, GoalView>('/goals');

/** Premium status. `refresh` asks the server to re-read the store (after a purchase or restore). */
export const billingApi = {
  refresh: () => send<PremiumStatus>('/billing/refresh', { method: 'POST' }),
  /** Development servers only: grant or revoke premium without a store purchase. */
  devPremium: (active: boolean) => send<PremiumStatus>('/billing/dev/premium', { method: 'POST', body: { active } }),
};

/** REST resource used to read the current server copy of an entity, e.g. while resolving a sync conflict. */
export const resourceByType: Record<SyncEntityType, { get: (id: string) => Promise<{ id: string; version: number }> }> = {
  Category: categoriesApi,
  Project: projectsApi,
  ProjectTask: tasksApi,
  TimeEntry: timeEntriesApi,
  PlannerItem: plannerItemsApi,
  PlannerSeries: plannerSeriesApi,
  PlannerOccurrence: plannerOccurrencesApi,
  DayTemplate: dayTemplatesApi,
  PomodoroSession: pomodoroSessionsApi,
  Goal: goalsApi,
};

/** Advanced analytics computed by the server (same report as src/features/analytics/report.ts computes offline). */
export const analyticsApi = {
  report: (query: ReportQuery, signal?: AbortSignal) => {
    const params = new URLSearchParams({ from: query.from, to: query.to, timeZone: query.timeZone, weekStartsOn: String(query.weekStartsOn) });
    if (query.bucket) params.set('bucket', query.bucket);
    for (const id of query.projectIds ?? []) params.append('projectIds', id);
    for (const id of query.categoryIds ?? []) params.append('categoryIds', id);
    for (const tag of query.tags ?? []) params.append('tags', tag);
    return send<AnalyticsReport>('/analytics/report?' + params.toString(), { signal });
  },
};

export const timerApi = {
  active: (signal?: AbortSignal) => send<Timer | null>('/timer/active', { signal }),
  start: (body: TimerStart) => send<Timer>('/timer/start', { method: 'POST', body }),
  command: (action: TimerAction, body: TimerCommand) => send<Timer>('/timer/' + action, { method: 'POST', body }),
  switch: (body: TimerSwitch) => send<Timer>('/timer/switch', { method: 'POST', body }),
};

export const syncApi = {
  bootstrap: (pageSize = 250) => send<SyncPage>('/sync/bootstrap' + query({ pageSize })),
  pull: (after: number, pageSize = 250) => send<SyncPage>('/sync/pull' + query({ after, pageSize })),
  status: () => send<SyncStatus>('/sync/status'),
  push: (mutations: Mutation[]) => send<MutationResult[]>('/sync/push', { method: 'POST', body: { mutations }, timeoutMs: 30_000 }),
};
