import { useQuery } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import {
  BarChart3, CalendarDays, Check, Clock3, Crown, Download, FolderPlus, LayoutGrid, Newspaper, Scissors, Smartphone, Sparkles, Tags, Target, Timer, Wallet, X,
  type LucideIcon,
} from 'lucide-react-native';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Platform, Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AlertTriangle } from 'lucide-react-native';
import { AppBanner, AppButton, AppIconButton, AppSwitch, AppText, showToast } from '@/components/ui';
import { PremiumGradient, premiumGold, premiumGradient } from '@/features/premium/components';
import { FREE_LIMITS, isPremiumFeature, premiumFeatures, yearlySavings, type PremiumFeature } from '@/features/premium/plan';
import { diagnosePlans, loadPlans, manageSubscription, purchase, PurchaseCancelled, restore, storeAvailable, type PlanPeriod, type StorePlan } from '@/features/premium/purchases';
import { refreshServerPremium, setDevPremium, setStorePremium, usePremium, usePremiumStore } from '@/features/premium/state';
import { useTheme } from '@/theme/ThemeProvider';
import { errorMessage } from '@/utils/errors';
import { formatDate } from '@/utils/format';
import { legalUrl, openLegal, type LegalPage } from '@/utils/legal';
import { haptics } from '@/utils/haptics';

const icons: Record<PremiumFeature, LucideIcon> = {
  analytics: BarChart3, weeklyRecap: Newspaper, goals: Target, calendar: CalendarDays, earnings: Wallet, pomodoroStats: Timer, widgets: Smartphone, unlimited: FolderPlus,
  history: Clock3, splitMerge: Scissors, tags: Tags, export: Download, customize: LayoutGrid, pomodoroCustom: Sparkles,
};

/** Sample prices for previewing the paywall in development builds (not shown in store builds). */
const samplePlans: Partial<Record<PlanPeriod, StorePlan>> = {
  monthly: { period: 'monthly', price: 79.99, priceString: '₺79,99', currencyCode: 'TRY', perMonthString: null, trialDays: null, pkg: null as never },
  yearly: { period: 'yearly', price: 599.99, priceString: '₺599,99', currencyCode: 'TRY', perMonthString: '₺50,00', trialDays: 7, pkg: null as never },
};


