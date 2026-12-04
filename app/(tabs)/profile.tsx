import { useRouter } from 'expo-router';
import { BadgeCheck, Bell, CalendarDays, ChevronRight, Compass, Crown, Info, LifeBuoy, LogOut, MonitorSmartphone, Palette, RefreshCw, Settings2, ShieldCheck } from 'lucide-react-native';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, View, Pressable } from 'react-native';
import {
  AppAvatar, AppButton, AppErrorState, AppListGroup, AppListItem, AppScreen, AppText, showToast, AppSkeleton,
} from '@/components/ui';
import { NightSurface, night } from '@/components/brand/NightSurface';
import { logout, pendingChangeCount } from '@/features/auth/account';
import { useEntryTotals, useProfile, useProjects } from '@/features/data/hooks';
import { useTourProgress } from '@/features/help/tour';
import { PremiumGradient, ProBadge, premiumGold } from '@/features/premium/components';
import { usePremium } from '@/features/premium/state';
import { useSyncIndicator } from '@/features/synchronization/SyncIndicator';
import { useSync } from '@/services/sync/engine';
import { useTheme } from '@/theme/ThemeProvider';
import { errorMessage } from '@/utils/errors';
import { formatDate, formatDuration } from '@/utils/format';

export default function Profile() {
  const { t } = useTranslation();
  const router = useRouter();
  const { colors, radius, elevation } = useTheme();
  const profile = useProfile();
  const totals = useEntryTotals();
  const projects = useProjects();
  const indicator = useSyncIndicator();
  const pending = useSync(state => state.pending);
  const tour = useTourProgress();
  const [signingOut, setSigningOut] = useState(false);
  const user = profile.data;
  const totalTracked = totals.data?.seconds ?? 0;

  const signOut = async () => {
    const run = async () => {
      setSigningOut(true);
      try { await logout(); } catch (error) { showToast(errorMessage(error, t), { tone: 'error' }); } finally { setSigningOut(false); }
    };
    const unsynced = await pendingChangeCount();
    Alert.alert(t('profile.signOutTitle'), unsynced ? t('profile.signOutPending', { count: unsynced }) : t('profile.signOutBody'), [
      { text: t('common.cancel'), style: 'cancel' },
      { text: t('profile.signOut'), style: 'destructive', onPress: () => { void run(); } },
    ]);
  };

  return (
    <AppScreen large title={t('tabs.profile')}>
      {/* Identity and lifetime numbers on the night surface, then the plan. */}
      <View style={[{ borderRadius: radius.xl, borderWidth: 1, borderColor: night.border, backgroundColor: night.base, padding: 18, gap: 18 }, elevation.medium]}>
        <NightSurface glow={colors.primary} glowOpacity={0.45} radius={radius.xl - 1} />
        {user ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
            <View style={{ padding: 3, borderRadius: 36, borderWidth: 1.5, borderColor: 'rgba(158,172,255,0.6)' }}>
              <AppAvatar name={user.displayName} size={58} />
            </View>
            <View style={{ flex: 1, gap: 3 }}>
              <AppText variant="title" color={night.text} numberOfLines={1}>{user.displayName}</AppText>
              <AppText variant="footnote" color={night.textSecondary} numberOfLines={1}>@{user.username} · {user.email}</AppText>
              <View style={{ flexDirection: 'row', gap: 6, marginTop: 2 }}>
                {user.emailVerified ? (
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, paddingVertical: 3, borderRadius: radius.pill, backgroundColor: 'rgba(123,224,176,0.16)' }}>
                    <BadgeCheck size={13} color="#7BE0B0" />
                    <AppText variant="caption" weight="semibold" color="#7BE0B0">{t('profile.verified')}</AppText>
                  </View>
                ) : (
                  // Unverified: tapping opens email verification directly.
                  <Pressable accessibilityRole="button" accessibilityLabel={t('profile.unverified')} accessibilityHint={t('profile.verifyHint')}
                    onPress={() => router.push('/verify-email')} hitSlop={12}
                    style={{ paddingHorizontal: 8, paddingVertical: 3, borderRadius: radius.pill, backgroundColor: 'rgba(242,194,122,0.16)' }}>
                    <AppText variant="caption" weight="semibold" color="#F2C27A">{`${t('profile.unverified')} ›`}</AppText>
                  </Pressable>
                )}
              </View>
            </View>
          </View>
        ) : profile.isError ? <AppErrorState compact error={profile.error} onRetry={() => void profile.refetch()} /> : (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
            <AppSkeleton width={64} height={64} radius={32} />
            <View style={{ flex: 1, gap: 8 }}><AppSkeleton width="60%" height={20} /><AppSkeleton width="80%" height={14} /></View>
          </View>
        )}
        <View style={{ height: 1, backgroundColor: night.border }} />
        <View style={{ flexDirection: 'row' }}>
          <HeroStat label={t('profile.totalTracked')} value={formatDuration(totalTracked, { compact: true })} wide />
          <HeroStat label={t('profile.projects')} value={String(projects.data?.length ?? 0)} />
          <HeroStat label={t('profile.entries')} value={String(totals.data?.count ?? 0)} />
        </View>
        {user ? <AppText variant="caption" color={night.textTertiary}>{t('profile.memberSince', { date: formatDate(user.createdAt, 'medium') })}</AppText> : null}
      </View>

      <PremiumCard />

      <AppListGroup header={t('profile.settings')}>
        <AppListItem icon={Palette} iconColor={colors.primary} title={t('settings.appearance.title')} onPress={() => router.push('/settings/appearance')} />
        <AppListItem icon={Settings2} iconColor={colors.primary} title={t('settings.preferences.title')} onPress={() => router.push('/settings/preferences')} />
        <AppListItem icon={Bell} iconColor={colors.primary} title={t('notifications.title')} onPress={() => router.push('/settings/notifications')} />
        <AppListItem icon={CalendarDays} iconColor={colors.primary} title={t('calendarSync.title')} trailing={<ProBadge />} onPress={() => router.push('/settings/calendar')} />
        <AppListItem icon={RefreshCw} iconColor={colors.primary} title={t('settings.sync.title')}
          value={indicator === 'pending' ? t('sync.status.pendingCount', { count: pending }) : t(`sync.status.${indicator}`)}
          onPress={() => router.push('/settings/sync')} />
      </AppListGroup>
      <AppListGroup header={t('help.menu')}>
        <AppListItem icon={LifeBuoy} iconColor={colors.primary} title={t('help.title')} onPress={() => router.push('/help')} />
        <AppListItem icon={Compass} iconColor={colors.primary} title={t('help.tour.title')}
          value={tour.ready ? (tour.complete ? t('help.tour.done') : t('help.tour.progress', { done: tour.done, total: tour.total })) : undefined}
          onPress={() => router.push('/help/tour')} />
      </AppListGroup>
      <AppListGroup header={t('profile.account')}>
        <AppListItem icon={ShieldCheck} iconColor={colors.primary} title={t('settings.account.title')} onPress={() => router.push('/settings/account')} />
        <AppListItem icon={MonitorSmartphone} iconColor={colors.primary} title={t('settings.sessions.title')} onPress={() => router.push('/settings/sessions')} />
        <AppListItem icon={Info} iconColor={colors.primary} title={t('settings.about.title')} onPress={() => router.push('/settings/about')} />
      </AppListGroup>
      <AppButton label={t('profile.signOut')} icon={LogOut} variant="destructive" loading={signingOut} onPress={() => void signOut()} fullWidth />
    </AppScreen>
  );
}

