import { useRouter } from 'expo-router';
import { Check, ChevronRight, Flame, Plus, Target } from 'lucide-react-native';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';
import { AppProgressBar, AppText } from '@/components/ui';
import { useLookups } from '@/features/data/lookups';
import { usePremiumGate } from '@/features/premium/gate';
import { maybeAskForReview } from '@/features/review/prompt';
import type { GoalView } from '@/services/api/contracts';
import { useTheme } from '@/theme/ThemeProvider';
import { formatDuration } from '@/utils/format';
import type { GoalProgress } from './progress';
import { useGoalProgress, useGoals } from './repository';

/** What a goal counts: all time, a category or a project. */
export function useGoalScope() {
  const { t } = useTranslation();
  const lookups = useLookups();
  const theme = useTheme();
  return (goal: GoalView) => {
    const project = goal.data.projectId ? lookups.projects.get(goal.data.projectId) : undefined;
    const category = goal.data.categoryId ? lookups.categories.get(goal.data.categoryId) : undefined;
    const entity = project ?? category;
    return {
      label: entity?.data.name ?? t('goals.allTime'),
      color: goal.data.color ? theme.entityColor(goal.data.color) : entity ? theme.entityColor(entity.data.color) : theme.colors.primary,
    };
  };
}

export function GoalCard({ goal, progress, onPress }: { goal: GoalView; progress: GoalProgress | undefined; onPress?: () => void }) {
  const { t } = useTranslation();
  const { colors, radius } = useTheme();
  const scopeOf = useGoalScope();
  const scope = scopeOf(goal);
  const done = progress?.current.seconds ?? 0;
  const target = goal.data.targetMinutes * 60;
  const met = !!progress?.current.met;
  const streakKey = goal.data.period === 'Daily' ? 'goals.streakDays' : 'goals.streakWeeks';
  return (
    <Pressable onPress={onPress} disabled={!onPress} accessibilityRole={onPress ? 'button' : undefined}
      accessibilityLabel={t('goals.summaryA11y', { title: goal.data.title, done: formatDuration(done), target: formatDuration(target) })}
      style={({ pressed }) => ({ padding: 14, gap: 10, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border,
        backgroundColor: pressed ? colors.surfacePressed : colors.surface })}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <View style={{ width: 34, height: 34, borderRadius: 11, backgroundColor: met ? colors.successSoft : colors.surfaceSecondary, alignItems: 'center', justifyContent: 'center' }}>
          {met ? <Check size={18} color={colors.success} strokeWidth={2.6} /> : <Target size={18} color={scope.color} />}
        </View>
        <View style={{ flex: 1, gap: 1 }}>
          <AppText variant="headline" numberOfLines={1}>{goal.data.title}</AppText>
          <AppText variant="caption" tone="secondary" numberOfLines={1}>
            {scope.label} · {formatDuration(target, { compact: true })} {t(`goals.perPeriod.${goal.data.period}`)}
          </AppText>
        </View>
        {progress && progress.streak > 0 ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 999, backgroundColor: colors.warningSoft }}
            accessibilityLabel={t(streakKey, { count: progress.streak })}>
            <Flame size={14} color={colors.warning} fill={colors.warning} />
            <AppText variant="footnote" weight="bold" color={colors.warning} tabular>{progress.streak}</AppText>
          </View>
        ) : null}
      </View>
      <AppProgressBar progress={progress?.ratio ?? 0} color={met ? colors.success : scope.color} height={8} />
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <AppText variant="footnote" weight="semibold" tabular style={{ flex: 1 }}>
          {t('goals.progress', { done: formatDuration(done, { compact: true }), target: formatDuration(target, { compact: true }) })}
        </AppText>
        <AppText variant="footnote" tone={met ? 'success' : 'tertiary'}>
          {met ? t('goals.met') : t('goals.remaining', { time: formatDuration(Math.max(0, target - done), { compact: true }) })}
        </AppText>
      </View>
      {progress ? <HistoryDots history={progress.history} color={scope.color} /> : null}
    </Pressable>
  );
}

/** One dot per recent period: filled when the goal was reached, partly tinted by how close it came. */
function HistoryDots({ history, color }: { history: GoalProgress['history']; color: string }) {
  const { colors } = useTheme();
  return (
    <View style={{ flexDirection: 'row', gap: 6 }} importantForAccessibility="no-hide-descendants">
      {history.map((period, index) => (
        <View key={period.key} style={{
          flex: 1, height: 6, borderRadius: 3,
          backgroundColor: period.met ? color : period.seconds > 0 ? colors.borderStrong : colors.surfaceSecondary,
          opacity: index === history.length - 1 && !period.met ? 0.6 : 1,
        }} />
      ))}
    </View>
  );
}

/**
 * Goals on Today and Insights: up to `limit` goals with their progress, or an invitation to set one.
 * `hideWhenEmpty` keeps Today clean for people who don't use goals.
 */
export function GoalsSummary({ limit = 3, hideWhenEmpty = false }: { limit?: number; hideWhenEmpty?: boolean }) {
  const { t } = useTranslation();
  const router = useRouter();
  const { colors, radius } = useTheme();
  const goals = useGoals();
  const progress = useGoalProgress(goals.data);
  const gate = usePremiumGate();
  const list = goals.data ?? [];
  // A reached goal or a growing streak is a good moment to ask for a rating (rules in review/policy.ts).
  const values = [...progress.values()];
  const goalMet = values.some(item => item.current.met);
  const streak = Math.max(0, ...values.map(item => item.streak));
  useEffect(() => {
    if (!goalMet && streak === 0) return;
    const timer = setTimeout(() => { void maybeAskForReview({ goalMet, streak }); }, 1500);
    return () => clearTimeout(timer);
  }, [goalMet, streak]);
  if (goals.isPending || (hideWhenEmpty && !list.length)) return null;
  return (
    <View style={{ gap: 10 }}>
      <Pressable accessibilityRole="button" onPress={() => router.push('/goals')} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        <AppText variant="headline" style={{ flex: 1 }}>{t('goals.title')}</AppText>
        {list.length ? <AppText variant="footnote" tone="accent">{t('goals.seeAll')}</AppText> : null}
        {list.length ? <ChevronRight size={16} color={colors.primary} /> : null}
      </Pressable>
      {list.length ? list.slice(0, limit).map(goal => (
        <GoalCard key={goal.id} goal={goal} progress={progress.get(goal.id)} onPress={() => router.push({ pathname: '/goals/edit', params: { id: goal.id } })} />
      )) : (
        <Pressable accessibilityRole="button" onPress={() => { if (gate({ resource: 'goals', count: 0 })) router.push('/goals/edit'); }}
          style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: radius.lg, borderWidth: 1,
            borderStyle: 'dashed', borderColor: colors.borderStrong, backgroundColor: pressed ? colors.surfacePressed : 'transparent' })}>
          <Plus size={18} color={colors.primary} />
          <View style={{ flex: 1 }}>
            <AppText weight="semibold" tone="accent">{t('goals.add')}</AppText>
            <AppText variant="footnote" tone="secondary">{t('goals.hint')}</AppText>
          </View>
        </Pressable>
      )}
    </View>
  );
}