export default function Paywall() {
  const termsUrl = legalUrl('terms');
  const privacyUrl = legalUrl('privacy');
  const { t } = useTranslation();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors, radius } = useTheme();
  const params = useLocalSearchParams<{ feature?: string; limit?: string }>();
  const focus = isPremiumFeature(params.feature) ? params.feature : null;
  const premium = usePremium();
  const [period, setPeriod] = useState<PlanPeriod>('yearly');
  const [busy, setBusy] = useState<'buy' | 'restore' | null>(null);
  // Development builds without store keys preview the paywall with sample prices; buying there simulates Premium.
  const preview = __DEV__ && !storeAvailable();
  const available = storeAvailable() || preview;
  const plans = useQuery({
    queryKey: ['premium', 'plans', preview], enabled: available && !premium, staleTime: 5 * 60_000,
    queryFn: async () => (preview ? samplePlans : loadPlans()),
  });
  const selected = plans.data?.[period] ?? plans.data?.yearly ?? plans.data?.monthly ?? null;
  // When no plan can be shown, ask the store why (error code, or what the offering contains) and show it in small print.
  const diagnosis = useQuery({
    queryKey: ['premium', 'diagnosis', plans.dataUpdatedAt, plans.errorUpdatedAt],
    enabled: !preview && storeAvailable() && !premium && !plans.isPending && (plans.isError || !selected),
    queryFn: () => diagnosePlans(plans.error),
  });
  const savings = plans.data?.monthly && plans.data.yearly ? yearlySavings(plans.data.monthly.price, plans.data.yearly.price) : 0;
  // The feature that opened the paywall leads the list.
  const features = focus ? [focus, ...premiumFeatures.filter(item => item !== focus)] : [...premiumFeatures];

  const close = () => (router.canGoBack() ? router.back() : router.replace('/'));

  const buy = async (plan: StorePlan) => {
    setBusy('buy');
    try {
      if (preview) {
        await setDevPremium(true);
        haptics.success();
        showToast(t('premium.welcome'), { tone: 'success' });
        close();
        return;
      }
      const entitlement = await purchase(plan);
      setStorePremium(entitlement);
      void refreshServerPremium();
      if (entitlement.active) {
        haptics.success();
        showToast(t('premium.welcome'), { tone: 'success' });
        close();
      }
    } catch (error) {
      if (!(error instanceof PurchaseCancelled)) showToast(t('premium.purchaseFailed', { reason: errorMessage(error, t) }), { tone: 'error' });
    } finally {
      setBusy(null);
    }
  };

  const restorePurchases = async () => {
    setBusy('restore');
    try {
      if (preview) { showToast(t('premium.nothingToRestore')); return; }
      const entitlement = await restore();
      setStorePremium(entitlement);
      void refreshServerPremium();
      showToast(entitlement.active ? t('premium.restored') : t('premium.nothingToRestore'), { tone: entitlement.active ? 'success' : 'neutral' });
      if (entitlement.active) close();
    } catch (error) {
      showToast(errorMessage(error, t), { tone: 'error' });
    } finally {
      setBusy(null);
    }
  };

  const cta = selected?.trialDays ? t('premium.startTrial', { count: selected.trialDays }) : t('premium.subscribe');

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <ScrollView contentContainerStyle={{ paddingBottom: 24 }} showsVerticalScrollIndicator={false}>
        {/* Hero */}
        {/* iOS shows the paywall as a sheet below the status bar, so the safe-area inset would only add an empty band. */}
        <View style={{ paddingTop: Platform.OS === 'ios' ? 12 : insets.top + 8, paddingHorizontal: 20, paddingBottom: 28, overflow: 'hidden' }}>
          <PremiumGradient />
          <Glow />
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginHorizontal: -8 }}>
            <AppIconButton icon={X} label={t('common.close')} color="#FFFFFF" size={22} onPress={close} />
            {available && !premium ? (
              <Pressable accessibilityRole="button" onPress={() => void restorePurchases()} disabled={busy !== null} hitSlop={10} style={{ padding: 8 }}>
                {busy === 'restore' ? <ActivityIndicator color="#FFFFFF" /> : (
                  <AppText variant="footnote" weight="semibold" color="#FFFFFFD9">{t('premium.restore')}</AppText>
                )}
              </Pressable>
            ) : null}
          </View>
          <View style={{ alignItems: 'center', gap: 10, marginTop: 8 }}>
            <View style={{ width: 72, height: 72, borderRadius: 24, backgroundColor: '#FFFFFF26', alignItems: 'center', justifyContent: 'center',
              borderWidth: 1, borderColor: '#FFFFFF40' }}>
              <Crown size={38} color={premiumGold} fill={premiumGold} strokeWidth={1.6} />
            </View>
            <AppText variant="largeTitle" color="#FFFFFF" align="center" accessibilityRole="header">
              {premium ? t('premium.activeTitle') : t('premium.title')}
            </AppText>
            <AppText variant="callout" color="#FFFFFFE0" align="center" style={{ maxWidth: 320 }}>
              {premium ? t('premium.activeBody') : focus ? t('premium.focusLead', { feature: t(`premium.features.${focus}.title`) }) : t('premium.subtitle')}
            </AppText>
            {params.limit && !premium && focus ? (
              <View style={{ backgroundColor: '#FFFFFF26', borderRadius: radius.pill, paddingHorizontal: 12, paddingVertical: 5 }}>
                <AppText variant="caption" weight="semibold" color="#FFFFFF">
                  {t(`premium.limitReached.${params.limit}`, { defaultValue: '', limit: FREE_LIMITS[params.limit as keyof typeof FREE_LIMITS] })}
                </AppText>
              </View>
            ) : null}
          </View>
        </View>

        <View style={{ paddingHorizontal: 20, gap: 20, paddingTop: 20 }}>
          {premium ? <ActivePlan /> : null}

          {premium ? null : (
            <View style={{ gap: 10 }}>
              <AppText variant="headline">{t('premium.choosePlan')}</AppText>
              {preview ? <AppText variant="caption" tone="tertiary">{t('premium.dev.preview')}</AppText> : null}
              {!available ? (
                <AppBanner icon={AlertTriangle} tone="warning" message={t('premium.storeUnavailable')} />
              ) : plans.isPending ? (
                <View style={{ paddingVertical: 24 }}><ActivityIndicator color={colors.primary} /></View>
              ) : plans.isError || !selected ? (
                <>
                  <AppBanner icon={AlertTriangle} tone="warning" message={t('premium.plansUnavailable')} />
                  {diagnosis.data ? <AppText variant="caption" tone="tertiary" selectable>{diagnosis.data}</AppText> : null}
                  <AppButton label={t('common.retry')} variant="secondary" onPress={() => { void plans.refetch(); void diagnosis.refetch(); }} />
                </>
              ) : (
                <>
                  {plans.data.yearly ? (
                    <PlanCard plan={plans.data.yearly} selected={selected.period === 'yearly'} onPress={() => setPeriod('yearly')}
                      badge={savings > 0 ? t('premium.save', { percent: savings }) : t('premium.bestValue')} />
                  ) : null}
                  {plans.data.monthly ? <PlanCard plan={plans.data.monthly} selected={selected.period === 'monthly'} onPress={() => setPeriod('monthly')} /> : null}
                </>
              )}
              {__DEV__ ? <DevSwitch /> : null}
            </View>
          )}

          {/* Features (after the plans, so the choice is visible without scrolling) */}
          <View style={{ backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, overflow: 'hidden' }}>
            {features.map((feature, index) => (
              <FeatureRow key={feature} feature={feature} highlighted={feature === focus && !premium} last={index === features.length - 1} included={premium} />
            ))}
          </View>

          <FreeComparison />
        </View>
      </ScrollView>

      {/* Purchase bar */}
      {premium ? (
        <View style={{ paddingHorizontal: 20, paddingTop: 12, paddingBottom: insets.bottom + 12, borderTopWidth: 1, borderTopColor: colors.border, backgroundColor: colors.surface }}>
          <GradientButton label={t('premium.manage')} onPress={() => void manageSubscription()} />
          {__DEV__ ? <View style={{ marginTop: 10 }}><DevSwitch /></View> : null}
        </View>
      ) : available && selected ? (
        <View style={{ paddingHorizontal: 20, paddingTop: 12, paddingBottom: insets.bottom + 10, gap: 8, borderTopWidth: 1, borderTopColor: colors.border, backgroundColor: colors.surface }}>
          <GradientButton label={cta} loading={busy === 'buy'} disabled={busy !== null} onPress={() => void buy(selected)} />
          <AppText variant="caption" tone="tertiary" align="center">
            {selected.trialDays
              ? t('premium.trialTerms', { count: selected.trialDays, price: selected.priceString, period: t(`premium.per.${selected.period}`) })
              : t('premium.terms', { price: selected.priceString, period: t(`premium.per.${selected.period}`) })}
          </AppText>
          {termsUrl || privacyUrl ? (
            <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 16 }}>
              {termsUrl ? <LegalLink label={t('premium.termsLink')} page="terms" /> : null}
              {privacyUrl ? <LegalLink label={t('premium.privacyLink')} page="privacy" /> : null}
            </View>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

/** Soft light circles on the hero, for depth. */
function Glow() {
  return (
    <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }}>
      <View style={{ position: 'absolute', width: 220, height: 220, borderRadius: 110, backgroundColor: '#FFFFFF14', top: -70, right: -60 }} />
      <View style={{ position: 'absolute', width: 160, height: 160, borderRadius: 80, backgroundColor: '#FFFFFF0F', bottom: -60, left: -40 }} />
    </View>
  );
}

