// Mirrors LifeTracker.Api DTOs (src/LifeTracker.Api/DTOs). Enums are serialized as strings by the backend.

export type Tokens = {
  accessToken: string;
  refreshToken: string;
  accessTokenExpiresAt: string;
  refreshTokenExpiresAt: string;
  sessionId: string;
};

export type WeekDay = 'Sunday' | 'Monday' | 'Tuesday' | 'Wednesday' | 'Thursday' | 'Friday' | 'Saturday';
export const weekDays: WeekDay[] = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export type Profile = {
  id: string;
  email: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
  emailVerified: boolean;
  timeZone: string;
  language: string;
  weekStartDay: WeekDay;
  createdAt: string;
  updatedAt: string;
  /** LifeTracker Premium, kept up to date by the store webhook (absent on older servers). */
  premium?: PremiumStatus;
};

export type PremiumStatus = { active: boolean; expiresAt: string | null; productId: string | null; willRenew: boolean };

export type ProfileUpdate = Pick<Profile, 'displayName' | 'avatarUrl' | 'timeZone' | 'language' | 'weekStartDay'>;
export type DeviceSession = { id: string; deviceId: string; deviceName: string; createdAt: string; expiresAt: string };
export type Registration = { email: string; password: string; username: string; displayName: string };

export type Priority = 'Low' | 'Normal' | 'High' | 'Urgent';
export const priorities: Priority[] = ['Low', 'Normal', 'High', 'Urgent'];
export type ProjectStatus = 'Active' | 'OnHold' | 'Completed' | 'Archived';
export const projectStatuses: ProjectStatus[] = ['Active', 'OnHold', 'Completed', 'Archived'];
export type TaskStatus = 'Pending' | 'InProgress' | 'Completed' | 'Cancelled';
export const taskStatuses: TaskStatus[] = ['Pending', 'InProgress', 'Completed', 'Cancelled'];
export type TimeEntrySource = 'Timer' | 'Manual' | 'Imported';
export type TimerStatus = 'Running' | 'Paused' | 'Stopped' | 'Cancelled';

export type CategoryInput = {
  name: string;
  description?: string | null;
  parentCategoryId?: string | null;
  color?: string | null;
  icon?: string | null;
  sortOrder?: number;
  isArchived?: boolean;
};

export type ProjectInput = {
  name: string;
  description?: string | null;
  categoryId?: string | null;
  color?: string | null;
  icon?: string | null;
  status?: ProjectStatus;
  priority?: Priority;
  estimatedDurationSeconds?: number | null;
  startDate?: string | null;
  dueDate?: string | null;
  sortOrder?: number;
  /** Earnings: hourly rate (2 decimals) and its ISO 4217 currency, which is required when a rate is set. */
  hourlyRate?: number | null;
  currency?: string | null;
};

export type TaskInput = {
  title: string;
  projectId: string;
  description?: string | null;
  parentTaskId?: string | null;
  status?: TaskStatus;
  priority?: Priority;
  estimatedDurationSeconds?: number | null;
  startDate?: string | null;
  dueDate?: string | null;
  sortOrder?: number;
};

export type Activity = {
  projectId?: string | null;
  projectTaskId?: string | null;
  categoryId?: string | null;
  description?: string | null;
  tags?: string[] | null;
};

/**
 * `durationSeconds` (optional): tracked seconds when they are less than the interval — a merged entry without its gaps,
 * or a split part of a paused timer entry. Manual: 1 ≤ d ≤ span. Timer entries may only be narrowed, never extended,
 * and their duration never grows. Omitted: manual entries count the whole interval.
 */
export type TimeEntryInput = { startedAt: string; endedAt: string; activity: Activity; durationSeconds?: number | null };

type RecordInfo = { id: string; version: number; createdAt: string; updatedAt: string };
export type Category = RecordInfo & { data: CategoryInput };
export type Project = RecordInfo & { data: ProjectInput; isArchived: boolean };
export type Task = RecordInfo & { data: TaskInput; completedAt: string | null };
export type TimeEntry = RecordInfo & {
  activity: Activity;
  startedAt: string;
  endedAt: string;
  durationSeconds: number;
  source: TimeEntrySource;
};

export type Page<T> = { items: T[]; pageNumber: number; pageSize: number; totalCount: number; totalPages: number; hasNextPage: boolean };

export type ProjectSummary = {
  id: string;
  taskCount: number;
  completedTasks: number;
  progressPercent: number;
  durationSeconds: number;
  estimatedDurationSeconds: number | null;
  estimateVarianceSeconds: number | null;
};

export type Timer = {
  id: string;
  version: number;
  activity: Activity;
  status: TimerStatus;
  startedAt: string;
  endedAt: string | null;
  timeEntryId: string | null;
  elapsedSeconds: number;
  runningSince: string | null;
  serverTime: string;
};
export type TimerStart = { id: string; mutationId: string; activity: Activity };
export type TimerCommand = { id: string; mutationId: string; version: number };
export type TimerAction = 'pause' | 'resume' | 'stop' | 'cancel';
/** POST /timer/switch: stops the active session and starts `newId` with `activity` at the same server instant. */
export type TimerSwitch = TimerCommand & { newId: string; activity: Activity };

