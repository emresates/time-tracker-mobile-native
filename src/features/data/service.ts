import { randomUUID } from 'expo-crypto';
import type {
  Activity, Category, CategoryInput, Project, ProjectInput, Task, TaskInput, TimeEntry, TimeEntryInput,
} from '@/services/api/contracts';
import { planMerge, planSplit } from '@/features/time-tracking/splitMerge';
import { useSession } from '@/services/api/session';
import { writeTransaction } from '@/services/database/db';
import { deleteEntity, deleteEntityInTransaction, listEntities, notifyEntitiesChanged, saveEntity, writeEntity } from '@/services/database/entities';
import { trackedDuration } from '@/services/sync/mapping';

/**
 * Feature service for synced work data. Every write is optimistic: it lands in SQLite with a queued mutation and the
 * sync engine delivers it. Rules the backend enforces are checked here first so the user gets immediate feedback.
 */
export type DomainErrorCode = 'has_children' | 'has_subtasks' | 'invalid_interval' | 'not_signed_in' | 'timer_fixed';
export class DomainError extends Error {
  readonly code: DomainErrorCode;
  constructor(code: DomainErrorCode) { super(code); this.code = code; }
}

function owner() {
  const id = useSession.getState().ownerId;
  if (!id) throw new DomainError('not_signed_in');
  return id;
}

const now = () => new Date().toISOString();
const clean = (value: string | null | undefined) => (value?.trim() ? value.trim() : null);

export async function saveCategory(input: CategoryInput, existing?: Category) {
  const id = existing?.id ?? randomUUID();
  const data: CategoryInput = { ...input, name: input.name.trim(), description: clean(input.description) };
  const view: Category = { id, data, version: existing?.version ?? 0, createdAt: existing?.createdAt ?? now(), updatedAt: now() };
  await saveEntity(owner(), 'Category', id, existing ? 'Update' : 'Create', data, view);
  return id;
}

export async function deleteCategory(category: Category) {
  const categories = await listEntities(owner(), 'Category');
  if (categories.some(item => item.data.parentCategoryId === category.id)) throw new DomainError('has_children');
  await deleteEntity(owner(), 'Category', category.id);
}

export async function saveProject(input: ProjectInput, existing?: Project) {
  const id = existing?.id ?? randomUUID();
  const data: ProjectInput = { ...input, name: input.name.trim(), description: clean(input.description) };
  const view: Project = {
    id, data, isArchived: data.status === 'Archived', version: existing?.version ?? 0,
    createdAt: existing?.createdAt ?? now(), updatedAt: now(),
  };
  await saveEntity(owner(), 'Project', id, existing ? 'Update' : 'Create', data, view);
  return id;
}

export async function deleteProject(project: Project) {
  const tasks = await listEntities(owner(), 'ProjectTask');
  if (tasks.some(task => task.data.projectId === project.id)) throw new DomainError('has_children');
  await deleteEntity(owner(), 'Project', project.id);
}

export async function saveTask(input: TaskInput, existing?: Task) {
  const id = existing?.id ?? randomUUID();
  const data: TaskInput = { ...input, title: input.title.trim(), description: clean(input.description) };
  const completedAt = data.status === 'Completed' ? existing?.completedAt ?? now() : null;
  const view: Task = { id, data, completedAt, version: existing?.version ?? 0, createdAt: existing?.createdAt ?? now(), updatedAt: now() };
  await saveEntity(owner(), 'ProjectTask', id, existing ? 'Update' : 'Create', data, view);
  return id;
}

export async function toggleTask(task: Task) {
  const status = task.data.status === 'Completed' ? 'Pending' : 'Completed';
  await saveTask({ ...task.data, status }, task);
  return status;
}

export async function deleteTask(task: Task) {
  const tasks = await listEntities(owner(), 'ProjectTask');
  if (tasks.some(item => item.data.parentTaskId === task.id)) throw new DomainError('has_subtasks');
  await deleteEntity(owner(), 'ProjectTask', task.id);
}

