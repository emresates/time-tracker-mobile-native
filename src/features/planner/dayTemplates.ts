import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { randomUUID } from 'expo-crypto';
import { create } from 'zustand';
import { useSession } from '@/services/api/session';
import type { SQLiteDatabase } from 'expo-sqlite';
import { localKey } from '@/features/data/hooks';
import type { DayTemplateBlockDto, DayTemplateInput, DayTemplateView } from '@/services/api/contracts';
import { kvGetJson, userKey, writeTransaction } from '@/services/database/db';
import { deleteEntityInTransaction, listEntities, notifyEntitiesChanged, writeEntity } from '@/services/database/entities';
import type { PlannerInput, PlannerItem } from './repository';

/**
 * Day plans that can be copied to another date or kept as named templates (synced with the backend).
 *
 * A block keeps what defines the plan (title, time, length, links) and drops per-date state: completion, the date
 * itself and recurrence. Pasting always creates one-off blocks through the normal planner write path, so they sync
 * like any other block. Recurring blocks are copied as one-offs; on a date where the same block already exists
 * (for example because the series repeats there) it is skipped instead of duplicated.
 */
export type DayBlock = Omit<PlannerInput, 'date' | 'completed'>;

export type DayTemplate = { id: string; name: string; blocks: DayBlock[]; createdAt: string };

export const maxTemplates = 50;
export const maxTemplateName = 60;
/** Server limit per template. */
export const maxTemplateBlocks = 50;

/** The blocks that start on `date` (the day view also shows the previous day's blocks crossing midnight). */
export function blocksOfDay(items: PlannerItem[], date: string): DayBlock[] {
  return items
    .filter(item => item.date === date)
    .sort((a, b) => a.startMinute - b.startMinute || a.title.localeCompare(b.title))
    .map(item => ({
      title: item.title, notes: item.notes, startMinute: item.startMinute, durationMinutes: item.durationMinutes,
      color: item.color, projectId: item.projectId, categoryId: item.categoryId,
    }));
}

const sameBlock = (a: Pick<DayBlock, 'title' | 'startMinute' | 'durationMinutes'>, b: Pick<DayBlock, 'title' | 'startMinute' | 'durationMinutes'>) =>
  a.title.trim().toLocaleLowerCase() === b.title.trim().toLocaleLowerCase() && a.startMinute === b.startMinute && a.durationMinutes === b.durationMinutes;

/**
 * What pasting `blocks` onto a day that already shows `existing` adds: blocks identical to one already there (same
 * title, start and length) are skipped, so pasting twice or onto a day a series already fills does not duplicate.
 */
export function blocksToAdd(blocks: DayBlock[], existing: PlannerItem[], date: string): DayBlock[] {
  const there = existing.filter(item => item.date === date);
  const added: DayBlock[] = [];
  for (const block of blocks) {
    if (there.some(item => sameBlock(item, block)) || added.some(item => sameBlock(item, block))) continue;
    added.push(block);
  }
  return added;
}

/** A unique, trimmed name: "Work day", then "Work day (2)" if that name is taken. */
export function templateName(name: string, taken: string[]) {
  const base = name.trim().replace(/\s+/g, ' ').slice(0, maxTemplateName);
  const names = new Set(taken.map(value => value.toLocaleLowerCase()));
  if (!names.has(base.toLocaleLowerCase())) return base;
  for (let index = 2; ; index++) {
    const candidate = `${base.slice(0, maxTemplateName - 5)} (${index})`;
    if (!names.has(candidate.toLocaleLowerCase())) return candidate;
  }
}

// --- Clipboard (in memory: a copied day lasts until the app closes or another day is copied) --------------------

type Clipboard = { ownerId: string; sourceDate: string; blocks: DayBlock[] } | null;

export const useDayClipboard = create<{ copied: Clipboard; copy: (value: NonNullable<Clipboard>) => void; clear: () => void }>(set => ({
  copied: null,
  copy: value => set({ copied: value }),
  clear: () => set({ copied: null }),
}));

/** The copied day for the signed-in account, if any. */
export function useCopiedDay() {
  const ownerId = useSession(state => state.ownerId);
  const copied = useDayClipboard(state => state.copied);
  return copied && copied.ownerId === ownerId ? copied : null;
}

// --- Templates (synced: entity type `DayTemplate`, api/v1/planner/templates) -----------------------------------

const toTemplate = (view: DayTemplateView): DayTemplate => ({
  id: view.id, name: view.data.name, createdAt: view.createdAt,
  blocks: view.data.blocks.map(block => ({ ...block, notes: block.notes ?? null, color: block.color ?? null, projectId: block.projectId ?? null, categoryId: block.categoryId ?? null })),
});

async function readTemplates(ownerId: string) {
  await adoptDeviceTemplates(ownerId);
  const rows = await listEntities(ownerId, 'DayTemplate');
  return rows.map(toTemplate).sort((a, b) => b.createdAt.localeCompare(a.createdAt) || a.name.localeCompare(b.name));
}

