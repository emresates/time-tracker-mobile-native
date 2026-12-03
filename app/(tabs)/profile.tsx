import { useRouter } from 'expo-router';
import { Bell, CalendarDays, ChevronRight, Compass, Crown, Info, LifeBuoy, LogOut, MonitorSmartphone, Palette, RefreshCw, Settings2, ShieldCheck } from 'lucide-react-native';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, View, Pressable } from 'react-native';
import {
  AppAvatar, AppBadge, AppButton, AppErrorState, AppListGroup, AppListItem, AppScreen, AppText, showToast, StatCard, StatRow, AppSkeleton,
} from '@/components/ui';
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
  const { colors } = useTheme();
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
      {user ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
          <AppAvatar name={user.displayName} size={60} />
          <View style={{ flex: 1, gap: 3 }}>
            <AppText variant="title" numberOfLines={1}>{user.displayName}</AppText>
            <AppText variant="subhead" tone="secondary" numberOfLines={1}>@{user.username} · {user.email}</AppText>
            <View style={{ flexDirection: 'row', gap: 6 }}>
              {user.emailVerified ? <AppBadge label={t('profile.verified')} tone="success" /> : (
                // Unverified: tapping opens email verification directly.
                <Pressable accessibilityRole="button" accessibilityLabel={t('profile.unverified')} accessibilityHint={t('profile.verifyHint')}
                  onPress={() => router.push('/verify-email')} hitSlop={12}>
                  <AppBadge label={`${t('profile.unverified')} ›`} tone="warning" />
                </Pressable>
              )}
            </View>
          </View>
        </View>
      ) : profile.isError ? <AppErrorState compact error={profile.error} onRetry={() => void profile.refetch()} /> : (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
          <AppSkeleton width={60} height={60} radius={30} />
          <View style={{ flex: 1, gap: 8 }}><AppSkeleton width="60%" height={20} /><AppSkeleton width="80%" height={14} /></View>
        </View>
      )}

      <PremiumCard />

      <StatRow>
        <StatCard label={t('profile.totalTracked')} value={formatDuration(totalTracked, { compact: true })} />
        <StatCard label={t('profile.projects')} value={String(projects.data?.length ?? 0)} />
        <StatCard label={t('profile.entries')} value={String(totals.data?.count ?? 0)} />
      </StatRow>
      {user ? <AppText variant="caption" tone="tertiary">{t('profile.memberSince', { date: formatDate(user.createdAt, 'medium') })}</AppText> : null}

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
