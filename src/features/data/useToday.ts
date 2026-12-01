import { startOfDay } from 'date-fns';
import { useEffect, useState } from 'react';
import { AppState } from 'react-native';

/** The start of today, updated at midnight and when the app returns to the foreground on a new day. */
export function useToday() {
  const [today, setToday] = useState(() => startOfDay(new Date()));
  useEffect(() => {
    const refresh = () => setToday(current => {
      const now = startOfDay(new Date());
      return now.getTime() === current.getTime() ? current : now;
    });
    const msToMidnight = startOfDay(new Date(today.getTime() + 36 * 3600_000)).getTime() - Date.now();
    const timer = setTimeout(refresh, Math.max(1000, msToMidnight + 500));
    const subscription = AppState.addEventListener('change', state => { if (state === 'active') refresh(); });
    return () => { clearTimeout(timer); subscription.remove(); };
  }, [today]);
  return today;
}
