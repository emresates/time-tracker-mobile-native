import { useLocalSearchParams, useRouter } from 'expo-router';
import { Scissors } from 'lucide-react-native';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { AppBanner, AppButton, AppDateTimeField, AppScreen, AppText, ColorDot, InlineError, showToast, SkeletonList } from '@/components/ui';
import { splitTimeEntry } from '@/features/data/service';
import { useEntity } from '@/features/data/hooks';
import { useLookups } from '@/features/data/lookups';
import { NotFoundState } from '@/features/forms/NotFound';
import { parseTags } from '@/features/time-tracking/ActivityFields';
import { QuickActivityFields, useQuickActivity } from '@/features/time-tracking/QuickActivityFields';
import { splitBounds } from '@/features/time-tracking/splitMerge';
import type { TimeEntry } from '@/services/api/contracts';
import { useTheme } from '@/theme/ThemeProvider';
import { formatDuration, formatTime } from '@/utils/format';
import { haptics } from '@/utils/haptics';

export default function SplitEntry() {
  const { t } = useTranslation();
  const { id } = useLocalSearchParams<{ id: string }>();
  const entry = useEntity('TimeEntry', id);
  if (!entry.data) {
    return <AppScreen back="close" title={t('entries.split')}>{entry.isPending ? <SkeletonList /> : <NotFoundState />}</AppScreen>;
  }
  return <SplitForm entry={entry.data} />;
}

/** A clock time picked in the picker, placed on whichever day of the entry keeps it inside the entry. */
function placeInEntry(picked: Date, start: number, end: number) {
  for (const offset of [0, 1, -1, 2]) {
    const day = new Date(start);
    day.setDate(day.getDate() + offset);
    const candidate = new Date(day.getFullYear(), day.getMonth(), day.getDate(), picked.getHours(), picked.getMinutes(), 0, 0).getTime();
    if (candidate > start && candidate < end) return candidate;
  }
  return null;
}

function SplitForm({ entry }: { entry: TimeEntry }) {
  const { t } = useTranslation();
  const router = useRouter();
  const theme = useTheme();
  const lookups = useLookups();
  const start = Date.parse(entry.startedAt);
  const end = Date.parse(entry.endedAt);
  const bounds = splitBounds(entry);
  // Default: the middle, on a 5 minute mark.
  const [at, setAt] = useState(() => {
    const middle = Math.round((start + (end - start) / 2) / 300_000) * 300_000;
    return bounds ? Math.min(bounds.max, Math.max(bounds.min, middle)) : start;
  });
  const [activity, setActivity] = useQuickActivity({ projectId: entry.activity.projectId, categoryId: entry.activity.categoryId });
  const [tagsText, setTagsText] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const inRange = !!bounds && at >= bounds.min && at <= bounds.max;
  const firstSeconds = Math.floor(entry.durationSeconds * (at - start) / Math.max(1, end - start));
  const secondSeconds = entry.durationSeconds - firstSeconds;
  const firstColor = lookups.colorOf(entry.activity);
  const secondColor = lookups.colorOf(activity);

  const split = async () => {
    setSaving(true);
    setError(null);
    try {
      await splitTimeEntry(entry, at, { ...activity, description: activity.description?.trim() || null, tags: parseTags(tagsText) });
      haptics.success();
      showToast(t('entries.splitDone'), { tone: 'success' });
      // Close this screen and the edit screen below it (its form still shows the entry before the split).
      router.dismiss(2);
    } catch (err) {
      setError(err);
    } finally {
      setSaving(false);
    }
  };

  if (!bounds) {
    return <AppScreen back="close" title={t('entries.split')}><AppBanner message={t('entries.splitTooShort')} /></AppScreen>;
  }
  const fraction = (at - start) / (end - start);
  return (
    <AppScreen back="close" title={t('entries.split')}
      footer={<AppButton label={t('entries.splitAction')} icon={Scissors} size="lg" fullWidth loading={saving} disabled={!inRange} onPress={() => void split()} />}>
      <AppText tone="secondary">{t('entries.splitHint')}</AppText>

      {/* The two parts on the entry's time line. */}
      <View style={{ gap: 8 }}>
        <View style={{ flexDirection: 'row', height: 10, borderRadius: 5, overflow: 'hidden', gap: 2 }}>
          <View style={{ flex: Math.max(0.001, fraction), backgroundColor: firstColor }} />
          <View style={{ flex: Math.max(0.001, 1 - fraction), backgroundColor: secondColor }} />
        </View>
        <Part color={firstColor} label={t('entries.firstPart')} name={lookups.nameOf(entry.activity, t('entries.untitled'))}
          range={`${formatTime(start)} – ${formatTime(at)}`} seconds={firstSeconds} />
        <Part color={secondColor} label={t('entries.secondPart')} name={lookups.nameOf(activity, t('entries.untitled'))}
          range={`${formatTime(at)} – ${formatTime(end)}`} seconds={secondSeconds} />
      </View>

      <AppDateTimeField label={t('entries.splitAt')} mode="time" value={new Date(at)}
        onChange={picked => { const placed = placeInEntry(picked, start, end); if (placed !== null) setAt(placed); else setAt(picked.getTime()); }} />
      {!inRange ? (
        <AppText variant="footnote" tone="error">{t('entries.splitOutOfRange', { from: formatTime(bounds.min), to: formatTime(bounds.max) })}</AppText>
      ) : null}

      <AppText variant="headline" style={{ color: theme.colors.text }}>{t('entries.secondActivity')}</AppText>
      <QuickActivityFields value={activity} onChange={setActivity} tagsText={tagsText} onTagsText={setTagsText} />
      <InlineError error={error} />
    </AppScreen>
  );
}

function Part({ color, label, name, range, seconds }: { color: string; label: string; name: string; range: string; seconds: number }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }} accessible accessibilityLabel={`${label}: ${name}, ${range}, ${formatDuration(seconds)}`}>
      <ColorDot color={color} />
      <View style={{ flex: 1 }}>
        <AppText variant="caption" tone="secondary">{label}</AppText>
        <AppText numberOfLines={1}>{name}</AppText>
      </View>
      <View style={{ alignItems: 'flex-end' }}>
        <AppText variant="subhead" weight="semibold" tabular>{formatDuration(seconds, { compact: true })}</AppText>
        <AppText variant="caption" tone="tertiary" tabular>{range}</AppText>
      </View>
    </View>
  );
}
