import { useRouter } from 'expo-router';
import { useEffect, useRef } from 'react';

/**
 * Closes a detail screen whose record disappears after it was shown (deleted from its edit form, or on another
 * device), so the user lands where they came from instead of on an empty screen.
 */
export function useLeaveWhenDeleted(record: unknown, pending: boolean) {
  const router = useRouter();
  const seen = useRef(false);
  const exists = !!record;
  useEffect(() => {
    if (exists) { seen.current = true; return; }
    if (seen.current && !pending && router.canGoBack()) {
      seen.current = false;
      router.back();
    }
  }, [exists, pending, router]);
}
