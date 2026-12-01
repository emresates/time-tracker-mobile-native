import type { TFunction } from 'i18next';
import { saveTimeEntry } from '@/features/data/service';
import { deleteWithUndo } from '@/features/data/undo';
import type { TimeEntry } from '@/services/api/contracts';

/** Deletes an entry with an Undo toast; if the delete already synced, Undo saves a copy with the same times. */
export function deleteEntryWithUndo(entry: Pick<TimeEntry, 'id'>, t: TFunction) {
  return deleteWithUndo('TimeEntry', entry.id, {
    t, message: t('entries.deleted'),
    recreate: view => saveTimeEntry({ startedAt: view.startedAt, endedAt: view.endedAt, activity: view.activity }),
  });
}
