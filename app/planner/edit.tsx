import { useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Play, Repeat, Trash2 } from 'lucide-react-native';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, View } from 'react-native';
import {
  AppButton, AppColorPicker, AppDateTimeField, AppDurationPicker, AppInput, AppScreen, AppSelect, AppSwitch, AppText,
  AppTextArea, InlineError, showToast, SkeletonList,
} from '@/components/ui';
import { deleteWithUndo } from '@/features/data/undo';
import { NotFoundState } from '@/features/forms/NotFound';
import { useDiscardGuard } from '@/features/forms/useDiscardGuard';
import { useCategories, useProjects } from '@/features/data/hooks';
import { useWeekStart } from '@/features/data/lookups';
import { normalizeRule, type RecurrenceRule } from '@/features/planner/recurrence';
import { RecurrenceSection } from '@/features/planner/RecurrenceSection';
import {
  deletePlannerItem, restoreOccurrence, savePlannerItem, usePlannerItem, type EditScope, type PlannerInput, type PlannerItem,
} from '@/features/planner/repository';
import { useStartTimer } from '@/features/timer/components';
import { useTheme } from '@/theme/ThemeProvider';
import { dayKey, fromDayKey } from '@/utils/dates';
import { errorMessage } from '@/utils/errors';
import { formatDate, formatMinuteOfDay } from '@/utils/format';
import { haptics } from '@/utils/haptics';

export default function EditPlannerItem() {
  const { t } = useTranslation();
  // `title` and `duration` prefill a new item (e.g. copied from a calendar event).
  const params = useLocalSearchParams<{ id?: string; date?: string; minute?: string; title?: string; duration?: string }>();
  const existing = usePlannerItem(params.id);
  if (params.id && !existing.data) {
    return <AppScreen back="close" title={t('planner.edit')}>{existing.isPending ? <SkeletonList /> : <NotFoundState />}</AppScreen>;
  }
  return <PlannerForm key={existing.data?.id ?? 'new'} item={existing.data ?? undefined} date={params.date} minute={params.minute} title={params.title} duration={params.duration} />;
}

const sameRule = (a: RecurrenceRule | null, b: RecurrenceRule | null, startDate: string) =>
  JSON.stringify(a ? normalizeRule(a, startDate) : null) === JSON.stringify(b ? normalizeRule(b, startDate) : null);

/** Asks which occurrences a change applies to, like calendar apps do. Resolves null when cancelled. */
type ScopeLabels = { message: string; this: string; following: string; all: string; cancel: string };

function askScope(labels: ScopeLabels, title: string, allowThis: boolean) {
  return new Promise<EditScope | null>(resolve => {
    Alert.alert(title, labels.message, [
      ...(allowThis ? [{ text: labels.this, onPress: () => resolve('this' as const) }] : []),
      { text: labels.following, onPress: () => resolve('following') },
      { text: labels.all, onPress: () => resolve('all') },
      { text: labels.cancel, style: 'cancel', onPress: () => resolve(null) },
    ]);
  });
}