// Planner (api/v1/planner/items|series|occurrences). Dates are calendar days "YYYY-MM-DD"; minutes are local
// wall-clock minutes after midnight. Clients expand series occurrences from the rule.
export type RecurrenceFrequency = 'Daily' | 'Weekly' | 'Monthly' | 'Yearly';
/** RFC 5545 RRULE subset. byWeekday: 0 = Sunday … 6 = Saturday, weekly rules only. */
export type RecurrenceRuleDto = { frequency: RecurrenceFrequency; interval: number; byWeekday: number[] | null; until: string | null; count: number | null };
export type PlannerItemInput = {
  title: string; date: string; startMinute: number; durationMinutes: number; notes: string | null; color: string | null;
  projectId: string | null; categoryId: string | null; completed: boolean;
};
export type PlannerSeriesInput = {
  title: string; startDate: string; startMinute: number; durationMinutes: number; rule: RecurrenceRuleDto; notes: string | null;
  color: string | null; projectId: string | null; categoryId: string | null;
};
/** Per-date change of one occurrence; null start/duration/title mean "as in the series". */
export type PlannerOccurrenceInput = {
  seriesId: string; date: string; skipped: boolean; completed: boolean;
  startMinute: number | null; durationMinutes: number | null; title: string | null;
};
type PlannerResource<T> = { id: string; data: T; version: number; createdAt: string; updatedAt: string };
export type PlannerItemView = PlannerResource<PlannerItemInput>;
export type PlannerSeriesView = PlannerResource<PlannerSeriesInput>;
export type PlannerOccurrenceView = PlannerResource<PlannerOccurrenceInput>;

/** Day template (api/v1/planner/templates): a named day plan; applying it creates one-off planner items. */
export type DayTemplateBlockDto = {
  title: string; startMinute: number; durationMinutes: number; notes: string | null; color: string | null;
  projectId: string | null; categoryId: string | null;
};
export type DayTemplateInput = { name: string; blocks: DayTemplateBlockDto[] };
export type DayTemplateView = PlannerResource<DayTemplateInput>;

/** A finished pomodoro session (api/v1/pomodoro/sessions). Focus time itself is saved as time entries tagged "pomodoro". */
export type PomodoroSessionInput = {
  projectId: string | null; projectTaskId: string | null; categoryId: string | null; description: string | null;
  startedAt: string; endedAt: string; focusSeconds: number; breakSeconds: number; completedRounds: number; interruptedRounds: number;
  focusMinutes: number; shortBreakMinutes: number; longBreakMinutes: number;
};
export type PomodoroSessionView = PlannerResource<PomodoroSessionInput>;

/** A time goal (api/v1/goals): reach `targetMinutes` per day or week, for all time or one category or project. */
export type GoalPeriod = 'Daily' | 'Weekly';
export type GoalInput = {
  title: string; period: GoalPeriod; targetMinutes: number; categoryId: string | null; projectId: string | null;
  color: string | null; isArchived: boolean;
};
export type GoalView = PlannerResource<GoalInput>;

/** Entity types written through POST /sync/push. TimerSession only arrives through pull. */
export type SyncEntityType = 'Category' | 'Project' | 'ProjectTask' | 'TimeEntry' | PlannerEntityType | 'DayTemplate' | 'PomodoroSession' | 'Goal';
export type PlannerEntityType = 'PlannerItem' | 'PlannerSeries' | 'PlannerOccurrence';
export const plannerEntityTypes: PlannerEntityType[] = ['PlannerItem', 'PlannerSeries', 'PlannerOccurrence'];
export const syncEntityTypes: SyncEntityType[] = ['Category', 'Project', 'ProjectTask', 'TimeEntry', ...plannerEntityTypes, 'DayTemplate', 'PomodoroSession', 'Goal'];
export type PulledEntityType = SyncEntityType | 'TimerSession';
export type EntityByType = {
  Category: Category; Project: Project; ProjectTask: Task; TimeEntry: TimeEntry;
  PlannerItem: PlannerItemView; PlannerSeries: PlannerSeriesView; PlannerOccurrence: PlannerOccurrenceView;
  DayTemplate: DayTemplateView; PomodoroSession: PomodoroSessionView; Goal: GoalView;
};
export type InputByType = {
  Category: CategoryInput; Project: ProjectInput; ProjectTask: TaskInput; TimeEntry: TimeEntryInput;
  PlannerItem: PlannerItemInput; PlannerSeries: PlannerSeriesInput; PlannerOccurrence: PlannerOccurrenceInput;
  DayTemplate: DayTemplateInput; PomodoroSession: PomodoroSessionInput; Goal: GoalInput;
};

export type SyncItem = {
  cursor: number;
  entityId: string;
  entityType: PulledEntityType;
  version: number;
  deleted: boolean;
  payload: unknown;
};
export type SyncPage = { items: SyncItem[]; nextCursor: number; hasMore: boolean };
export type SyncStatus = { latestCursor: number; deviceId: string; serverTime: string };
export type MutationOperation = 'Create' | 'Update' | 'Delete';
export type Mutation = {
  mutationId: string;
  entityId: string;
  entityType: SyncEntityType;
  operation: MutationOperation;
  baseVersion: number;
  payload: InputByType[SyncEntityType] | null;
  clientTimestamp: string;
  deviceId: string;
};
export type MutationResult = { mutationId: string; applied: boolean; data: unknown; errorCode: string | null; detail: string | null };
