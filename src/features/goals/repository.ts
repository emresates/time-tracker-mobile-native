import { useQuery } from '@tanstack/react-query';
import { randomUUID } from 'expo-crypto';
import { useMemo, useState } from 'react';
import { localKey } from '@/features/data/hooks';
import { useWeekStart } from '@/features/data/lookups';
import { deviceTimeZone } from '@/features/notifications/zone';
import type { GoalInput, GoalView } from '@/services/api/contracts';
import { useSession } from '@/services/api/session';
import { deleteEntity, listEntities, saveEntity } from '@/services/database/entities';
import { useSecondTick } from '@/features/timer/components';
import { goalProgress, type GoalProgress } from './progress';

/** Time goals (synced entity `Goal`, api/v1/goals). Progress is computed on the device from local entries. */
const signedIn = () => {
  const ownerId = useSession.getState().ownerId;
  if (!ownerId) throw new Error('not_signed_in');
  return ownerId;
};

const now = () => new Date().toISOString();

export async function saveGoal(input: GoalInput, existing?: GoalView) {
  const ownerId = signedIn();
  const id = existing?.id ?? randomUUID();
  const data: GoalInput = { ...input, title: input.title.trim() };
  const view: GoalView = { id, data, version: existing?.version ?? 0, createdAt: existing?.createdAt ?? now(), updatedAt: now() };
  await saveEntity(ownerId, 'Goal', id, existing ? 'Update' : 'Create', data, view);
  return id;
}

export const deleteGoal = (goal: GoalView) => deleteEntity(signedIn(), 'Goal', goal.id);

/** Active goals, oldest first (archived ones are kept for history but not shown). */
export function useGoals() {
  const ownerId = useSession(state => state.ownerId);
  return useQuery({
    queryKey: localKey('Goal', ownerId), enabled: !!ownerId,
    queryFn: async () => (await listEntities(ownerId!, 'Goal'))
      .filter(goal => !goal.data.isArchived)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id)),
  });
}

/** Progress of each goal, recomputed when entries or goals change (and on every render after a period rolls over). */
export function useGoalProgress(goals: GoalView[] | undefined) {
  const ownerId = useSession(state => state.ownerId);
  const weekStartsOn = useWeekStart();
  const [timeZone] = useState(deviceTimeZone);
  const second = useSecondTick(false);
  const minute = Math.floor(second / 60);
  const entries = useQuery({
    queryKey: ['local', 'derived', 'entries', ownerId], enabled: !!ownerId && !!goals?.length,
    queryFn: () => listEntities(ownerId!, 'TimeEntry'),
  });
  return useMemo(() => {
    const result = new Map<string, GoalProgress>();
    if (!entries.data || !goals) return result;
    for (const goal of goals) {
      result.set(goal.id, goalProgress(goal.data, entries.data, { now: minute * 60_000, timeZone, weekStartsOn }));
    }
    return result;
  }, [entries.data, goals, minute, timeZone, weekStartsOn]);
}
