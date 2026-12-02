import { useLocalSearchParams, useRouter } from 'expo-router';
import { Trash2 } from 'lucide-react-native';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import {
  AppButton, AppColorPicker, AppDurationPicker, AppInput, AppScreen, AppSegmentedControl, AppSelect, AppText, confirmAction, InlineError,
  showToast, SkeletonList,
} from '@/components/ui';
import { useCategories, useEntity, useProjects } from '@/features/data/hooks';
import { NotFoundState } from '@/features/forms/NotFound';
import { useDiscardGuard } from '@/features/forms/useDiscardGuard';
import { maxTargetMinutes } from '@/features/goals/progress';
import { deleteGoal, saveGoal, useGoals } from '@/features/goals/repository';
import { LimitReachedScreen } from '@/features/premium/components';
import { FREE_LIMITS } from '@/features/premium/plan';
import { usePremium } from '@/features/premium/state';
import type { GoalInput, GoalPeriod, GoalView } from '@/services/api/contracts';
import { useTheme } from '@/theme/ThemeProvider';
import { errorMessage } from '@/utils/errors';
import { haptics } from '@/utils/haptics';

type Scope = 'all' | 'category' | 'project';

export default function EditGoal() {
  const { t } = useTranslation();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const existing = useEntity('Goal', id);
  const goals = useGoals();
  const premium = usePremium();
  if (!id && !premium && goals.data && goals.data.length >= FREE_LIMITS.goals) {
    return <LimitReachedScreen title={t('goals.new')} resource="goals" />;
  }
  if (id && !existing.data) {
    return <AppScreen back="close" title={t('goals.edit')}>{existing.isPending ? <SkeletonList /> : <NotFoundState />}</AppScreen>;
  }
  return <GoalForm key={existing.data?.id ?? 'new'} goal={existing.data ?? undefined} />;
}

function GoalForm({ goal }: { goal?: GoalView }) {
  const { t } = useTranslation();
  const router = useRouter();
  const theme = useTheme();
  const categories = useCategories();
  const projects = useProjects();
  const [form, setForm] = useState<GoalInput>(() => goal?.data ?? {
    title: '', period: 'Daily', targetMinutes: 60, categoryId: null, projectId: null, color: null, isArchived: false,
  });
  const [scope, setScope] = useState<Scope>(() => (goal?.data.projectId ? 'project' : goal?.data.categoryId ? 'category' : 'all'));
  const [titleError, setTitleError] = useState<string>();
  const [scopeError, setScopeError] = useState<string>();
  const [error, setError] = useState<unknown>(null);
  const [saving, setSaving] = useState(false);
  const set = (patch: Partial<GoalInput>) => setForm(current => ({ ...current, ...patch }));
  const [initial] = useState(() => JSON.stringify(form));
  const { allowLeave } = useDiscardGuard(JSON.stringify(form) !== initial);

  const changePeriod = (period: GoalPeriod) => set({ period, targetMinutes: Math.min(form.targetMinutes, maxTargetMinutes(period)) });
  const changeScope = (next: Scope) => {
    setScope(next);
    setScopeError(undefined);
    set({ categoryId: next === 'category' ? form.categoryId : null, projectId: next === 'project' ? form.projectId : null });
  };

  const save = async () => {
    if (!form.title.trim()) { setTitleError(t('goals.titleRequired')); return; }
    if ((scope === 'category' && !form.categoryId) || (scope === 'project' && !form.projectId)) { setScopeError(t('goals.scopeRequired')); return; }
    setSaving(true);
    try {
      await saveGoal(form, goal);
      haptics.success();
      showToast(t('goals.saved'), { tone: 'success' });
      allowLeave();
      router.back();
    } catch (err) {
      setError(err);
    } finally {
      setSaving(false);
    }
  };

  return (
    <AppScreen back="close" title={goal ? t('goals.edit') : t('goals.new')}
      footer={<AppButton label={t('goals.save')} size="lg" loading={saving} onPress={() => void save()} fullWidth />}>
      <AppInput label={t('goals.name')} value={form.title} placeholder={t('goals.namePlaceholder')} maxLength={80} autoFocus={!goal}
        onChangeText={title => { set({ title }); setTitleError(undefined); }} error={titleError} />
      <View style={{ gap: 6 }}>
        <AppText variant="footnote" weight="semibold" tone="secondary">{t('goals.period')}</AppText>
        <AppSegmentedControl<GoalPeriod> value={form.period} onChange={changePeriod}
          options={[{ value: 'Daily', label: t('goals.periods.Daily') }, { value: 'Weekly', label: t('goals.periods.Weekly') }]} />
      </View>
      <AppDurationPicker label={t('goals.target')} value={form.targetMinutes * 60} allowClear={false}
        step={form.period === 'Daily' ? 15 * 60 : 30 * 60} max={maxTargetMinutes(form.period) * 60}
        onChange={seconds => set({ targetMinutes: Math.max(1, Math.round((seconds ?? 0) / 60)) })} />
      <View style={{ gap: 6 }}>
        <AppText variant="footnote" weight="semibold" tone="secondary">{t('goals.scope')}</AppText>
        <AppSegmentedControl<Scope> value={scope} onChange={changeScope} options={[
          { value: 'all', label: t('goals.scopes.all') }, { value: 'category', label: t('goals.scopes.category') },
          { value: 'project', label: t('goals.scopes.project') },
        ]} />
      </View>
      {scope === 'category' ? (
        <AppSelect label={t('goals.pickCategory')} value={form.categoryId} searchable
          onChange={categoryId => { set({ categoryId }); setScopeError(undefined); }}
          options={(categories.data ?? []).filter(item => !item.data.isArchived || item.id === form.categoryId)
            .map(item => ({ value: item.id, label: item.data.name, color: theme.entityColor(item.data.color) }))} />
      ) : null}
      {scope === 'project' ? (
        <AppSelect label={t('goals.pickProject')} value={form.projectId} searchable
          onChange={projectId => { set({ projectId }); setScopeError(undefined); }}
          options={(projects.data ?? []).filter(item => !item.isArchived || item.id === form.projectId)
            .map(item => ({ value: item.id, label: item.data.name, color: theme.entityColor(item.data.color) }))} />
      ) : null}
      {scopeError ? <AppText variant="footnote" tone="error">{scopeError}</AppText> : null}
      <AppColorPicker label={t('goals.color')} value={form.color} onChange={color => set({ color })} />
      <InlineError error={error} />
      {goal ? (
        <AppButton label={t('goals.delete')} icon={Trash2} variant="destructive" onPress={() => confirmAction({
          title: t('goals.deleteTitle'), message: t('goals.deleteBody'), confirmLabel: t('common.delete'), cancelLabel: t('common.cancel'),
          onConfirm: () => {
            deleteGoal(goal).then(() => {
              allowLeave();
              showToast(t('goals.deleted'));
              router.back();
            }, err => showToast(errorMessage(err, t), { tone: 'error' }));
          },
        })} />
      ) : null}
    </AppScreen>
  );
}