function FeatureRow({ feature, highlighted, last, included }: { feature: PremiumFeature; highlighted: boolean; last: boolean; included: boolean }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const Icon = icons[feature];
  return (
    <View style={{
      flexDirection: 'row', gap: 12, paddingHorizontal: 14, paddingVertical: 11, alignItems: 'center',
      backgroundColor: highlighted ? colors.primarySoft : 'transparent',
      borderBottomWidth: last ? 0 : 1, borderBottomColor: colors.border,
    }}>
      <View style={{ width: 34, height: 34, borderRadius: 10, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' }}>
        <PremiumGradient />
        <Icon size={17} color="#FFFFFF" />
      </View>
      <View style={{ flex: 1, gap: 1 }}>
        <AppText variant="subhead" weight="semibold">{t(`premium.features.${feature}.title`)}</AppText>
        <AppText variant="footnote" tone="secondary">{t(`premium.features.${feature}.body`)}</AppText>
      </View>
      {included ? <Check size={18} color={colors.success} /> : null}
    </View>
  );
}

function PlanCard({ plan, selected, onPress, badge }: { plan: StorePlan; selected: boolean; onPress: () => void; badge?: string }) {
  const { t } = useTranslation();
  const { colors, radius } = useTheme();
  return (
    <Pressable accessibilityRole="radio" accessibilityState={{ selected }} onPress={() => { haptics.selection(); onPress(); }}
      style={({ pressed }) => ({
        flexDirection: 'row', alignItems: 'center', gap: 12, padding: 16, borderRadius: radius.lg,
        borderWidth: selected ? 2 : 1, borderColor: selected ? premiumGradient[1] : colors.border,
        backgroundColor: pressed ? colors.surfacePressed : colors.surface,
        // Keep the content from shifting when the border grows.
        margin: selected ? 0 : 1,
      })}>
      <View style={{
        width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: selected ? premiumGradient[1] : colors.borderStrong,
        alignItems: 'center', justifyContent: 'center', overflow: 'hidden',
      }}>
        {selected ? <><PremiumGradient /><Check size={13} color="#FFFFFF" strokeWidth={3} /></> : null}
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <AppText variant="headline">{t(`premium.plans.${plan.period}`)}</AppText>
          {badge ? (
            <View style={{ backgroundColor: colors.successSoft, borderRadius: 6, paddingHorizontal: 7, paddingVertical: 2 }}>
              <AppText variant="caption" weight="bold" color={colors.success}>{badge}</AppText>
            </View>
          ) : null}
        </View>
        <AppText variant="footnote" tone="secondary">
          {plan.trialDays ? t('premium.trialThen', { count: plan.trialDays }) : plan.period === 'yearly' ? t('premium.billedYearly') : t('premium.billedMonthly')}
        </AppText>
      </View>
      <View style={{ alignItems: 'flex-end' }}>
        <AppText variant="headline" tabular>{plan.priceString}</AppText>
        <AppText variant="caption" tone="tertiary">
          {plan.period === 'yearly' && plan.perMonthString ? t('premium.perMonthEquivalent', { price: plan.perMonthString }) : t(`premium.per.${plan.period}`)}
        </AppText>
      </View>
    </Pressable>
  );
}

function GradientButton({ label, onPress, loading, disabled }: { label: string; onPress: () => void; loading?: boolean; disabled?: boolean }) {
  const { radius } = useTheme();
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ disabled: !!disabled, busy: !!loading }} disabled={disabled} onPress={onPress}
      style={({ pressed }) => ({ height: 54, borderRadius: radius.lg, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.88 : 1 })}>
      <PremiumGradient />
      {loading ? <ActivityIndicator color="#FFFFFF" /> : <AppText variant="headline" color="#FFFFFF">{label}</AppText>}
    </Pressable>
  );
}

