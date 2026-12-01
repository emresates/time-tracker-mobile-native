import { useRouter } from 'expo-router';
import { FolderPlus, Plus, Tags } from 'lucide-react-native';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import {
  AppButton, AppEmptyState, AppErrorState, AppIconButton, AppListGroup, AppScreen, AppSearchBar, AppSegmentedControl, SkeletonList,
} from '@/components/ui';
import { TourHint } from '@/features/help/components';
import { SpotlightTarget } from '@/features/help/spotlight';
import { ProjectRow } from '@/features/projects/ProjectRow';
import { emptyStats, useProjectStats } from '@/features/projects/stats';
import { OfflineBanner } from '@/features/synchronization/SyncIndicator';
import type { ProjectStatus } from '@/services/api/contracts';

type Filter = 'active' | 'completed' | 'archived';
const matches: Record<Filter, ProjectStatus[]> = { active: ['Active', 'OnHold'], completed: ['Completed'], archived: ['Archived'] };

export default function ProjectsScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const { projects, stats } = useProjectStats();
  const [filter, setFilter] = useState<Filter>('active');
  const [search, setSearch] = useState('');
  const needle = search.trim().toLocaleLowerCase();
  const list = (projects.data ?? []).filter(project =>
    matches[filter].includes(project.data.status ?? 'Active') && (!needle || project.data.name.toLocaleLowerCase().includes(needle)));

  return (
    <AppScreen back="back" title={t('projects.title')}
      headerRight={(
        <>
          <AppIconButton icon={Tags} label={t('categories.title')} onPress={() => router.push('/categories')} />
          <SpotlightTarget id="projects.add"><AppIconButton icon={Plus} label={t('projects.new')} onPress={() => router.push('/projects/edit')} /></SpotlightTarget>
        </>
      )}>
      <OfflineBanner />
      <TourHint step="project" />
      <AppSegmentedControl value={filter} onChange={setFilter} options={[
        { value: 'active', label: t('projects.filters.active') },
        { value: 'completed', label: t('projects.filters.completed') },
        { value: 'archived', label: t('projects.filters.archived') },
      ]} />
      {(projects.data?.length ?? 0) > 6 ? <AppSearchBar value={search} onChangeText={setSearch} placeholder={t('projects.search')} /> : null}
      {projects.isPending ? <SkeletonList /> : projects.isError ? <AppErrorState error={projects.error} onRetry={() => void projects.refetch()} /> : list.length === 0 ? (
        // "No projects yet" only when there are none at all; a search or filter with no match says so and offers to clear it.
        needle ? (
          <AppEmptyState icon={FolderPlus} title={t('common.noMatches')} message={t('common.noMatchesBody')}
            action={<AppButton label={t('common.clearSearch')} variant="secondary" onPress={() => setSearch('')} />} />
        ) : (
          <AppEmptyState icon={FolderPlus} title={t(filter === 'active' && !(projects.data ?? []).length ? 'projects.emptyTitle' : 'projects.emptyFilteredTitle')}
            message={filter === 'active' && !(projects.data ?? []).length ? t('projects.emptyBody') : undefined}
            action={filter === 'active' ? <AppButton label={t('projects.new')} icon={Plus} onPress={() => router.push('/projects/edit')} /> : undefined} />
        )
      ) : (
        <View>
          <AppListGroup>
            {list.map(project => <ProjectRow key={project.id} project={project} stats={stats.get(project.id) ?? emptyStats} />)}
          </AppListGroup>
        </View>
      )}
    </AppScreen>
  );
}
