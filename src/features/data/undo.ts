import type { TFunction } from 'i18next';
import { showToast } from '@/components/ui';
import type { EntityByType, SyncEntityType } from '@/services/api/contracts';
import { useSession } from '@/services/api/session';
import { deleteEntity, getStoredView, restoreDeletedEntity } from '@/services/database/entities';
import { scheduleSync } from '@/services/sync/engine';
import { errorMessage } from '@/utils/errors';

/** How long the delete is held back from the server, so Undo can restore the very same record. */
const undoWindowMs = 7000;

/**
 * Deletes a record at once and offers Undo in a toast. While the delete has not been sent, Undo restores the same
 * record; if it was already sent (another sync ran in between), `recreate` writes a copy instead.
 */
export async function deleteWithUndo<K extends SyncEntityType>(type: K, id: string, options: {
  t: TFunction; message: string; recreate?: (view: EntityByType[K]) => Promise<unknown>;
}) {
  const ownerId = useSession.getState().ownerId;
  if (!ownerId) throw new Error('not_signed_in');
  const view = await getStoredView(ownerId, type, id);
  await deleteEntity(ownerId, type, id);
  scheduleSync(undoWindowMs);
  if (!view) return;
  showToast(options.message, {
    durationMs: undoWindowMs - 500,
    action: {
      label: options.t('common.undo'),
      onPress: () => {
        restoreDeletedEntity(ownerId, type, view)
          .then(restored => (restored ? undefined : options.recreate?.(view)))
          .catch(error => showToast(errorMessage(error, options.t), { tone: 'error' }));
      },
    },
  });
}
