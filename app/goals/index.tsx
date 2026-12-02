import { useRouter } from 'expo-router';
import { Flame, Plus, Target } from 'lucide-react-native';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { AppButton, AppEmptyState, AppIconButton, AppScreen, AppText, SkeletonList } from '@/components/ui';
import { GoalCard } from '@/features/goals/components';
import { useGoalProgress, useGoals } from '@/features/goals/repository';
import { LimitNote } from '@/features/premium/components';
import { FREE_LIMITS } from '@/features/premium/plan';
import { usePremiumGate } from '@/features/premium/gate';
import { useTheme } from '@/theme/ThemeProvider';

export default function GoalsScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const { colors } = useTheme();
  const goals = useGoals();
  const progress = useGoalProgress(goals.data);
  const gate = usePremiumGate();
  const list = goals.data ?? [];
  const add = () => { if (gate({ resource: 'goals', count: list.length })) router.push('/goals/edit'); };
  const best = Math.max(0, ...[...progress.values()].map(item => item.best));

  return (
    <AppScreen back="back" title={t('goals.title')}
      headerRight={<AppIconButton icon={Plus} label={t('goals.add')} onPress={add} />}>
      {goals.isPending ? <SkeletonList /> : !list.length ? (
        <AppEmptyState icon={Target} title={t('goals.empty')} message={t('goals.emptyBody')}
          action={<AppButton label={t('goals.add')} icon={Plus} onPress={add} />} />
      ) : (
        <>
          {best > 0 ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Flame size={16} color={colors.warning} fill={colors.warning} />
              <AppText variant="footnote" tone="secondary">{t('goals.best', { count: best })}</AppText>
            </View>
          ) : null}
          {list.map(goal => (
            <GoalCard key={goal.id} goal={goal} progress={progress.get(goal.id)} onPress={() => router.push({ pathname: '/goals/edit', params: { id: goal.id } })} />
          ))}
          <LimitNote used={list.length} limit={FREE_LIMITS.goals} feature="goals" />
        </>
      )}
    </AppScreen>
  );
}
