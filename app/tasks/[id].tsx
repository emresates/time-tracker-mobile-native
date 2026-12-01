import { useLocalSearchParams, useRouter } from 'expo-router';
import { Clock, ListChecks, Pencil, Play, Plus } from 'lucide-react-native';
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import {
  AppBadge, AppButton, AppCheckbox, AppEmptyState, AppIconButton, AppListGroup, AppListItem, AppProgressBar, AppScreen, AppText,
  ScreenSection, showToast, SkeletonList, StatCard, StatRow,
} from '@/components/ui';
import { useEntity, useTasks, useTimeEntries } from '@/features/data/hooks';
import { useLookups } from '@/features/data/lookups';
import { toggleTask } from '@/features/data/service';
import { TaskRow } from '@/features/tasks/TaskRow';
import { EntryRow } from '@/features/time-tracking/EntryRow';
import { useStartTimer } from '@/features/timer/components';
import { useTheme } from '@/theme/ThemeProvider';
import { fromDayKey } from '@/utils/dates';
import { useLeaveWhenDeleted } from '@/features/forms/useLeaveWhenDeleted';
import { errorMessage } from '@/utils/errors';
import { formatDate, formatDuration } from '@/utils/format';
import { haptics } from '@/utils/haptics';

export default function TaskDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t } = useTranslation();
  const router = useRouter();
  const theme = useTheme();
  const task = useEntity('ProjectTask', id);
  const tasks = useTasks();
  const entries = useTimeEntries({ taskId: id });
  const lookups = useLookups();
  const start = useStartTimer();
  const taskEntries = useMemo(() => entries.data ?? [], [entries.data]);
  const subtasks = useMemo(() => (tasks.data ?? []).filter(item => item.data.parentTaskId === id), [tasks.data, id]);

  const data = task.data;
  useLeaveWhenDeleted(data, task.isPending);
  if (!data) return <AppScreen back="back" title={t('tasks.title')}>{task.isPending ? <SkeletonList /> : <AppEmptyState icon={ListChecks} title={t('errors.not_found')} />}</AppScreen>;

  const project = lookups.projects.get(data.data.projectId);
  const parent = data.data.parentTaskId ? lookups.tasks.get(data.data.parentTaskId) : undefined;
  const color = theme.entityColor(project?.data.color);
  const tracked = taskEntries.reduce((sum, entry) => sum + entry.durationSeconds, 0);
  const estimate = data.data.estimatedDurationSeconds ?? null;
  const done = data.data.status === 'Completed';

  return (
    <AppScreen back="back" title={t('tasks.title')}
      headerRight={<AppIconButton icon={Pencil} label={t('common.edit')} onPress={() => router.push({ pathname: '/tasks/edit', params: { id: data.id } })} />}
      footer={!done && !project?.isArchived ? (
        <AppButton label={t('timer.start')} icon={Play} size="lg" fullWidth onPress={() => { void start({ projectId: data.data.projectId, projectTaskId: data.id }); }} />
      ) : undefined}>
      <View style={{ flexDirection: 'row', gap: 14, alignItems: 'flex-start' }}>
        <View style={{ paddingTop: 4 }}>
          <AppCheckbox checked={done} color={color} size={28} label={done ? t('tasks.reopen') : t('tasks.complete')}
            onPress={() => toggleTask(data).then(status => { if (status === 'Completed') haptics.success(); }, error => showToast(errorMessage(error, t), { tone: 'error' }))} />
        </View>
        <View style={{ flex: 1, gap: 6 }}>
          <AppText variant="title" strike={done}>{data.data.title}</AppText>
          <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
            <AppBadge label={t(`tasks.statuses.${data.data.status ?? 'Pending'}`)} tone={done ? 'success' : data.data.status === 'InProgress' ? 'accent' : 'neutral'} />
            <AppBadge label={t(`priorities.${data.data.priority ?? 'Normal'}`)} tone={data.data.priority === 'Urgent' ? 'error' : data.data.priority === 'High' ? 'warning' : 'neutral'} />
          </View>
        </View>
      </View>
      <AppListGroup>
        {project ? <AppListItem title={t('fields.project')} value={project.data.name} onPress={() => router.push({ pathname: '/projects/[id]', params: { id: project.id } })} /> : null}
        {parent ? <AppListItem title={t('fields.parentTask')} value={parent.data.title} onPress={() => router.push({ pathname: '/tasks/[id]', params: { id: parent.id } })} /> : null}
        {data.data.startDate ? <AppListItem title={t('fields.startDate')} value={formatDate(fromDayKey(data.data.startDate), 'medium')} /> : null}
        {data.data.dueDate ? <AppListItem title={t('fields.dueDate')} value={formatDate(fromDayKey(data.data.dueDate), 'medium')} /> : null}
        {data.completedAt ? <AppListItem title={t('tasks.completedAt')} value={formatDate(data.completedAt, 'medium')} /> : null}
      </AppListGroup>
      <StatRow>
        <StatCard label={t('projects.tracked')} value={formatDuration(tracked, { compact: true })} />
        <StatCard label={t('fields.estimate')} value={estimate ? formatDuration(estimate, { compact: true }) : '—'} />
      </StatRow>
      {estimate ? (
        <AppProgressBar progress={tracked / estimate} color={tracked > estimate ? theme.colors.error : color} height={8} label={t('projects.estimateVsActual')} />
      ) : null}
      {data.data.description ? <ScreenSection title={t('fields.description')}><AppText tone="secondary">{data.data.description}</AppText></ScreenSection> : null}
      <ScreenSection title={t('tasks.subtasks')} action={(
        <AppIconButton icon={Plus} label={t('tasks.addSubtask')} variant="tinted" size={18}
          onPress={() => router.push({ pathname: '/tasks/edit', params: { projectId: data.data.projectId, parentId: data.id } })} />
      )}>
        {subtasks.length ? (
          <AppListGroup>{subtasks.map(item => <TaskRow key={item.id} task={item} color={color} />)}</AppListGroup>
        ) : <AppText variant="footnote" tone="secondary">{t('tasks.noSubtasks')}</AppText>}
      </ScreenSection>
      <ScreenSection title={t('entries.title')}>
        {taskEntries.length ? (
          <AppListGroup>{taskEntries.slice(0, 20).map(entry => <EntryRow key={entry.id} entry={entry} lookups={lookups} />)}</AppListGroup>
        ) : <AppEmptyState compact icon={Clock} title={t('tasks.noEntries')} />}
      </ScreenSection>
    </AppScreen>
  );
}
