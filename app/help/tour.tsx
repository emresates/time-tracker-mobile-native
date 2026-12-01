import { useRouter, type Href } from 'expo-router';
import { Check, PartyPopper } from 'lucide-react-native';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { AppButton, AppProgressBar, AppScreen, AppText } from '@/components/ui';
import { helpContent } from '@/features/help/articles';
import { markTourStep, restartTour, setActiveTourStep, setTourDismissed, tourTargets, useTour, useTourProgress, type TourStepId } from '@/features/help/tour';
import { useTheme } from '@/theme/ThemeProvider';

/** Tabs are switched to, other screens are opened on top. */
const tabTargets = new Set<TourStepId>(['plan', 'insights']);

/** Interactive getting started checklist: each step opens the real screen with a hint and ticks itself off. */
export default function Tour() {
  const { t, i18n } = useTranslation();
  const router = useRouter();
  const { colors, radius } = useTheme();
  const progress = useTourProgress();
  const dismissed = useTour(state => state.dismissed);
  const [widgetHelp, setWidgetHelp] = useState(false);
  const widgetSteps = helpContent(i18n.language).articles.find(article => article.id === 'widgets')?.sections[0]?.steps ?? [];

  const show = (step: TourStepId) => {
    if (step === 'widget') { setWidgetHelp(open => !open); return; }
    setActiveTourStep(step);
    const href = tourTargets[step] as Href;
    if (tabTargets.has(step)) router.navigate(href); else router.push(href);
  };

  return (
    <AppScreen back="back" title={t('help.tour.title')}>
      <View style={{ gap: 10 }}>
        <AppText tone="secondary">{t('help.tour.subtitle')}</AppText>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <View style={{ flex: 1 }}><AppProgressBar progress={progress.total ? progress.done / progress.total : 0} label={t('help.tour.title')} /></View>
          <AppText variant="footnote" weight="semibold" tabular>{t('help.tour.progress', { done: progress.done, total: progress.total })}</AppText>
        </View>
      </View>

      {progress.complete ? (
        <View style={{ flexDirection: 'row', gap: 12, padding: 14, borderRadius: radius.md, backgroundColor: colors.primarySoft }}>
          <PartyPopper size={22} color={colors.primary} />
          <View style={{ flex: 1, gap: 2 }}>
            <AppText variant="headline">{t('help.tour.complete')}</AppText>
            <AppText variant="subhead" tone="secondary">{t('help.tour.completeBody')}</AppText>
          </View>
        </View>
      ) : null}

      <View style={{ gap: 10 }}>
        {progress.steps.map((step, index) => {
          const isNext = step.id === progress.next;
          return (
            <View key={step.id} style={{ flexDirection: 'row', gap: 12, padding: 14, borderRadius: radius.md, borderWidth: 1,
              borderColor: isNext ? colors.primary : colors.border, backgroundColor: colors.surface }}>
              <View style={{ width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center',
                backgroundColor: step.done ? colors.success : isNext ? colors.primary : colors.surfaceSecondary }}>
                {step.done ? <Check size={16} color={colors.onPrimary} strokeWidth={3} />
                  : <AppText variant="footnote" weight="bold" color={isNext ? colors.onPrimary : colors.textSecondary}>{index + 1}</AppText>}
              </View>
              <View style={{ flex: 1, gap: 4 }}>
                <AppText variant="headline" tone={step.done ? 'secondary' : 'primary'} strike={step.done}>{t(`help.tour.steps.${step.id}.title`)}</AppText>
                <AppText variant="subhead" tone="secondary">{t(`help.tour.steps.${step.id}.body`)}</AppText>
                {step.id === 'widget' && widgetHelp && !step.done ? (
                  <View style={{ gap: 6, paddingTop: 6 }}>
                    {widgetSteps.map((text, number) => (
                      <AppText key={number} variant="subhead">{number + 1}. {text}</AppText>
                    ))}
                    <AppButton label={t('help.tour.widgetDone')} icon={Check} size="sm" variant="secondary" onPress={() => markTourStep('widget')} style={{ alignSelf: 'flex-start', marginTop: 4 }} />
                  </View>
                ) : null}
                {step.done ? (
                  <AppText variant="footnote" tone="success" weight="semibold">{t('help.tour.done')}</AppText>
                ) : (
                  <AppButton label={step.id === 'widget' ? t('help.tour.howTo') : t('help.tour.show')} size="sm" variant={isNext ? 'primary' : 'secondary'}
                    onPress={() => show(step.id)} style={{ alignSelf: 'flex-start', marginTop: 6 }} />
                )}
              </View>
            </View>
          );
        })}
      </View>

      <View style={{ gap: 4 }}>
        <AppButton label={dismissed ? t('help.tour.showOnToday') : t('help.tour.hideOnToday')} variant="ghost" onPress={() => setTourDismissed(!dismissed)} />
        <AppButton label={t('help.tour.restart')} variant="ghost" onPress={restartTour} />
      </View>
    </AppScreen>
  );
}
