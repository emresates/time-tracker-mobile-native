import { Directory, File, Paths } from 'expo-file-system';

/** Prefix of every export file this app writes to the cache directory. */
export const EXPORT_PREFIX = 'lifetracker-';

/**
 * Deletes export files left in the cache (they hold a plain-text copy of the account's data, outside the encrypted
 * database) and the copies the document picker made for imports. The share sheet may still be reading a file right
 * after `shareAsync` returns on Android, so files are swept at the next export, at sign-out and when signed out
 * instead of straight after sharing.
 */
export function sweepExportFiles() {
  try {
    const cache = new Directory(Paths.cache);
    if (!cache.exists) return;
    for (const entry of cache.list()) {
      if (entry instanceof File && entry.name.startsWith(EXPORT_PREFIX)) entry.delete();
      else if (entry instanceof Directory && entry.name === 'DocumentPicker') entry.delete();
    }
  } catch {
    // Best effort: a file that cannot be deleted now is retried next time.
  }
}

/** Deletes a picked file's cache copy once it has been read. */
export function deletePickedCopy(uri: string) {
  try {
    const file = new File(uri);
    if (file.exists && uri.startsWith(Paths.cache.uri)) file.delete();
  } catch {
    // Best effort.
  }
}