/** Reorders siblings by rewriting sortOrder only where it changed. */
export async function reorderTasks(ordered: Task[]) {
  for (let index = 0; index < ordered.length; index++) {
    const task = ordered[index];
    if ((task.data.sortOrder ?? 0) !== index) await saveTask({ ...task.data, sortOrder: index }, task);
  }
}

export async function saveTimeEntry(input: TimeEntryInput, existing?: TimeEntry) {
  const start = Date.parse(input.startedAt);
  const end = Date.parse(input.endedAt);
  if (existing?.source === 'Timer' && (start !== Date.parse(existing.startedAt) || end !== Date.parse(existing.endedAt))) {
    throw new DomainError('timer_fixed');
  }
  // Backend rule: positive interval, not in the future, at most 31 days for manual entries.
  if (!(end > start) || end > Date.now() + 60_000 || end - start > 31 * 86_400_000) throw new DomainError('invalid_interval');
  const id = existing?.id ?? randomUUID();
  const activity = {
    ...input.activity,
    description: clean(input.activity.description),
    tags: (input.activity.tags ?? []).map(tag => tag.trim()).filter(Boolean),
  };
  // Timer entries must resend their original timestamps verbatim. A manual entry whose times are unchanged keeps its
  // tracked duration (a merged entry does not count its gaps); new times count the whole interval.
  const sameTimes = !!existing && input.startedAt === existing.startedAt && input.endedAt === existing.endedAt;
  const data: TimeEntryInput = existing?.source === 'Timer'
    ? { startedAt: existing.startedAt, endedAt: existing.endedAt, activity, ...trackedDuration(existing) }
    : { startedAt: input.startedAt, endedAt: input.endedAt, activity, ...(sameTimes ? trackedDuration(existing) : {}) };
  const view: TimeEntry = {
    id, activity, startedAt: data.startedAt, endedAt: data.endedAt,
    durationSeconds: existing?.source === 'Timer' || sameTimes ? existing!.durationSeconds : Math.floor((end - start) / 1000),
    source: existing?.source ?? 'Manual', version: existing?.version ?? 0, createdAt: existing?.createdAt ?? now(), updatedAt: now(),
  };
  await saveEntity(owner(), 'TimeEntry', id, existing ? 'Update' : 'Create', data, view);
  return id;
}

/** Splits an entry at `at`; the new second part gets `nextActivity`. Both changes are queued together. Returns its id. */
export async function splitTimeEntry(entry: TimeEntry, at: number, nextActivity: Activity) {
  const id = randomUUID();
  const activity = { ...nextActivity, description: clean(nextActivity.description), tags: (nextActivity.tags ?? []).map(tag => tag.trim()).filter(Boolean) };
  const { first, second } = planSplit(entry, at, activity, id, now());
  const ownerId = owner();
  await writeTransaction(async tx => {
    await writeEntity(tx, ownerId, 'TimeEntry', entry.id, 'Update', first.input, first.view);
    await writeEntity(tx, ownerId, 'TimeEntry', id, 'Create', second.input, second.view);
  });
  notifyEntitiesChanged(['TimeEntry'], 'local');
  return id;
}

/** Replaces entries of the same activity with one entry (gaps not counted). Returns the new entry's id. */
export async function mergeTimeEntries(entries: TimeEntry[]) {
  const id = randomUUID();
  const plan = planMerge(entries, id, now());
  const ownerId = owner();
  await writeTransaction(async tx => {
    await writeEntity(tx, ownerId, 'TimeEntry', id, 'Create', plan.input, plan.view);
    for (const removed of plan.removed) await deleteEntityInTransaction(tx, ownerId, 'TimeEntry', removed);
  });
  notifyEntitiesChanged(['TimeEntry'], 'local');
  return id;
}

export async function deleteTimeEntry(entry: TimeEntry) {
  await deleteEntity(owner(), 'TimeEntry', entry.id);
}

/** Entries overlapping [start, end), excluding `ignoreId`. The backend accepts overlaps, so this is a warning only. */
export function findOverlaps(entries: TimeEntry[], start: number, end: number, ignoreId?: string) {
  return entries.filter(entry => entry.id !== ignoreId && Date.parse(entry.startedAt) < end && Date.parse(entry.endedAt) > start);
}
