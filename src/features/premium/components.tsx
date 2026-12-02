import { useRouter } from 'expo-router';
import { Crown, Lock } from 'lucide-react-native';
import { useEffect, useId, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, View, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { AppButton, AppScreen, AppText } from '@/components/ui';
import { useSession } from '@/services/api/session';
import { useTheme } from '@/theme/ThemeProvider';
import { haptics } from '@/utils/haptics';
import { FREE_LIMITS, featureOfLimit, isEntitled, type LimitedResource, type PremiumFeature } from './plan';
import { connectStore } from './purchases';
import { refreshServerPremium, setStorePremium, usePremium, usePremiumStore } from './state';

/** Premium's accent: the brand indigo into violet, with a gold crown. Same in light and dark (text on it is white). */
export const premiumGradient = ['#5266E8', '#9B5CF0'] as const;
export const premiumGold = '#F7C04A';

/** Connects the store for the signed-in account and keeps the store and server entitlements in step. */
export function PremiumDriver() {
  const ownerId = useSession(state => state.ownerId);
  useEffect(() => {
    if (!ownerId) return;
    let stop: (() => void) | undefined;
    let cancelled = false;
    void connectStore(ownerId, entitlement => {
      const before = usePremiumStore.getState();
      setStorePremium(entitlement);
      // A receipt the server doesn't know yet (purchase while the webhook is in flight, restore on a new device).
      if (isEntitled(entitlement, Date.now()) && !isEntitled(before.server, Date.now())) void refreshServerPremium();
    }).then(remove => { if (cancelled) remove(); else stop = remove; });
    return () => { cancelled = true; stop?.(); };
  }, [ownerId]);
  return null;
}

/** Fills its parent with the premium gradient (absolutely positioned, behind the content). */
export function PremiumGradient({ radius = 0 }: { radius?: number }) {
  const id = `premium-${useId().replace(/:/g, '')}`;
  return (
    <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, borderRadius: radius, overflow: 'hidden' }}>
      <Svg width="100%" height="100%">
        <Defs>
          <LinearGradient id={id} x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0" stopColor={premiumGradient[0]} />
            <Stop offset="1" stopColor={premiumGradient[1]} />
          </LinearGradient>
        </Defs>
        <Rect x="0" y="0" width="100%" height="100%" fill={`url(#${id})`} />
      </Svg>
    </View>
  );
}

/** Small "PRO" pill next to a locked option. Hidden for premium accounts. */
export function ProBadge({ style }: { style?: StyleProp<ViewStyle> }) {
  const premium = usePremium();
  const { t } = useTranslation();
  if (premium) return null;
  return (
    <View style={[{ paddingHorizontal: 7, paddingVertical: 2, borderRadius: 6, overflow: 'hidden', alignSelf: 'center', flexDirection: 'row', alignItems: 'center', gap: 3 }, style]}
      accessibilityLabel={t('premium.badgeA11y')}>
      <PremiumGradient />
      <Crown size={10} color={premiumGold} fill={premiumGold} />
      <AppText variant="caption" weight="bold" color="#FFFFFF" style={{ fontSize: 10, lineHeight: 13 }}>PRO</AppText>
    </View>
  );
}

/**
 * Stands in for a premium section: what it would show, and the way to unlock it. `preview` (optional) is drawn
 * faded behind the message, so the section's shape is visible without its numbers.
 */
export function PremiumLockCard({ feature, title, message, preview, compact = false }: {
  feature: PremiumFeature; title?: string; message?: string; preview?: ReactNode; compact?: boolean;
}) {
  const { t } = useTranslation();
  const router = useRouter();
  const { colors, radius } = useTheme();
  const open = () => { haptics.selection(); router.push({ pathname: '/premium', params: { feature } }); };
  return (
    <Pressable onPress={open} accessibilityRole="button" accessibilityHint={t('premium.unlockHint')}
      style={({ pressed }) => ({
        borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, backgroundColor: pressed ? colors.surfacePressed : colors.surface,
        overflow: 'hidden',
      })}>
      {preview ? <View pointerEvents="none" style={{ opacity: 0.18, padding: 16 }}>{preview}</View> : null}
      <View style={[{ padding: compact ? 14 : 18, gap: 10, alignItems: 'flex-start' },
        preview ? { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, justifyContent: 'center' } : null]}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <View style={{ width: 32, height: 32, borderRadius: 10, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' }}>
            <PremiumGradient />
            <Lock size={16} color="#FFFFFF" />
          </View>
          <AppText variant="headline" style={{ flex: 1 }}>{title ?? t(`premium.features.${feature}.title`)}</AppText>
        </View>
        <AppText variant="footnote" tone="secondary">{message ?? t(`premium.features.${feature}.body`)}</AppText>
        {compact ? null : <AppButton label={t('premium.unlock')} size="sm" icon={Crown} onPress={open} />}
      </View>
    </Pressable>
  );
}

/** "3/3 projects on the free plan" line with an upgrade link, shown on lists that have a free limit. */
export function LimitNote({ used, limit, feature }: { used: number; limit: number; feature: PremiumFeature }) {
  const premium = usePremium();
  const { t } = useTranslation();
  const router = useRouter();
  const { colors } = useTheme();
  if (premium) return null;
  return (
    <Pressable accessibilityRole="button" onPress={() => router.push({ pathname: '/premium', params: { feature } })}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 4 }}>
      <Crown size={14} color={used >= limit ? premiumGradient[1] : colors.textTertiary} />
      <AppText variant="footnote" tone={used >= limit ? 'accent' : 'tertiary'} style={{ flex: 1 }}>
        {t('premium.limitNote', { used: Math.min(used, limit), limit })}
      </AppText>
    </Pressable>
  );
}

/** Replaces a "new …" form when the free plan's limit is reached: why, and the way to unlimited. */
export function LimitReachedScreen({ title, resource }: { title: string; resource: LimitedResource }) {
  const { t } = useTranslation();
  const router = useRouter();
  const feature = featureOfLimit[resource];
  return (
    <AppScreen back="close" title={title}>
      <View style={{ alignItems: 'center', gap: 12, paddingTop: 24, paddingHorizontal: 8 }}>
        <View style={{ width: 72, height: 72, borderRadius: 24, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' }}>
          <PremiumGradient />
          <Crown size={36} color={premiumGold} fill={premiumGold} />
        </View>
        <AppText variant="title" align="center">{t(`premium.limitReached.${resource}`, { limit: FREE_LIMITS[resource] })}</AppText>
        <AppText tone="secondary" align="center">{t(`premium.features.${feature}.body`)}</AppText>
        <AppButton label={t('premium.unlock')} icon={Crown} size="lg" fullWidth
          onPress={() => router.replace({ pathname: '/premium', params: { feature, limit: resource } })} />
      </View>
    </AppScreen>
  );
}