/** Links to projects or categories that no longer exist on this device are dropped, so the server accepts the write. */
async function linkedBlocks(tx: SQLiteDatabase, ownerId: string, blocks: DayBlock[]): Promise<DayTemplateBlockDto[]> {
  const exists = async (type: 'Project' | 'Category', id: string | null) => !!id && !!(await tx.getFirstAsync(
    'SELECT 1 AS found FROM entities WHERE owner_id = ? AND entity_type = ? AND id = ? AND deleted = 0', ownerId, type, id));
  const result: DayTemplateBlockDto[] = [];
  for (const block of blocks.slice(0, maxTemplateBlocks)) {
    result.push({
      title: block.title.trim().slice(0, 120) || '—', notes: block.notes?.trim().slice(0, 2000) || null,
      startMinute: block.startMinute, durationMinutes: block.durationMinutes, color: block.color,
      projectId: await exists('Project', block.projectId) ? block.projectId : null,
      categoryId: await exists('Category', block.categoryId) ? block.categoryId : null,
    });
  }
  return result;
}

/** Inserts a template in an open write transaction (also used by backup import, which passes its own id). */
export async function insertDayTemplate(tx: SQLiteDatabase, ownerId: string, name: string, blocks: DayBlock[],
  createdAt = new Date().toISOString(), id: string = randomUUID()) {
  const taken = await tx.getAllAsync<{ name: string }>(
    "SELECT json_extract(payload, '$.data.name') AS name FROM entities WHERE owner_id = ? AND entity_type = 'DayTemplate' AND deleted = 0", ownerId);
  if (taken.length >= maxTemplates) throw new Error('template_limit');
  const data: DayTemplateInput = { name: templateName(name, taken.map(row => row.name)), blocks: await linkedBlocks(tx, ownerId, blocks) };
  const view: DayTemplateView = { id, data, version: 0, createdAt, updatedAt: createdAt };
  await writeEntity(tx, ownerId, 'DayTemplate', id, 'Create', data, view);
  return toTemplate(view);
}

const signedIn = () => {
  const ownerId = useSession.getState().ownerId;
  if (!ownerId) throw new Error('not_signed_in');
  return ownerId;
};

/** The signed-in account's templates, newest first. */
export const listDayTemplates = () => readTemplates(signedIn());

/** Saves blocks as a new template (queued for sync). Throws `template_limit` at the server's per-account limit. */
export async function saveDayTemplate(name: string, blocks: DayBlock[]) {
  const ownerId = signedIn();
  await adoptDeviceTemplates(ownerId);
  const saved = await writeTransaction(tx => insertDayTemplate(tx, ownerId, name, blocks));
  notifyEntitiesChanged(['DayTemplate'], 'local');
  return saved;
}

export async function deleteDayTemplate(id: string) {
  const ownerId = signedIn();
  await writeTransaction(tx => deleteEntityInTransaction(tx, ownerId, 'DayTemplate', id));
  notifyEntitiesChanged(['DayTemplate'], 'local');
}

export function useDayTemplates() {
  const ownerId = useSession(state => state.ownerId);
  // Under the local key, so templates refresh when sync pulls another device's changes.
  return useQuery({ queryKey: localKey('DayTemplate', ownerId), enabled: !!ownerId, queryFn: () => readTemplates(ownerId!) });
}

export function useDayTemplateActions() {
  const client = useQueryClient();
  const refresh = () => client.invalidateQueries({ queryKey: localKey('DayTemplate') });
  const save = useMutation({
    mutationFn: ({ name, blocks }: { name: string; blocks: DayBlock[] }) => saveDayTemplate(name, blocks),
    onSettled: refresh,
  });
  const remove = useMutation({ mutationFn: deleteDayTemplate, onSettled: refresh });
  return { save, remove };
}

// --- Templates saved before the backend had a template API --------------------------------------------------------

type DeviceTemplates = { version: 1; templates: { name: string; blocks: DayBlock[]; createdAt: string }[] };
const deviceKey = 'dayTemplates';
const adoption = new Map<string, Promise<void>>();

/**
 * The first app version kept templates in this device's key-value store. They are queued for upload once, like new
 * local changes, and the old copy is removed in the same transaction.
 */
export function adoptDeviceTemplates(ownerId: string) {
  let pending = adoption.get(ownerId);
  if (!pending) {
    pending = (async () => {
      const stored = await kvGetJson<DeviceTemplates>(userKey(ownerId, deviceKey));
      if (!stored) return;
      await writeTransaction(async tx => {
        for (const template of stored.templates ?? []) {
          if (!template?.blocks?.length) continue;
          try { await insertDayTemplate(tx, ownerId, template.name, template.blocks, template.createdAt); } catch { break; }
        }
        await tx.runAsync('DELETE FROM kv WHERE key = ?', userKey(ownerId, deviceKey));
      });
      notifyEntitiesChanged(['DayTemplate'], 'local');
    })().catch(error => { adoption.delete(ownerId); throw error; });
    adoption.set(ownerId, pending);
  }
  return pending;
}
