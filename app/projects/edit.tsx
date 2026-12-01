import { useLocalSearchParams, useRouter } from 'expo-router';
import { Archive, ArchiveRestore, Trash2 } from 'lucide-react-native';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import {
  AppButton, AppColorPicker, AppDateTimeField, AppDurationPicker, AppIconPicker, AppInput, AppScreen, AppSegmentedControl, AppSelect,
  AppText, AppTextArea, confirmAction, InlineError, showToast, SkeletonList,
} from '@/components/ui';
import { useCategories, useEntity } from '@/features/data/hooks';
import { deleteProject, saveProject } from '@/features/data/service';
import { NotFoundState } from '@/features/forms/NotFound';
import { useDiscardGuard } from '@/features/forms/useDiscardGuard';
import { priorities, projectStatuses, type Project, type ProjectInput } from '@/services/api/contracts';
import { useTheme } from '@/theme/ThemeProvider';
import { dayKey, fromDayKey } from '@/utils/dates';
import { errorMessage } from '@/utils/errors';
import { haptics } from '@/utils/haptics';

export default function EditProject() {
  const { t } = useTranslation();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const existing = useEntity('Project', id);
  if (id && !existing.data) {
    return <AppScreen back="close" title={t('projects.edit')}>{existing.isPending ? <SkeletonList /> : <NotFoundState />}</AppScreen>;
  }
  return <ProjectForm key={existing.data?.id ?? 'new'} project={existing.data ?? undefined} />;
}

function ProjectForm({ project }: { project?: Project }) {
  const { t } = useTranslation();
  const router = useRouter();
  const theme = useTheme();
  const categories = useCategories();
  const [form, setForm] = useState<ProjectInput>(() => project?.data ?? { name: '', status: 'Active', priority: 'Normal', color: 'blue', icon: 'folder' });
  const [error, setError] = useState<unknown>(null);
  const [nameError, setNameError] = useState<string | undefined>();
  const [saving, setSaving] = useState(false);

  const set = (patch: Partial<ProjectInput>) => setForm(current => ({ ...current, ...patch }));
  const [initial] = useState(() => JSON.stringify(form));
  const { allowLeave } = useDiscardGuard(JSON.stringify(form) !== initial);
  const dueBeforeStart = !!(form.startDate && form.dueDate && form.dueDate < form.startDate);
  const save = async () => {
    if (!form.name.trim()) { setNameError(t('validation.required')); return; }
    if (dueBeforeStart) return; // Shown on the due date field.
    setSaving(true);
    try {
      const savedId = await saveProject(form, project);
      haptics.success();
      allowLeave();
      if (project) router.back(); else router.replace({ pathname: '/projects/[id]', params: { id: savedId } });
    } catch (err) {
      setError(err);
    } finally {
      setSaving(false);
    }
  };

  const color = theme.entityColor(form.color);
  return (
    <AppScreen back="close" title={project ? t('projects.edit') : t('projects.new')}
      footer={<AppButton label={t('common.save')} size="lg" loading={saving} onPress={save} fullWidth />}>
      <AppInput label={t('fields.name')} value={form.name} onChangeText={name => { set({ name }); setNameError(undefined); }} maxLength={120} error={nameError} autoFocus={!project} />
      <AppTextArea label={t('fields.description')} value={form.description ?? ''} onChangeText={description => set({ description })} maxLength={4000} />
      <AppSelect label={t('fields.category')} value={form.categoryId ?? null} noneLabel={t('fields.noCategory')} onChange={categoryId => set({ categoryId })}
        options={(categories.data ?? []).filter(item => !item.data.isArchived || item.id === form.categoryId)
          .map(item => ({ value: item.id, label: item.data.name, color: theme.entityColor(item.data.color) }))} />
      <AppColorPicker label={t('fields.color')} value={form.color ?? null} onChange={value => set({ color: value })} />
      <AppIconPicker label={t('fields.icon')} value={form.icon ?? null} onChange={icon => set({ icon })} color={color} />
      <AppSelect label={t('fields.status')} value={form.status ?? 'Active'} onChange={status => set({ status: status ?? 'Active' })}
        options={projectStatuses.map(status => ({ value: status, label: t(`projects.statuses.${status}`) }))} />
      <View style={{ gap: 6 }}>
        <AppText variant="footnote" weight="semibold" tone="secondary">{t('fields.priority')}</AppText>
        <AppSegmentedControl value={form.priority ?? 'Normal'} onChange={priority => set({ priority })}
          options={priorities.map(priority => ({ value: priority, label: t(`priorities.${priority}`) }))} />
      </View>
      <AppDurationPicker label={t('fields.estimate')} value={form.estimatedDurationSeconds ?? null} step={3600} max={10_000 * 3600}
        onChange={estimatedDurationSeconds => set({ estimatedDurationSeconds })} />
      <View style={{ flexDirection: 'row', gap: 12 }}>
        <AppDateTimeField label={t('fields.startDate')} mode="date" value={form.startDate ? fromDayKey(form.startDate) : null}
          placeholder={t('common.notSet')} onChange={date => set({ startDate: dayKey(date) })} onClear={() => set({ startDate: null })} />
        <AppDateTimeField label={t('fields.dueDate')} mode="date" value={form.dueDate ? fromDayKey(form.dueDate) : null}
          placeholder={t('common.notSet')} onChange={date => set({ dueDate: dayKey(date) })} onClear={() => set({ dueDate: null })}
          error={dueBeforeStart ? t('validation.dueBeforeStart') : undefined} />
      </View>
      <InlineError error={error} />
      {project ? (
        <View style={{ gap: 10 }}>
          <AppButton label={project.isArchived ? t('projects.unarchive') : t('projects.archive')} icon={project.isArchived ? ArchiveRestore : Archive}
            variant="secondary" onPress={async () => {
              try {
                await saveProject({ ...project.data, status: project.isArchived ? 'Active' : 'Archived' }, project);
                allowLeave();
                router.back();
              } catch (err) { setError(err); }
            }} />
          <AppButton label={t('projects.delete')} icon={Trash2} variant="destructive" onPress={() => confirmAction({
            title: t('projects.deleteTitle'), message: t('projects.deleteMessage'), confirmLabel: t('common.delete'), cancelLabel: t('common.cancel'),
            onConfirm: () => { deleteProject(project).then(() => { allowLeave(); router.back(); }, err => showToast(errorMessage(err, t), { tone: 'error' })); },
          })} />
        </View>
      ) : null}
    </AppScreen>
  );
}