function LegalLink({ label, page }: { label: string; page: LegalPage }) {
  const { i18n } = useTranslation();
  return (
    <Pressable accessibilityRole="link" onPress={() => openLegal(page, i18n.language)} hitSlop={8}>
      <AppText variant="caption" tone="secondary" style={{ textDecorationLine: 'underline' }}>{label}</AppText>
    </Pressable>
  );
}

function ActivePlan() {
  const { t } = useTranslation();
  const { colors, radius } = useTheme();
  const server = usePremiumStore(state => state.server);
  const store = usePremiumStore(state => state.store);
  const dev = usePremiumStore(state => state.dev);
  const current = store?.active ? store : server?.active ? server : null;
  const detail = current?.expiresAt
    ? t(current.willRenew ? 'premium.renewsOn' : 'premium.endsOn', { date: formatDate(current.expiresAt, 'medium') })
    : dev ? t('premium.devActive') : t('premium.noExpiry');
  return (
    <View style={{ backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, padding: 16, gap: 4 }}>
      <AppText variant="headline">{t('premium.yourPlan')}</AppText>
      <AppText variant="footnote" tone="secondary">{detail}</AppText>
    </View>
  );
}

/** What stays free, so the paywall never reads as if tracking itself were locked. */
function FreeComparison() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  return (
    <View style={{ gap: 6, paddingHorizontal: 4 }}>
      <AppText variant="footnote" weight="semibold" tone="secondary">{t('premium.freeTitle')}</AppText>
      <AppText variant="footnote" tone="tertiary">
        {t('premium.freeBody', { projects: FREE_LIMITS.projects, categories: FREE_LIMITS.categories, days: FREE_LIMITS.insightDays })}
      </AppText>
      <View style={{ height: 1, backgroundColor: colors.border, marginTop: 6 }} />
    </View>
  );
}

function DevSwitch() {
  const { t } = useTranslation();
  const { colors, radius } = useTheme();
  const dev = usePremiumStore(state => state.dev);
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: radius.md, borderWidth: 1, borderStyle: 'dashed', borderColor: colors.borderStrong }}>
      <View style={{ flex: 1 }}>
        <AppText variant="footnote" weight="semibold">{t('premium.dev.title')}</AppText>
        <AppText variant="caption" tone="tertiary">{t('premium.dev.body')}</AppText>
      </View>
      <AppSwitch value={dev} onValueChange={value => { void setDevPremium(value); }} label={t('premium.dev.title')} />
    </View>
  );
}
