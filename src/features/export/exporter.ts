import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { useSession } from '@/services/api/session';
import { backupDocument, collectExport, csvFor, strip, type ExportScope } from './backup';
import { EXPORT_PREFIX, sweepExportFiles } from './files';

export type { ExportScope } from './backup';

export type ExportFormat = 'json' | 'csv';

export class ExportCancelled extends Error { constructor() { super('cancelled'); } }

/**
 * Builds an export from this device's synced copy and opens the share sheet. The backend has no export job
 * endpoint, so data that has not been pulled to this device is not included (stated in the UI).
 */
export async function exportData(options: {
  scope: ExportScope; format: ExportFormat; from?: Date; until?: Date;
  onProgress: (fraction: number) => void; signal: { cancelled: boolean };
}) {
  const owner = useSession.getState().ownerId;
  if (!owner) throw new Error('not_signed_in');
  const step = async (fraction: number) => {
    if (options.signal.cancelled) throw new ExportCancelled();
    options.onProgress(fraction);
    await new Promise(resolve => setTimeout(resolve, 0)); // Yield so progress renders and cancel can land.
  };

  // Earlier exports are plain-text copies of the data: never leave more than the current one in the cache.
  sweepExportFiles();
  const data = await collectExport(owner, options, step);
  await step(0.8);

  const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
  const files: File[] = [];
  const write = (name: string, contents: string) => {
    const file = new File(Paths.cache, name);
    if (file.exists) file.delete();
    file.create();
    file.write(contents);
    files.push(file);
  };

  if (options.format === 'json') {
    write(`${EXPORT_PREFIX}${options.scope}-${stamp}.json`, JSON.stringify(backupDocument(data), null, 2));
  } else {
    // One CSV per collection; "all" exports the richest table (time entries) plus projects and tasks as separate files.
    for (const [key, rows] of Object.entries(strip(data))) {
      if (key === 'dayTemplates') continue; // Nested blocks do not fit a table; templates are in JSON exports.
      if (!rows.length && options.scope === 'all') continue;
      write(`${EXPORT_PREFIX}${key}-${stamp}.csv`, csvFor(key, rows as Record<string, unknown>[]));
    }
  }
  await step(0.95);
  if (!files.length) return 0;
  if (!(await Sharing.isAvailableAsync())) throw new Error('sharing_unavailable');
  for (const file of files) {
    if (options.signal.cancelled) throw new ExportCancelled();
    await Sharing.shareAsync(file.uri, { mimeType: options.format === 'json' ? 'application/json' : 'text/csv', dialogTitle: file.name });
  }
  options.onProgress(1);
  return files.length;
}
