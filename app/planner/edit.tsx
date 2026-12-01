import { useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Play, Trash2 } from 'lucide-react-native';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import {
  AppBanner, AppButton, AppColorPicker, AppDateTimeField, AppDurationPicker, AppInput, AppScreen, AppSelect, AppSwitch, AppText,
  AppTextArea, confirmAction, InlineError, SkeletonList,
} from '@/components/ui';
import { useCategories, useProjects } from '@/features/data/hooks';
import { deletePlannerItem, savePlannerItem, usePlannerItem, type PlannerInput, type PlannerItem } from '@/features/planner/repository';
import { useStartTimer } from '@/features/timer/components';
import { useTheme } from '@/theme/ThemeProvider';
import { dayKey, fromDayKey } from '@/utils/dates';
import { formatMinuteOfDay } from '@/utils/format';
import { haptics } from '@/utils/haptics';

export default function EditPlannerItem() {
  const { t } = useTranslation();
  const params = useLocalSearchParams<{ id?: string; date?: string; minute?: string }>();
  const existing = usePlannerItem(params.id);
  if (params.id && !existing.data) {
    return <AppScreen back="close" title={t('planner.edit')}>{existing.isPending ? <SkeletonList /> : <AppText tone="secondary">{t('errors.not_found')}</AppText>}</AppScreen>;
  }
  return <PlannerForm key={existing.data?.id ?? 'new'} item={existing.data ?? undefined} date={params.date} minute={params.minute} />;
}

function PlannerForm({ item, date, minute }: { item?: PlannerItem; date?: string; minute?: string }) {
  const { t } = useTranslation();
  const router = useRouter();
  const theme = useTheme();
  const client = useQueryClient();
  const projects = useProjects();
  const categories = useCategories();
  const start = useStartTimer();
  const params = { id: item?.id };
  const [form, setForm] = useState<PlannerInput>(() => item ?? {
    title: '', notes: null, date: date ?? dayKey(new Date()),
    startMinute: Math.min(1425, Math.max(0, Number(minute ?? 540) || 540)), durationMinutes: 60,
    color: 'blue', projectId: null, categoryId: null, completed: false,
  });
  const [titleError, setTitleError] = useState<string>();
  const [error, setError] = useState<unknown>(null);
  const [saving, setSaving] = useState(false);
  const set = (patch: Partial<PlannerInput>) => setForm(current => ({ ...current, ...patch }));

  const startDate = fromDayKey(form.date);
  const startTime = new Date(startDate.getFullYear(), startDate.getMonth(), startDate.getDate(), Math.floor(form.startMinute / 60), form.startMinute % 60);
  const endMinute = form.startMinute + form.durationMinutes;

  const save = async () => {
    if (!form.title.trim()) { setTitleError(t('validation.required')); return; }
    setSaving(true);
    try {
      await savePlannerItem(form, params.id);
      await client.invalidateQueries({ queryKey: ['planner'] });
      haptics.success();
      router.back();
    } catch (err) { setError(err); } finally { setSaving(false); }
  };

  return (
    <AppScreen back="close" title={params.id ? t('planner.edit') : t('planner.add')}
      footer={<AppButton label={t('common.save')} size="lg" loading={saving} onPress={save} fullWidth />}>
      <AppInput label={t('fields.title')} value={form.title} onChangeText={title => { set({ title }); setTitleError(undefined); }} maxLength={120} error={titleError} autoFocus={!params.id} />
      <View style={{ flexDirection: 'row', gap: 12 }}>
        <AppDateTimeField label={t('fields.date')} mode="date" value={startDate} onChange={date => set({ date: dayKey(date) })} />
        <AppDateTimeField label={t('fields.start')} mode="time" value={startTime}
          onChange={time => set({ startMinute: Math.round((time.getHours() * 60 + time.getMinutes()) / 5) * 5 % 1440 })} />
      </View>
      <AppDurationPicker label={t('fields.duration')} value={form.durationMinutes * 60} allowClear={false} max={24 * 3600}
        onChange={seconds => set({ durationMinutes: Math.max(15, Math.round((seconds ?? 900) / 60)) })} />
      <AppText variant="footnote" tone="secondary">
        {t('planner.range', { from: formatMinuteOfDay(form.startMinute), to: formatMinuteOfDay(endMinute % 1440) })}{endMinute > 1440 ? ` · ${t('planner.endsNextDay')}` : ''}
      </AppText>
      <AppSelect label={t('fields.project')} value={form.projectId} noneLabel={t('fields.noProject')} searchable onChange={projectId => {
        const project = projects.data?.find(item => item.id === projectId);
        set({ projectId, color: project?.data.color ?? form.color });
      }} options={(projects.data ?? []).filter(item => !item.isArchived || item.id === form.projectId).map(item => ({ value: item.id, label: item.data.name, color: theme.entityColor(item.data.color) }))} />
      <AppSelect label={t('fields.category')} value={form.categoryId} noneLabel={t('fields.noCategory')} onChange={categoryId => set({ categoryId })}
        options={(categories.data ?? []).filter(item => !item.data.isArchived || item.id === form.categoryId).map(item => ({ value: item.id, label: item.data.name, color: theme.entityColor(item.data.color) }))} />
      <AppColorPicker label={t('fields.color')} value={form.color} onChange={color => set({ color })} />
      <AppTextArea label={t('fields.notes')} value={form.notes ?? ''} onChangeText={notes => set({ notes })} maxLength={2000} />
      {params.id ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <AppText>{t('planner.completed')}</AppText>
          <AppSwitch label={t('planner.completed')} value={!!form.completed} onValueChange={completed => set({ completed })} />
        </View>
      ) : null}
      <AppBanner message={t('planner.localOnly')} />
      <InlineError error={error} />
      {params.id ? (
        <View style={{ gap: 10 }}>
          <AppButton label={t('planner.startTimer')} icon={Play} variant="tinted" onPress={() => {
            void start({ description: form.title.trim() || null, projectId: form.projectId, categoryId: form.categoryId }).then(ok => { if (ok) router.back(); });
          }} />
          <AppButton label={t('planner.delete')} icon={Trash2} variant="destructive" onPress={() => confirmAction({
            title: t('planner.deleteTitle'), message: form.title, confirmLabel: t('common.delete'), cancelLabel: t('common.cancel'),
            onConfirm: () => {
              void deletePlannerItem(params.id!).then(() => client.invalidateQueries({ queryKey: ['planner'] })).then(() => router.back(), setError);
            },
          })} />
        </View>
      ) : null}
    </AppScreen>
  );
}
