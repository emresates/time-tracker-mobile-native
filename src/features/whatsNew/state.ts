import { nativeApplicationVersion } from 'expo-application';
import { kvGet, kvSet } from '@/services/database/db';
import { compareVersions, releaseToShow } from './releases';

/** Device-wide: the last app version whose notes were seen (or that was installed fresh). */
const seenKey = 'whatsNewSeen';

/**
 * The version whose notes should open now, or null. Marks the current version as seen right away, so the notes
 * open once even if the app is closed while they show (they stay in About → What's new).
 */
export async function pendingWhatsNew(): Promise<string | null> {
  const current = nativeApplicationVersion;
  if (!current) return null;
  const seen = await kvGet(seenKey);
  if (seen && compareVersions(current, seen) <= 0) return null;
  await kvSet(seenKey, current);
  return releaseToShow(seen, current)?.version ?? null;
}