/** A numeric route parameter, or `fallback` when it is missing or not a number. */
function numberParam(value: string | undefined, fallback: number) {
  const parsed = value == null || value.trim() === '' ? NaN : Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function PlannerForm({ item, date, minute, title, duration }: { item?: PlannerItem; date?: string; minute?: string; title?: string; duration?: string }) {
  const { t } = useTranslation();
  const router = useRouter();
  const theme = useTheme();
  const client = useQueryClient();
  const projects = useProjects();
  const categories = useCategories();
  const weekStartsOn = useWeekStart();
  const start = useStartTimer();
  const [form, setForm] = useState<PlannerInput>(() => item ?? {
    title: title ?? '', notes: null, date: date ?? dayKey(new Date()),
    // Midnight is minute 0: only a missing or invalid value falls back to 09:00 (`|| 540` turned 00:00 into 09:00).
    startMinute: Math.min(1425, Math.max(0, numberParam(minute, 540))),
    durationMinutes: Math.min(24 * 60, Math.max(15, Math.round(numberParam(duration, 60) / 15) * 15)),
    color: 'blue', projectId: null, categoryId: null, completed: false,
  });
  const [rule, setRule] = useState<RecurrenceRule | null>(item?.rule ?? null);
  const [titleError, setTitleError] = useState<string>();
  const [error, setError] = useState<unknown>(null);
  const [saving, setSaving] = useState(false);
  const set = (patch: Partial<PlannerInput>) => setForm(current => ({ ...current, ...patch }));
  const [initial] = useState(() => JSON.stringify({ form, rule }));
  const { allowLeave } = useDiscardGuard(JSON.stringify({ form, rule }) !== initial);
  const recurring = !!item?.seriesId;
  const scopeLabels: ScopeLabels = {
    message: t('recurrence.scopeMessage'), this: t('recurrence.scopes.this'), following: t('recurrence.scopes.following'),
    all: t('recurrence.scopes.all'), cancel: t('common.cancel'),
  };

  const startDate = fromDayKey(form.date);
  const startTime = new Date(startDate.getFullYear(), startDate.getMonth(), startDate.getDate(), Math.floor(form.startMinute / 60), form.startMinute % 60);
  const endMinute = form.startMinute + form.durationMinutes;

  const done = async () => {
    allowLeave();
    await client.invalidateQueries({ queryKey: ['planner'] });
    router.back();
  };

  const save = async () => {
    if (!form.title.trim()) { setTitleError(t('validation.required')); return; }
    let scope: EditScope = 'all';
    if (recurring) {
      // A different rule cannot apply to a single date, so "only this" is offered only for content/time changes.
      const choice = await askScope(scopeLabels, t('recurrence.saveTitle'), sameRule(rule, item?.rule ?? null, form.date));
      if (!choice) return;
      scope = choice;
    }
    setSaving(true);
    try {
      await savePlannerItem(form, rule, item, scope);
      haptics.success();
      await done();
    } catch (err) { setError(err); } finally { setSaving(false); }
  };

  // A one-off block or a single occurrence is deleted at once with Undo in a toast; whole or partial series still ask.
  const remove = async () => {
    if (!item) return;
    try {
      if (!recurring) {
        await deleteWithUndo('PlannerItem', item.id, {
          t, message: t('planner.deleted'),
          recreate: view => savePlannerItem({ ...view.data, completed: view.data.completed }, null),
        });
        await done();
        return;
      }
      const scope = await askScope(scopeLabels, t('recurrence.deleteTitle'), true);
      if (!scope) return;
      await deletePlannerItem(item, scope);
      await done();
      if (scope === 'this') {
        showToast(t('planner.deleted'), {
          action: { label: t('common.undo'), onPress: () => { restoreOccurrence(item).catch(err => showToast(errorMessage(err, t), { tone: 'error' })); } },
        });
      }
    } catch (err) { setError(err); }
  };

  return (
    <AppScreen back="close" title={item ? t('planner.edit') : t('planner.add')}
      footer={<AppButton label={t('common.save')} size="lg" loading={saving} onPress={() => void save()} fullWidth />}>
      <AppInput label={t('fields.title')} value={form.title} onChangeText={title => { set({ title }); setTitleError(undefined); }} maxLength={120} error={titleError} autoFocus={!item} />
      {recurring ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Repeat size={15} color={theme.colors.primary} />
          <AppText variant="footnote" tone="secondary">{t('recurrence.occurrenceOf', { date: formatDate(startDate, 'long') })}</AppText>
        </View>
      ) : null}
      <View style={{ flexDirection: 'row', gap: 12 }}>
        {recurring ? null : <AppDateTimeField label={t('fields.date')} mode="date" value={startDate} onChange={next => set({ date: dayKey(next) })} />}
        <AppDateTimeField label={t('fields.start')} mode="time" value={startTime}
          onChange={time => set({ startMinute: Math.round((time.getHours() * 60 + time.getMinutes()) / 5) * 5 % 1440 })} />
      </View>
      <AppDurationPicker label={t('fields.duration')} value={form.durationMinutes * 60} allowClear={false} max={24 * 3600}
        onChange={seconds => set({ durationMinutes: Math.max(15, Math.round((seconds ?? 900) / 60)) })} />
      <AppText variant="footnote" tone="secondary">
        {t('planner.range', { from: formatMinuteOfDay(form.startMinute), to: formatMinuteOfDay(endMinute % 1440) })}{endMinute > 1440 ? ` · ${t('planner.endsNextDay')}` : ''}
      </AppText>
      <RecurrenceSection rule={rule} onChange={setRule} startDate={form.date} startMinute={form.startMinute}
        durationMinutes={form.durationMinutes} weekStartsOn={weekStartsOn} />
      <AppSelect label={t('fields.project')} value={form.projectId} noneLabel={t('fields.noProject')} searchable onChange={projectId => {
        const project = projects.data?.find(entry => entry.id === projectId);
        set({ projectId, color: project?.data.color ?? form.color });
      }} options={(projects.data ?? []).filter(entry => !entry.isArchived || entry.id === form.projectId).map(entry => ({ value: entry.id, label: entry.data.name, color: theme.entityColor(entry.data.color) }))} />
      <AppSelect label={t('fields.category')} value={form.categoryId} noneLabel={t('fields.noCategory')} onChange={categoryId => set({ categoryId })}
        options={(categories.data ?? []).filter(entry => !entry.data.isArchived || entry.id === form.categoryId).map(entry => ({ value: entry.id, label: entry.data.name, color: theme.entityColor(entry.data.color) }))} />
      <AppColorPicker label={t('fields.color')} value={form.color} onChange={color => set({ color })} />
      <AppTextArea label={t('fields.notes')} value={form.notes ?? ''} onChangeText={notes => set({ notes })} maxLength={2000} />
      {item ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <AppText>{recurring ? t('recurrence.completedThisDay') : t('planner.completed')}</AppText>
          <AppSwitch label={t('planner.completed')} value={!!form.completed} onValueChange={completed => set({ completed })} />
        </View>
      ) : null}
      <InlineError error={error} />
      {item ? (
        <View style={{ gap: 10 }}>
          <AppButton label={t('planner.startTimer')} icon={Play} variant="tinted" onPress={() => {
            void start({ description: form.title.trim() || null, projectId: form.projectId, categoryId: form.categoryId }).then(ok => { if (ok) router.back(); });
          }} />
          <AppButton label={t('planner.delete')} icon={Trash2} variant="destructive" onPress={() => void remove()} />
        </View>
      ) : null}
    </AppScreen>
  );
}
