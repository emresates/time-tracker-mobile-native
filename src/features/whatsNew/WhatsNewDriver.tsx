import { useRouter } from 'expo-router';
import { useEffect } from 'react';
import { pendingWhatsNew } from './state';

/** Opens "What's new" once after an update (signed-in users who finished onboarding). */
export function WhatsNewDriver() {
  const router = useRouter();
  useEffect(() => {
    let cancelled = false;
    // Let the first screen settle before a modal slides over it.
    const timer = setTimeout(() => {
      void pendingWhatsNew().then(version => {
        if (version && !cancelled) router.push({ pathname: '/whats-new', params: { version } });
      }).catch(() => undefined);
    }, 1200);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [router]);
  return null;
}
