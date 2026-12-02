import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { Wallet } from 'lucide-react-native';
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { AppButton, AppListGroup, AppText, ColorDot, ScreenSection, StatCard, StatRow } from '@/components/ui';
import type { ReportQuery } from '@/features/analytics/report';
import { useLookups } from '@/features/data/lookups';
import { useSession } from '@/services/api/session';
import { listEntities } from '@/services/database/entities';
import { useTheme } from '@/theme/ThemeProvider';
import { formatDuration, formatMoney } from '@/utils/format';
import { computeEarnings } from './earnings';

/** All local entries, refreshed with every local change (the "derived" key). */
function useAllEntries() {
  const owner = useSession(state => state.ownerId);
  return useQuery({
    queryKey: ['local', 'derived', 'entries', owner], enabled: !!owner,
    queryFn: () => listEntities(owner!, 'TimeEntry'),
  });
}

/** Earnings in a range (advanced analytics): totals per currency and a row per paid project. */
export function EarningsSection({ from, to, timeZone, filters }: {
  from: string; to: string; timeZone: string; filters: Pick<ReportQuery, 'projectIds' | 'categoryIds' | 'tags'>;
}) {
  const { t } = useTranslation();
  const router = useRouter();
  const theme = useTheme();
  const lookups = useLookups();
  const entries = useAllEntries();
  const projects = useMemo(() => [...lookups.projects.values()].map(project => ({
    id: project.id, hourlyRate: project.data.hourlyRate, currency: project.data.currency,
  })), [lookups.projects]);
  const earnings = useMemo(() => computeEarnings(entries.data ?? [], projects, { from, to, timeZone }, filters),
    [entries.data, projects, from, to, timeZone, filters]);
  const hasRates = projects.some(project => (project.hourlyRate ?? 0) > 0);

  return (
    <ScreenSection title={t('earnings.title')}>
      {!hasRates ? (
        <View style={{ gap: 8, alignItems: 'flex-start' }}>
          <AppText variant="footnote" tone="secondary">{t('earnings.noneBody')}</AppText>
          <AppButton label={t('projects.title')} icon={Wallet} size="sm" variant="secondary" onPress={() => router.push('/projects')} />
        </View>
      ) : (
        <>
          <StatRow>
            {(earnings.totals.length ? earnings.totals : [{ currency: projects.find(item => item.currency)?.currency ?? 'TRY', amount: 0, seconds: 0 }])
              .slice(0, 2).map(total => (
                <StatCard key={total.currency} label={t('earnings.total')} value={formatMoney(total.amount, total.currency)}
                  detail={formatDuration(total.seconds, { compact: true })} />
              ))}
          </StatRow>
          {earnings.rows.length ? (
            <AppListGroup>
              {earnings.rows.map(row => {
                const project = lookups.projects.get(row.projectId);
                return (
                  <View key={row.projectId} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, paddingVertical: 12 }}
                    accessible accessibilityLabel={`${project?.data.name ?? ''}: ${formatMoney(row.amount, row.currency)}`}>
                    <ColorDot color={theme.entityColor(project?.data.color)} />
                    <View style={{ flex: 1 }}>
                      <AppText numberOfLines={1}>{project?.data.name ?? '—'}</AppText>
                      <AppText variant="caption" tone="tertiary" tabular>
                        {t('earnings.row', { hours: formatDuration(row.seconds, { compact: true }), rate: formatMoney(row.rate, row.currency) })}
                      </AppText>
                    </View>
                    <AppText weight="semibold" tabular>{formatMoney(row.amount, row.currency)}</AppText>
                  </View>
                );
              })}
            </AppListGroup>
          ) : null}
        </>
      )}
    </ScreenSection>
  );
}
