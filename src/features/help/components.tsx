import { useRouter } from 'expo-router';
import { Compass, Sparkles, X } from 'lucide-react-native';
import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';
import { AppIconButton, AppProgressBar, AppText, showToast } from '@/components/ui';
import { useSession } from '@/services/api/session';
import { useTheme } from '@/theme/ThemeProvider';
import { haptics } from '@/utils/haptics';
import { loadTour, markTourStep, setActiveTourStep, setTourDismissed, useTour, useTourProgress, type TourStepId } from './tour';

/**
 * Instruction shown on a real screen while the user is doing that tour step (opened with "Show me").
 * `text` overrides the step's default hint, e.g. on the running timer screen.
 */
export function TourHint({ step, text }: { step: TourStepId; text?: string }) {
  const { t } = useTranslation();
  const { colors, radius } = useTheme();
  const active = useTour(state => state.active);
  const progress = useTourProgress();
  const done = progress.steps.find(item => item.id === step)?.done ?? true;
  if (active !== step || done) return null;
  return (
    <View accessibilityRole="alert" style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 10, padding: 12, paddingRight: 4, borderRadius: radius.md,
      backgroundColor: colors.primarySoft, borderWidth: 1, borderColor: colors.primary }}>
      <Sparkles size={18} color={colors.primary} style={{ marginTop: 2 }} />
      <View style={{ flex: 1, gap: 2 }}>
        <AppText variant="caption" weight="semibold" tone="accent">{t('help.tour.hint', { step: t(`help.tour.steps.${step}.title`) })}</AppText>
        <AppText variant="subhead">{text ?? t(`help.tour.steps.${step}.hint`)}</AppText>
      </View>
      <AppIconButton icon={X} label={t('help.tour.closeHint')} size={16} onPress={() => setActiveTourStep(null)} />
    </View>
  );
}

/** Compact progress row on Today until the tour is finished or hidden. */
export function TourCard() {
  const { t } = useTranslation();
  const router = useRouter();
  const { colors, radius } = useTheme();
  const loaded = useTour(state => state.loaded);
  const dismissed = useTour(state => state.dismissed);
  const progress = useTourProgress();
  if (!loaded || dismissed || !progress.ready || progress.complete) return null;
  const next = progress.next;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface }}>
      <Pressable accessibilityRole="button" accessibilityLabel={`${t('help.tour.title')}, ${t('help.tour.progress', { done: progress.done, total: progress.total })}`}
        onPress={() => router.push('/help/tour')}
        style={({ pressed }) => ({ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, paddingLeft: 14, borderRadius: radius.md,
          backgroundColor: pressed ? colors.surfacePressed : 'transparent' })}>
        <Compass size={20} color={colors.primary} />
        <View style={{ flex: 1, gap: 6 }}>
          <View style={{ flexDirection: 'row', gap: 6 }}>
            <AppText variant="subhead" weight="semibold" style={{ flex: 1 }} numberOfLines={1}>
              {next ? t(`help.tour.steps.${next}.title`) : t('help.tour.title')}
            </AppText>
            <AppText variant="footnote" tone="secondary" tabular>{t('help.tour.progress', { done: progress.done, total: progress.total })}</AppText>
          </View>
          <AppProgressBar progress={progress.done / progress.total} height={4} label={t('help.tour.title')} />
        </View>
      </Pressable>
      <AppIconButton icon={X} label={t('help.tour.hideOnToday')} size={16}
        onPress={() => { setTourDismissed(true); showToast(t('help.tour.dismissed')); }} />
    </View>
  );
}

/**
 * Loads the tour for the signed-in account and celebrates steps as they get done. Steps already done when the app
 * starts are not announced.
 */
export function TourWatcher() {
  const { t } = useTranslation();
  const router = useRouter();
  const ownerId = useSession(state => state.ownerId);
  const loaded = useTour(state => state.loaded);
  const progress = useTourProgress();
  const seen = useRef<Set<TourStepId> | null>(null);

  useEffect(() => { if (ownerId) void loadTour(ownerId); }, [ownerId]);

  useEffect(() => {
    if (!loaded || !progress.ready) return;
    const done = progress.steps.filter(step => step.done).map(step => step.id);
    if (!seen.current) { seen.current = new Set(done); return; }
    const fresh = done.filter(id => !seen.current!.has(id));
    if (!fresh.length) return;
    for (const id of fresh) { seen.current.add(id); markTourStep(id); }
    // Only steps the user is following are announced; others just tick off quietly.
    const active = useTour.getState().active;
    if (!active || !fresh.includes(active)) return;
    setActiveTourStep(null);
    haptics.success();
    if (progress.complete) {
      showToast(t('help.tour.complete'), { tone: 'success', action: { label: t('help.tour.title'), onPress: () => router.push('/help/tour') } });
    } else {
      showToast(t('help.tour.stepDone', { step: t(`help.tour.steps.${active}.title`) }), {
        tone: 'success', durationMs: 6000, action: { label: t('help.tour.next'), onPress: () => router.push('/help/tour') },
      });
    }
  }, [loaded, progress, router, t]);

  return null;
}
