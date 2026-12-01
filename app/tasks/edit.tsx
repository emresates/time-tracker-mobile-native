import { useLocalSearchParams, useRouter } from 'expo-router';
import { Trash2 } from 'lucide-react-native';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import {
  AppButton, AppDateTimeField, AppDurationPicker, AppInput, AppScreen, AppSegmentedControl, AppSelect, AppText, AppTextArea,
  confirmAction, InlineError, showToast, SkeletonList,
} from '@/components/ui';
import { useEntity, useProjects, useTasks } from '@/features/data/hooks';
import { deleteTask, saveTask } from '@/features/data/service';
import { NotFoundState } from '@/features/forms/NotFound';
import { useDiscardGuard } from '@/features/forms/useDiscardGuard';
import { priorities, taskStatuses, type Task, type TaskInput } from '@/services/api/contracts';
import { useTheme } from '@/theme/ThemeProvider';
import { dayKey, fromDayKey } from '@/utils/dates';
import { errorMessage } from '@/utils/errors';
import { haptics } from '@/utils/haptics';

export default function EditTask() {
  const { t } = useTranslation();
  const params = useLocalSearchParams<{ id?: string; projectId?: string; parentId?: string }>();
  const existing = useEntity('ProjectTask', params.id);
  if (params.id && !existing.data) {
    return <AppScreen back="close" title={t('tasks.edit')}>{existing.isPending ? <SkeletonList /> : <NotFoundState />}</AppScreen>;
  }
  return <TaskForm key={existing.data?.id ?? 'new'} task={existing.data ?? undefined} projectId={params.projectId} parentId={params.parentId} />;
}

function TaskForm({ task, projectId, parentId }: { task?: Task; projectId?: string; parentId?: string }) {
  const { t } = useTranslation();
  const router = useRouter();
  const theme = useTheme();
  const projects = useProjects();
  const tasks = useTasks();
  const [form, setForm] = useState<TaskInput>(() => task?.data ?? {
    title: '', projectId: projectId ?? '', parentTaskId: parentId ?? null, status: 'Pending', priority: 'Normal',
  });
  const [error, setError] = useState<unknown>(null);
  const [fieldError, setFieldError] = useState<{ title?: string; project?: string }>({});
  const [saving, setSaving] = useState(false);

  const set = (patch: Partial<TaskInput>) => setForm(current => ({ ...current, ...patch }));
  const [initial] = useState(() => JSON.stringify(form));
  const { allowLeave } = useDiscardGuard(JSON.stringify(form) !== initial);
  const dueBeforeStart = !!(form.startDate && form.dueDate && form.dueDate < form.startDate);

  // A task's parent must be in the same project and must not be the task itself or one of its descendants.
  const parentOptions = useMemo(() => {
    const all = tasks.data ?? [];
    const blocked = new Set<string>(task ? [task.id] : []);
    let grew = true;
    while (grew) {
      grew = false;
      for (const item of all) if (item.data.parentTaskId && blocked.has(item.data.parentTaskId) && !blocked.has(item.id)) { blocked.add(item.id); grew = true; }
    }
    return all.filter(item => item.data.projectId === form.projectId && !blocked.has(item.id)).map(item => ({ value: item.id, label: item.data.title }));
  }, [tasks.data, task, form.projectId]);

  const save = async () => {
    const errors = { title: form.title.trim() ? undefined : t('validation.required'), project: form.projectId ? undefined : t('validation.required') };
    setFieldError(errors);
    if (errors.title || errors.project || dueBeforeStart) return;
    setSaving(true);
    try {
      const siblings = (tasks.data ?? []).filter(item => item.data.projectId === form.projectId && (item.data.parentTaskId ?? null) === (form.parentTaskId ?? null));
      await saveTask(task ? form : { ...form, sortOrder: siblings.length }, task);
      haptics.success();
      allowLeave();
      router.back();
    } catch (err) {
      setError(err);
    } finally {
      setSaving(false);
    }
  };

  return (
    <AppScreen back="close" title={task ? t('tasks.edit') : t('tasks.new')}
      footer={<AppButton label={t('common.save')} size="lg" loading={saving} onPress={save} fullWidth />}>
      <AppInput label={t('fields.title')} value={form.title} onChangeText={title => { set({ title }); setFieldError(current => ({ ...current, title: undefined })); }} maxLength={200} error={fieldError.title} autoFocus={!task} />
      <AppSelect label={t('fields.project')} value={form.projectId || null} disabled={!!task} searchable
        onChange={projectId => set({ projectId: projectId ?? '', parentTaskId: null })}
        placeholder={t('tasks.chooseProject')}
        options={(projects.data ?? []).filter(project => !project.isArchived || project.id === form.projectId)
          .map(project => ({ value: project.id, label: project.data.name, color: theme.entityColor(project.data.color) }))} />
      {fieldError.project ? <AppText variant="footnote" tone="error">{fieldError.project}</AppText> : null}
      {task ? <AppText variant="caption" tone="tertiary">{t('tasks.projectFixed')}</AppText> : null}
      {form.projectId ? (
        <AppSelect label={t('fields.parentTask')} value={form.parentTaskId ?? null} noneLabel={t('fields.noParent')} options={parentOptions} searchable
          onChange={parentTaskId => set({ parentTaskId })} />
      ) : null}
      <AppTextArea label={t('fields.description')} value={form.description ?? ''} onChangeText={description => set({ description })} maxLength={4000} />
      <AppSelect label={t('fields.status')} value={form.status ?? 'Pending'} onChange={status => set({ status: status ?? 'Pending' })}
        options={taskStatuses.map(status => ({ value: status, label: t(`tasks.statuses.${status}`) }))} />
      <View style={{ gap: 6 }}>
        <AppText variant="footnote" weight="semibold" tone="secondary">{t('fields.priority')}</AppText>
        <AppSegmentedControl value={form.priority ?? 'Normal'} onChange={priority => set({ priority })}
          options={priorities.map(priority => ({ value: priority, label: t(`priorities.${priority}`) }))} />
      </View>
      <AppDurationPicker label={t('fields.estimate')} value={form.estimatedDurationSeconds ?? null} onChange={estimatedDurationSeconds => set({ estimatedDurationSeconds })} />
      <View style={{ flexDirection: 'row', gap: 12 }}>
        <AppDateTimeField label={t('fields.startDate')} mode="date" value={form.startDate ? fromDayKey(form.startDate) : null}
          placeholder={t('common.notSet')} onChange={date => set({ startDate: dayKey(date) })} onClear={() => set({ startDate: null })} />
        <AppDateTimeField label={t('fields.dueDate')} mode="date" value={form.dueDate ? fromDayKey(form.dueDate) : null}
          placeholder={t('common.notSet')} onChange={date => set({ dueDate: dayKey(date) })} onClear={() => set({ dueDate: null })}
          error={dueBeforeStart ? t('validation.dueBeforeStart') : undefined} />
      </View>
      <InlineError error={error} />
      {task ? (
        <AppButton label={t('tasks.delete')} icon={Trash2} variant="destructive" onPress={() => confirmAction({
          title: t('tasks.deleteTitle'), message: task.data.title, confirmLabel: t('common.delete'), cancelLabel: t('common.cancel'),
          onConfirm: () => { deleteTask(task).then(() => { allowLeave(); router.back(); }, err => showToast(errorMessage(err, t), { tone: 'error' })); },
        })} />
      ) : null}
    </AppScreen>
  );
}
