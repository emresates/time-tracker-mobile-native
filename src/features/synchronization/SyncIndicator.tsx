import { useRouter } from 'expo-router';
import { AlertCircle, Check, CloudOff, type LucideIcon, RefreshCw, UploadCloud } from 'lucide-react-native';
import { useTranslation } from 'react-i18next';
import { Pressable } from 'react-native';
import { AppBanner, AppText } from '@/components/ui';
import { useNetwork } from '@/services/network';
import { syncIndicator, useSync, type SyncIndicator as Indicator } from '@/services/sync/engine';
import { useTheme } from '@/theme/ThemeProvider';

export function useSyncIndicator(): Indicator {
  const state = useSync();
  const online = useNetwork(network => network.online);
  return syncIndicator(state, online);
}

const icons: Record<Indicator, LucideIcon> = {
  synced: Check, syncing: RefreshCw, offline: CloudOff, pending: UploadCloud, conflict: AlertCircle, error: AlertCircle,
};

/** Compact status pill for headers. Opens the Data & sync screen. */
export function SyncIndicator() {
  const indicator = useSyncIndicator();
  const pending = useSync(state => state.pending);
  const router = useRouter();
  const { colors, radius } = useTheme();
  const { t } = useTranslation();
  const Icon = icons[indicator];
  const tint = indicator === 'conflict' || indicator === 'error' ? colors.error : indicator === 'offline' || indicator === 'pending' ? colors.warning : colors.textSecondary;
  const label = indicator === 'pending' ? t('sync.status.pendingCount', { count: pending }) : t(`sync.status.${indicator}`);
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityHint={t('sync.openDetails')}
      onPress={() => router.push('/settings/sync')} hitSlop={8}
      style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 10, height: 30, borderRadius: radius.pill,
        backgroundColor: pressed ? colors.surfacePressed : colors.surfaceSecondary })}>
      <Icon size={13} color={tint} strokeWidth={2.4} />
      <AppText variant="caption" color={tint} numberOfLines={1}>{label}</AppText>
    </Pressable>
  );
}

/** Shown at the top of data screens while offline. Data stays usable; this only explains why nothing syncs. */
export function OfflineBanner() {
  const online = useNetwork(state => state.online);
  const unreachable = useNetwork(state => state.serverUnreachableAt);
  const conflicts = useSync(state => state.conflicts + state.failed);
  const router = useRouter();
  const { t } = useTranslation();
  if (conflicts > 0) {
    return <AppBanner icon={AlertCircle} tone="error" message={t('sync.issuesBanner', { count: conflicts })}
      action={{ label: t('sync.review'), onPress: () => router.push('/settings/sync') }} />;
  }
  if (online === false) return <AppBanner message={t('sync.offlineBanner')} />;
  if (unreachable) return <AppBanner tone="warning" message={t('sync.serverUnreachable')} />;
  return null;
}