/** Entry to the paywall (free) or to the plan's details (premium). */
function PremiumCard() {
  const { t } = useTranslation();
  const router = useRouter();
  const { radius } = useTheme();
  const premium = usePremium();
  return (
    <Pressable accessibilityRole="button" onPress={() => router.push('/premium')}
      style={({ pressed }) => ({ borderRadius: radius.lg, overflow: 'hidden', padding: 16, flexDirection: 'row', alignItems: 'center', gap: 14, opacity: pressed ? 0.9 : 1 })}>
      <PremiumGradient />
      <View style={{ width: 44, height: 44, borderRadius: 14, backgroundColor: '#FFFFFF26', alignItems: 'center', justifyContent: 'center' }}>
        <Crown size={24} color={premiumGold} fill={premiumGold} />
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <AppText variant="headline" color="#FFFFFF">{t('premium.menuTitle')}</AppText>
        <AppText variant="footnote" color="#FFFFFFD9">{premium ? t('premium.menuActive') : t('premium.menuFree')}</AppText>
      </View>
      <ChevronRight size={20} color="#FFFFFF" />
    </Pressable>
  );
}

function HeroStat({ label, value, wide }: { label: string; value: string; wide?: boolean }) {
  return (
    <View accessible accessibilityLabel={`${label}, ${value}`} style={{ flex: wide ? 1.6 : 1, gap: 3 }}>
      <AppText variant="caption" color={night.textTertiary} numberOfLines={1}>{label}</AppText>
      <AppText variant="headline" weight="bold" tabular color={night.text} numberOfLines={1} adjustsFontSizeToFit>{value}</AppText>
    </View>
  );
}
