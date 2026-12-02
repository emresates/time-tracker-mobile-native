import { useQuery } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { ArrowDown, ArrowUp, Clock, ListChecks, Pencil, Play, Plus } from 'lucide-react-native';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import {
  AppBadge, AppButton, AppChip, AppEmptyState, AppIconButton, AppInput, AppListGroup, AppListItem, AppProgressBar, AppScreen,
  AppSegmentedControl, AppText, EntityIcon, ScreenSection, showToast, SkeletonList, StatCard, StatRow,
} from '@/components/ui';
import { useEntity, useTasks, useTimeEntries, useTrackedTotals } from '@/features/data/hooks';
import { useLookups } from '@/features/data/lookups';
import { usePremium } from '@/features/premium/state';
import { reorderTasks, saveTask } from '@/features/data/service';
import { TaskRow } from '@/features/tasks/TaskRow';
import { flattenTasks } from '@/features/tasks/tree';
import { EntryRow } from '@/features/time-tracking/EntryRow';
import { useStartTimer } from '@/features/timer/components';
import { projectsApi } from '@/services/api';
import type { Task } from '@/services/api/contracts';
import { useNetwork } from '@/services/network';
import { useTheme } from '@/theme/ThemeProvider';
import { useLeaveWhenDeleted } from '@/features/forms/useLeaveWhenDeleted';
import { errorMessage } from '@/utils/errors';
import { formatDate, formatDuration, formatMoney, formatPercent } from '@/utils/format';
import { fromDayKey } from '@/utils/dates';

type Tab = 'overview' | 'tasks' | 'entries';

