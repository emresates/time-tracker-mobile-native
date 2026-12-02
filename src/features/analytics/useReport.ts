import { useQuery } from '@tanstack/react-query';
import { usePremium } from '@/features/premium/state';
import { analyticsApi } from '@/services/api';
import { useSession } from '@/services/api/session';
import { listEntities } from '@/services/database/entities';
import { useNetwork } from '@/services/network';
import { useSync } from '@/services/sync/engine';
import { buildReport, type AnalyticsReport, type ReportQuery } from './report';

export type ReportSource = 'server' | 'device';

/**
 * The advanced analytics report. Online with nothing waiting to sync, the server's report is shown (computed from the
 * account's full data); otherwise the same report is computed on the device from the local copy, which also covers
 * the moment before the server answers and any server error.
 */
export function useAnalyticsReport(query: ReportQuery): { report: AnalyticsReport | undefined; source: ReportSource; loading: boolean } {
  const owner = useSession(state => state.ownerId);
  const online = useNetwork(state => state.online);
  const pending = useSync(state => state.pending);
  const local = useQuery({
    // "derived" keys refresh whenever entries or pomodoro sessions change locally.
    queryKey: ['local', 'derived', 'report', owner, query], enabled: !!owner,
    queryFn: async () => {
      const [entries, sessions] = await Promise.all([listEntities(owner!, 'TimeEntry'), listEntities(owner!, 'PomodoroSession')]);
      return buildReport(entries, sessions.map(session => session.data), query);
    },
  });
  // The server's report is a Premium endpoint; the free plan's 7-day summary is always computed on the device.
  const premium = usePremium();
  const serverAllowed = premium && !!owner && online === true && pending === 0;
  const server = useQuery({
    queryKey: ['analytics', owner, query], enabled: serverAllowed, retry: false, staleTime: 60_000,
    queryFn: ({ signal }) => analyticsApi.report(query, signal),
  });
  const fromServer = serverAllowed && !!server.data && !server.isError;
  return { report: fromServer ? server.data : local.data, source: fromServer ? 'server' : 'device', loading: !local.data && !server.data };
}
