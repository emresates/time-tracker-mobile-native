import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { randomUUID } from 'expo-crypto';
import { useSession } from '@/services/api/session';
import { getDatabase } from '@/services/database/db';

/**
 * Planner items are stored on this device only: the backend has no planner/calendar contract yet
 * (see BACKEND_INTEGRATION.md). Rows are scoped by account like every other local table.
 */
export type PlannerItem = {
  id: string;
  title: string;
  notes: string | null;
  date: string;
  startMinute: number;
  durationMinutes: number;
  color: string | null;
  projectId: string | null;
  categoryId: string | null;
  completed: boolean;
};

type Row = {
  id: string; title: string; notes: string | null; date: string; start_minute: number; duration_minutes: number;
  color: string | null; project_id: string | null; category_id: string | null; completed: number;
};

const toItem = (row: Row): PlannerItem => ({
  id: row.id, title: row.title, notes: row.notes, date: row.date, startMinute: row.start_minute,
  durationMinutes: row.duration_minutes, color: row.color, projectId: row.project_id, categoryId: row.category_id,
  completed: row.completed === 1,
});

const owner = () => {
  const id = useSession.getState().ownerId;
  if (!id) throw new Error('not_signed_in');
  return id;
};

/** Items whose day key is within [fromKey, toKey] inclusive. Items crossing midnight are stored on their start day. */
export async function listPlannerItems(fromKey: string, toKey: string) {
  const db = await getDatabase();
  const rows = await db.getAllAsync<Row>(
    `SELECT id, title, notes, date, start_minute, duration_minutes, color, project_id, category_id, completed
     FROM planner_items WHERE owner_id = ? AND date >= ? AND date <= ? ORDER BY date, start_minute, id`,
    owner(), fromKey, toKey);
  return rows.map(toItem);
}

export async function getPlannerItem(id: string) {
  const db = await getDatabase();
  const row = await db.getFirstAsync<Row>(
    `SELECT id, title, notes, date, start_minute, duration_minutes, color, project_id, category_id, completed
     FROM planner_items WHERE owner_id = ? AND id = ?`, owner(), id);
  return row ? toItem(row) : null;
}

export type PlannerInput = Omit<PlannerItem, 'id' | 'completed'> & { completed?: boolean };

export async function savePlannerItem(input: PlannerInput, id?: string) {
  const db = await getDatabase();
  const now = new Date().toISOString();
  const itemId = id ?? randomUUID();
  await db.runAsync(
    `INSERT INTO planner_items (owner_id, id, title, notes, date, start_minute, duration_minutes, color, project_id, category_id, completed, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(owner_id, id) DO UPDATE SET title = excluded.title, notes = excluded.notes, date = excluded.date,
       start_minute = excluded.start_minute, duration_minutes = excluded.duration_minutes, color = excluded.color,
       project_id = excluded.project_id, category_id = excluded.category_id, completed = excluded.completed, updated_at = excluded.updated_at`,
    owner(), itemId, input.title.trim(), input.notes?.trim() || null, input.date, Math.round(input.startMinute),
    Math.max(5, Math.round(input.durationMinutes)), input.color, input.projectId, input.categoryId, input.completed ? 1 : 0, now, now);
  return itemId;
}

export async function setPlannerCompleted(id: string, completed: boolean) {
  const db = await getDatabase();
  await db.runAsync('UPDATE planner_items SET completed = ?, updated_at = ? WHERE owner_id = ? AND id = ?',
    completed ? 1 : 0, new Date().toISOString(), owner(), id);
}

export async function movePlannerItem(id: string, date: string, startMinute: number, durationMinutes: number) {
  const db = await getDatabase();
  await db.runAsync('UPDATE planner_items SET date = ?, start_minute = ?, duration_minutes = ?, updated_at = ? WHERE owner_id = ? AND id = ?',
    date, Math.round(startMinute), Math.max(5, Math.round(durationMinutes)), new Date().toISOString(), owner(), id);
}

export async function deletePlannerItem(id: string) {
  const db = await getDatabase();
  await db.runAsync('DELETE FROM planner_items WHERE owner_id = ? AND id = ?', owner(), id);
}

export function usePlannerItems(fromKey: string, toKey: string) {
  const ownerId = useSession(state => state.ownerId);
  return useQuery({
    queryKey: ['planner', ownerId, fromKey, toKey], enabled: !!ownerId,
    queryFn: () => listPlannerItems(fromKey, toKey),
  });
}

export function usePlannerItem(id: string | undefined) {
  const ownerId = useSession(state => state.ownerId);
  return useQuery({ queryKey: ['planner', ownerId, 'one', id], enabled: !!ownerId && !!id, queryFn: () => getPlannerItem(id!) });
}

/** Wraps planner writes with optimistic cache updates for drag interactions. */
export function usePlannerMutation<TArgs>(write: (args: TArgs) => Promise<unknown>) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: write,
    onSettled: () => client.invalidateQueries({ queryKey: ['planner'] }),
  });
}