export default function ProjectDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t } = useTranslation();
  const router = useRouter();
  const theme = useTheme();
  const project = useEntity('Project', id);
  const tasks = useTasks();
  const entries = useTimeEntries({ projectId: id });
  const taskTotals = useTrackedTotals('task');
  const lookups = useLookups();
  const start = useStartTimer();
  const online = useNetwork(state => state.online);
  const [tab, setTab] = useState<Tab>('tasks');
  const [title, setTitle] = useState('');
  const [showDone, setShowDone] = useState(false);
  const [reordering, setReordering] = useState(false);
  const premium = usePremium();

  // Server-calculated summary when reachable; local figures are the offline fallback.
  const summary = useQuery({
    queryKey: ['projectSummary', id], enabled: !!id && online !== false && !project.data?.localPending,
    queryFn: ({ signal }) => projectsApi.summary(id, signal),
  });

  const projectTasks = useMemo(() => (tasks.data ?? []).filter(task => task.data.projectId === id), [tasks.data, id]);
  const projectEntries = useMemo(() => entries.data ?? [], [entries.data]);
  const taskSeconds = taskTotals.data ?? new Map<string, number>();
  const nodes = useMemo(() => flattenTasks(projectTasks, task => !showDone && (task.data.status === 'Completed' || task.data.status === 'Cancelled')),
    [projectTasks, showDone]);

  const data = project.data;
  useLeaveWhenDeleted(data, project.isPending);
  if (!data) {
    return <AppScreen back="back" title={t('projects.title')}>{project.isPending ? <SkeletonList /> : <AppEmptyState icon={ListChecks} title={t('errors.not_found')} />}</AppScreen>;
  }

  const color = theme.entityColor(data.data.color);
  const live = projectTasks.filter(task => task.data.status !== 'Cancelled');
  const done = live.filter(task => task.data.status === 'Completed').length;
  const tracked = summary.data?.durationSeconds ?? projectEntries.reduce((sum, entry) => sum + entry.durationSeconds, 0);
  const progress = summary.data ? summary.data.progressPercent / 100 : live.length ? done / live.length : 0;
  const estimate = data.data.estimatedDurationSeconds ?? null;
  const category = data.data.categoryId ? lookups.categories.get(data.data.categoryId) : undefined;
  const completedCount = projectTasks.length - live.length + done;

  const addTask = async () => {
    const value = title.trim();
    if (!value) return;
    setTitle('');
    try {
      const siblings = projectTasks.filter(task => !task.data.parentTaskId);
      await saveTask({ title: value, projectId: data.id, sortOrder: siblings.length });
    } catch (error) {
      showToast(errorMessage(error, t), { tone: 'error' });
    }
  };

  const move = (index: number, delta: number, siblings: Task[]) => {
    const next = [...siblings];
    const [item] = next.splice(index, 1);
    next.splice(index + delta, 0, item);
    reorderTasks(next).catch(error => showToast(errorMessage(error, t), { tone: 'error' }));
  };

  return (
    <AppScreen back="back" title={data.data.name}
      headerRight={(
        <>
          {!data.isArchived ? <AppIconButton icon={Play} label={t('projects.startTimer', { name: data.data.name })} onPress={() => { void start({ projectId: data.id }); }} /> : null}
          <AppIconButton icon={Pencil} label={t('common.edit')} onPress={() => router.push({ pathname: '/projects/edit', params: { id: data.id } })} />
        </>
      )}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <View style={{ width: 44, height: 44, borderRadius: 12, backgroundColor: color + '22', alignItems: 'center', justifyContent: 'center' }}>
          <EntityIcon name={data.data.icon} size={22} color={color} />
        </View>
        <View style={{ flex: 1, gap: 4 }}>
          <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
            <AppBadge label={t(`projects.statuses.${data.data.status ?? 'Active'}`)} tone={data.data.status === 'Completed' ? 'success' : 'neutral'} />
            <AppBadge label={t(`priorities.${data.data.priority ?? 'Normal'}`)} tone={data.data.priority === 'Urgent' ? 'error' : data.data.priority === 'High' ? 'warning' : 'neutral'} />
            {category ? <AppBadge label={category.data.name} tone="accent" /> : null}
          </View>
          {data.data.dueDate ? <AppText variant="footnote" tone="secondary">{t('projects.dueOn', { date: formatDate(fromDayKey(data.data.dueDate), 'medium') })}</AppText> : null}
        </View>
      </View>
      <AppSegmentedControl value={tab} onChange={setTab} options={[
        { value: 'overview', label: t('projects.tabs.overview') },
        { value: 'tasks', label: t('projects.tabs.tasks') },
        { value: 'entries', label: t('projects.tabs.entries') },
      ]} />

      {tab === 'overview' ? (
        <View style={{ gap: 20 }}>
          <StatRow>
            <StatCard label={t('projects.tracked')} value={formatDuration(tracked, { compact: true })} />
            <StatCard label={t('projects.progress')} value={formatPercent(progress)} detail={t('projects.tasksProgress', { done, total: live.length })} />
          </StatRow>
          {premium && data.data.hourlyRate && data.data.currency ? (
            <StatRow>
              <StatCard label={t('earnings.projectEarned')} value={formatMoney(Math.round(tracked / 3600 * data.data.hourlyRate * 100) / 100, data.data.currency)}
                detail={t('earnings.perHour', { rate: formatMoney(data.data.hourlyRate, data.data.currency) })} />
            </StatRow>
          ) : null}
          <AppProgressBar progress={progress} color={color} label={t('projects.progress')} />
          {estimate ? (
            <ScreenSection title={t('projects.estimateVsActual')}>
              <View style={{ gap: 6 }}>
                <AppProgressBar progress={tracked / estimate} color={tracked > estimate ? theme.colors.error : color} height={10} label={t('projects.estimateVsActual')} />
                <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                  <AppText variant="footnote" tone="secondary">{t('projects.actual', { value: formatDuration(tracked) })}</AppText>
                  <AppText variant="footnote" tone="secondary">{t('projects.estimate', { value: formatDuration(estimate) })}</AppText>
                </View>
                <AppText variant="footnote" tone={tracked > estimate ? 'error' : 'success'} weight="semibold">
                  {tracked > estimate ? t('projects.overBy', { value: formatDuration(tracked - estimate) }) : t('projects.leftOf', { value: formatDuration(estimate - tracked) })}
                </AppText>
              </View>
            </ScreenSection>
          ) : null}
          {data.data.description ? <ScreenSection title={t('fields.description')}><AppText tone="secondary">{data.data.description}</AppText></ScreenSection> : null}
          <AppText variant="caption" tone="tertiary">{summary.data ? t('projects.serverSummary') : t('projects.localSummary')}</AppText>
        </View>
      ) : null}

      {tab === 'tasks' ? (
        <View style={{ gap: 12 }}>
          {!data.isArchived ? (
            <AppInput placeholder={t('tasks.quickAdd')} value={title} onChangeText={setTitle} onSubmitEditing={addTask} returnKeyType="done"
              submitBehavior="submit" maxLength={200}
              trailing={<AppIconButton icon={Plus} label={t('tasks.add')} size={20} variant="tinted" disabled={!title.trim()} onPress={addTask} />} />
          ) : null}
          <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
            <AppChip label={t('tasks.showCompleted', { count: completedCount })} selected={showDone} onPress={() => setShowDone(!showDone)} />
            {projectTasks.length > 1 ? <AppChip label={t('tasks.reorder')} selected={reordering} onPress={() => setReordering(!reordering)} /> : null}
            <AppChip label={t('tasks.detailed')} onPress={() => router.push({ pathname: '/tasks/edit', params: { projectId: data.id } })} />
          </View>
          {tasks.isPending ? <SkeletonList /> : nodes.length === 0 ? (
            <AppEmptyState compact icon={ListChecks} title={t('tasks.emptyTitle')} message={t('tasks.emptyBody')} />
          ) : (
            <AppListGroup>
              {nodes.map(node => (
                <View key={node.task.id} style={{ flexDirection: 'row', alignItems: 'center' }}>
                  <View style={{ flex: 1 }}>
                    <TaskRow task={node.task} depth={node.depth} color={color} trackedSeconds={taskSeconds.get(node.task.id)} />
                  </View>
                  {reordering ? (
                    <View style={{ flexDirection: 'row' }}>
                      <AppIconButton icon={ArrowUp} label={t('tasks.moveUp')} size={17} disabled={node.siblings.indexOf(node.task) === 0}
                        onPress={() => move(node.siblings.indexOf(node.task), -1, node.siblings)} />
                      <AppIconButton icon={ArrowDown} label={t('tasks.moveDown')} size={17} disabled={node.siblings.indexOf(node.task) === node.siblings.length - 1}
                        onPress={() => move(node.siblings.indexOf(node.task), 1, node.siblings)} />
                    </View>
                  ) : null}
                </View>
              ))}
            </AppListGroup>
          )}
        </View>
      ) : null}

      {tab === 'entries' ? (
        projectEntries.length === 0 ? (
          <AppEmptyState compact icon={Clock} title={t('entries.emptyTitle')} message={t('projects.noEntries')}
            action={<AppButton label={t('timer.start')} icon={Play} onPress={() => { void start({ projectId: data.id }); }} />} />
        ) : (
          <AppListGroup footer={projectEntries.length > 30 ? t('projects.entriesLimited') : undefined}>
            {projectEntries.slice(0, 30).map(entry => <EntryRow key={entry.id} entry={entry} lookups={lookups} />)}
          </AppListGroup>
        )
      ) : null}
      {tab === 'entries' && projectEntries.length > 30 ? (
        <AppListGroup><AppListItem title={t('entries.title')} onPress={() => router.push('/entries')} /></AppListGroup>
      ) : null}
    </AppScreen>
  );
}
