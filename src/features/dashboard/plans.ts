import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { randomUUID } from 'expo-crypto';
import { openDatabaseAsync } from 'expo-sqlite';
import { useProfile } from '../data';

export type Plan = { id: string; title: string; date: string; time: string; minutes: number; completed: number };
let database: ReturnType<typeof openDatabaseAsync> | undefined;

function openPlanner() {
  return database ??= (async () => {
    const db = await openDatabaseAsync('lifetracker-planner.db');
    await db.execAsync(`CREATE TABLE IF NOT EXISTS planner_items (
      owner TEXT NOT NULL, id TEXT NOT NULL, title TEXT NOT NULL, date TEXT NOT NULL,
      time TEXT NOT NULL, minutes INTEGER NOT NULL, completed INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (owner, id)
    ); CREATE INDEX IF NOT EXISTS planner_day ON planner_items(owner, date, time);`);
    return db;
  })().catch((error: unknown) => {
    database = undefined;
    throw error;
  });
}

type Edit = { type: 'create'; title: string; time: string; minutes: number }
  | { type: 'toggle' | 'remove'; item: Plan };

export function usePlans(date: string) {
  const profile = useProfile();
  const owner = profile.data?.id;
  const client = useQueryClient();
  const key = ['planner', owner, date];
  const plans = useQuery({
    queryKey: key, enabled: !!owner,
    queryFn: async () => (await openPlanner()).getAllAsync<Plan>(
      'SELECT id, title, date, time, minutes, completed FROM planner_items WHERE owner = ? AND date = ? ORDER BY time, id', owner!, date),
  });
  const edit = useMutation({
    mutationFn: async (action: Edit) => {
      if (!owner) throw new Error('Planları açmak için profilini yenile.');
      const db = await openPlanner();
      if (action.type === 'create') {
        await db.runAsync('INSERT INTO planner_items (owner,id,title,date,time,minutes) VALUES (?,?,?,?,?,?)',
          owner, randomUUID(), action.title, date, action.time, action.minutes);
      } else if (action.type === 'toggle') {
        await db.runAsync('UPDATE planner_items SET completed = 1 - completed WHERE owner = ? AND id = ?', owner, action.item.id);
      } else {
        await db.runAsync('DELETE FROM planner_items WHERE owner = ? AND id = ?', owner, action.item.id);
      }
    },
    onSuccess: () => client.invalidateQueries({ queryKey: key }),
  });
  return { plans, edit, profile };
}
