import { useRouter } from 'expo-router';
import { Pencil, Play, Trash2, UploadCloud } from 'lucide-react-native';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';
import { AppText, confirmAction, showToast, SwipeableRow } from '@/components/ui';
import { deleteTimeEntry } from '@/features/data/service';
import type { Lookups } from '@/features/data/lookups';
import { useStartTimer } from '@/features/timer/components';
import type { Local } from '@/services/database/entities';
import type { TimeEntry } from '@/services/api/contracts';
import { useTheme } from '@/theme/ThemeProvider';
import { errorMessage } from '@/utils/errors';
import { formatDuration, formatTime } from '@/utils/format';

export function EntryRow({ entry, lookups }: { entry: Local<TimeEntry>; lookups: Lookups }) {
  const { t } = useTranslation();
  const router = useRouter();
  const { colors } = useTheme();
  const start = useStartTimer();
  const color = lookups.colorOf(entry.activity);
  const title = lookups.nameOf(entry.activity, t('entries.untitled'));
  const context = lookups.contextOf(entry.activity);
  const range = `${formatTime(entry.startedAt)} – ${formatTime(entry.endedAt)}`;
  const remove = () => confirmAction({
    title: t('entries.deleteTitle'), message: t('entries.deleteMessage'), confirmLabel: t('common.delete'), cancelLabel: t('common.cancel'),
    onConfirm: () => { deleteTimeEntry(entry).catch(error => showToast(errorMessage(error, t), { tone: 'error' })); },
  });
  return (
    <SwipeableRow
      leading={[{ label: t('entries.restart'), icon: Play, tone: 'accent', onPress: () => { void start(entry.activity); } }]}
      trailing={[
        { label: t('common.edit'), icon: Pencil, tone: 'warning', onPress: () => router.push({ pathname: '/entries/edit', params: { id: entry.id } }) },
        { label: t('common.delete'), icon: Trash2, tone: 'error', onPress: remove },
      ]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${title}, ${range}, ${formatDuration(entry.durationSeconds)}`}
        accessibilityHint={t('entries.editHint')}
        accessibilityActions={[{ name: 'restart', label: t('entries.restart') }, { name: 'delete', label: t('common.delete') }]}
        onAccessibilityAction={event => { if (event.nativeEvent.actionName === 'restart') void start(entry.activity); else remove(); }}
        onPress={() => router.push({ pathname: '/entries/edit', params: { id: entry.id } })}
        style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 11, minHeight: 56, backgroundColor: pressed ? colors.surfacePressed : colors.surface })}>
        <View style={{ width: 3, alignSelf: 'stretch', borderRadius: 2, backgroundColor: color }} />
        <View style={{ flex: 1, gap: 2 }}>
          <AppText numberOfLines={1}>{title}</AppText>
          <AppText variant="footnote" tone="secondary" numberOfLines={1}>{context ? `${range} · ${context}` : range}</AppText>
        </View>
        {entry.localPending ? <UploadCloud size={14} color={colors.textTertiary} accessibilityLabel={t('sync.pendingItem')} /> : null}
        <AppText variant="callout" weight="semibold" tabular>{formatDuration(entry.durationSeconds, { compact: true })}</AppText>
      </Pressable>
    </SwipeableRow>
  );
}
