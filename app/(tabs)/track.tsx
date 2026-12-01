import { addDays, startOfDay } from 'date-fns';
import { totalIn } from '@/features/analytics/metrics';
import { useRouter } from 'expo-router';
import { Clock, FolderPlus, History, Plus, Tags } from 'lucide-react-native';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  AppButton, AppEmptyState, AppIconButton, AppListGroup, AppListItem, AppScreen, AppText, ScreenSection, SkeletonList,
} from '@/components/ui';
import { useTimeEntries } from '@/features/data/hooks';
import { useLookups } from '@/features/data/lookups';
import { ProjectRow } from '@/features/projects/ProjectRow';
import { emptyStats, useProjectStats } from '@/features/projects/stats';
import { OfflineBanner, SyncIndicator } from '@/features/synchronization/SyncIndicator';
import { EntryRow } from '@/features/time-tracking/EntryRow';
import { TimerCard } from '@/features/timer/TimerCard';
import { synchronize } from '@/services/sync/engine';
import { formatDuration } from '@/utils/format';

export default function Track() {
  const { t } = useTranslation();
  const router = useRouter();
  const lookups = useLookups();
  const { projects, stats } = useProjectStats();
  const [today] = useState(() => startOfDay(new Date()));
  const recent = useTimeEntries({ limit: 8 });
  const todayEntries = useTimeEntries({ from: today, until: addDays(today, 1) });
  const [refreshing, setRefreshing] = useState(false);
  const active = useMemo(() => (projects.data ?? []).filter(project => project.data.status === 'Active' || project.data.status === 'OnHold')
    .sort((a, b) => (stats.get(b.id)?.tracked ?? 0) - (stats.get(a.id)?.tracked ?? 0)).slice(0, 5), [projects.data, stats]);
  const todaySeconds = totalIn(todayEntries.data ?? [], today, addDays(today, 1));

  return (
    <AppScreen large title={t('tabs.track')} headerLeft={<SyncIndicator />}
      headerRight={<AppIconButton icon={Plus} label={t('entries.add')} onPress={() => router.push('/entries/edit')} />}
      onRefresh={async () => { setRefreshing(true); await synchronize({ force: true }).finally(() => setRefreshing(false)); }}
      refreshing={refreshing}>
      <OfflineBanner />
      <TimerCard />

      <ScreenSection title={t('track.projects')} action={(
        <AppText variant="footnote" tone="accent" weight="semibold" accessibilityRole="link" onPress={() => router.push('/projects')}>{t('common.seeAll')}</AppText>
      )}>
        {projects.isPending ? <SkeletonList rows={3} /> : active.length === 0 ? (
          <AppEmptyState compact icon={FolderPlus} title={t('projects.emptyTitle')} message={t('projects.emptyBody')}
            action={<AppButton label={t('projects.new')} icon={Plus} size="sm" onPress={() => router.push('/projects/edit')} />} />
        ) : (
          <AppListGroup>{active.map(project => <ProjectRow key={project.id} project={project} stats={stats.get(project.id) ?? emptyStats} />)}</AppListGroup>
        )}
      </ScreenSection>

      <ScreenSection title={t('track.recent')} action={(
        <AppText variant="footnote" tone="tertiary" tabular>{t('track.todayTotal', { value: formatDuration(todaySeconds, { compact: true }) })}</AppText>
      )}>
        {recent.isPending ? <SkeletonList rows={3} /> : (recent.data ?? []).length === 0 ? (
          <AppEmptyState compact icon={Clock} title={t('entries.emptyTitle')} message={t('entries.emptyBody')} />
        ) : (
          <AppListGroup>{(recent.data ?? []).slice(0, 8).map(entry => <EntryRow key={entry.id} entry={entry} lookups={lookups} />)}</AppListGroup>
        )}
      </ScreenSection>

      <AppListGroup>
        <AppListItem icon={History} title={t('entries.title')} subtitle={t('track.historyHint')} onPress={() => router.push('/entries')} />
        <AppListItem icon={Tags} title={t('categories.title')} subtitle={t('track.categoriesHint')} onPress={() => router.push('/categories')} />
      </AppListGroup>
    </AppScreen>
  );
}
