import { addDays, startOfDay } from 'date-fns';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { AlertTriangle, Trash2 } from 'lucide-react-native';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { AppBanner, AppButton, AppDateTimeField, AppScreen, AppText, InlineError, showToast, SkeletonList } from '@/components/ui';
import { useEntity, useTimeEntries } from '@/features/data/hooks';
import { findOverlaps, saveTimeEntry } from '@/features/data/service';
import { NotFoundState } from '@/features/forms/NotFound';
import { useDiscardGuard } from '@/features/forms/useDiscardGuard';
import { ActivityFields, parseTags } from '@/features/time-tracking/ActivityFields';
import { deleteEntryWithUndo } from '@/features/time-tracking/deleteEntry';
import type { Activity, TimeEntry } from '@/services/api/contracts';
import { fromDayKey } from '@/utils/dates';
import { errorMessage } from '@/utils/errors';
import { formatDuration, formatTime } from '@/utils/format';
import { haptics } from '@/utils/haptics';

function combine(day: Date, time: Date) {
  return new Date(day.getFullYear(), day.getMonth(), day.getDate(), time.getHours(), time.getMinutes(), 0, 0);
}

export default function EditEntry() {
  const { t } = useTranslation();
  const params = useLocalSearchParams<{ id?: string; date?: string }>();
  const existing = useEntity('TimeEntry', params.id);
  if (params.id && !existing.data) {
    return <AppScreen back="close" title={t('entries.edit')}>{existing.isPending ? <SkeletonList /> : <NotFoundState />}</AppScreen>;
  }
  return <EntryForm key={existing.data?.id ?? 'new'} entry={existing.data ?? undefined} date={params.date} />;
}

function EntryForm({ entry, date }: { entry?: TimeEntry; date?: string }) {
  const { t } = useTranslation();
  const router = useRouter();
  const isTimer = entry?.source === 'Timer';
  const [day, setDay] = useState(() => (entry ? startOfDay(new Date(entry.startedAt)) : date ? fromDayKey(date) : startOfDay(new Date())));
  const [startTime, setStartTime] = useState(() => {
    if (entry) return new Date(entry.startedAt);
    const now = new Date(); now.setMinutes(now.getMinutes() - 60, 0, 0); return now;
  });
  const [endTime, setEndTime] = useState(() => {
    if (entry) return new Date(entry.endedAt);
    const now = new Date(); now.setSeconds(0, 0); return now;
  });
  const [activity, setActivity] = useState<Activity>(() => ({ ...entry?.activity, description: entry?.activity.description ?? '' }));
  const [tagsText, setTagsText] = useState(() => (entry?.activity.tags ?? []).join(', '));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const snapshot = JSON.stringify({ day: day.getTime(), start: startTime.getHours() * 60 + startTime.getMinutes(), end: endTime.getHours() * 60 + endTime.getMinutes(), activity, tagsText });
  const [initial] = useState(snapshot);
  const { allowLeave } = useDiscardGuard(snapshot !== initial);

  const startMs = isTimer && entry ? Date.parse(entry.startedAt) : combine(day, startTime).getTime();
  let endMs = isTimer && entry ? Date.parse(entry.endedAt) : combine(day, endTime).getTime();
  // An end time earlier than the start means the entry crosses midnight; the same time is an empty entry, not 24 hours.
  if (!isTimer && endMs < startMs) endMs = addDays(new Date(endMs), 1).getTime();
  const start = new Date(startMs);
  const end = new Date(endMs);
  const seconds = Math.max(0, (endMs - startMs) / 1000);

  const neighbours = useTimeEntries({ from: startOfDay(addDays(start, -1)), until: startOfDay(addDays(end, 2)) });
  const overlaps = useMemo(() => findOverlaps(neighbours.data ?? [], startMs, endMs, entry?.id), [neighbours.data, startMs, endMs, entry?.id]);

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      await saveTimeEntry({
        startedAt: start.toISOString(), endedAt: end.toISOString(),
        activity: { ...activity, description: activity.description?.trim() || null, tags: parseTags(tagsText) },
      }, entry);
      haptics.success();
      allowLeave();
      router.back();
    } catch (err) {
      setError(err);
    } finally {
      setSaving(false);
    }
  };

  return (
    <AppScreen back="close" title={entry ? t('entries.edit') : t('entries.add')}
      footer={<AppButton label={t('common.save')} size="lg" loading={saving} fullWidth onPress={save} disabled={seconds <= 0} />}>
      {isTimer ? <AppBanner message={t('entries.timerFixed')} /> : null}
      <AppDateTimeField label={t('fields.date')} mode="date" value={isTimer ? start : day} maximumDate={new Date()}
        onChange={next => setDay(startOfDay(next))} disabled={isTimer} />
      <View style={{ flexDirection: 'row', gap: 12 }}>
        <AppDateTimeField label={t('fields.start')} mode="time" value={start} onChange={setStartTime} disabled={isTimer} />
        <AppDateTimeField label={t('fields.end')} mode="time" value={end} onChange={setEndTime} disabled={isTimer} />
      </View>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        <AppText variant="footnote" tone="secondary">{t('fields.duration')}</AppText>
        <AppText variant="footnote" weight="semibold" tabular>
          {formatDuration(seconds)}{end.getDate() !== start.getDate() ? ` · ${t('entries.endsNextDay')}` : ''}
        </AppText>
      </View>
      {seconds <= 0 ? <AppText variant="footnote" tone="error">{t('entries.zeroLength')}</AppText> : null}
      {overlaps.length ? (
        <AppBanner icon={AlertTriangle} tone="warning" message={t('entries.overlapWarning', {
          count: overlaps.length, range: `${formatTime(overlaps[0].startedAt)} – ${formatTime(overlaps[0].endedAt)}`,
        })} />
      ) : null}
      <ActivityFields value={activity} onChange={setActivity} tagsText={tagsText} onTagsText={setTagsText} allowArchived={!!entry} />
      <InlineError error={error} />
      {entry ? (
        <AppButton label={t('entries.delete')} icon={Trash2} variant="destructive" onPress={() => {
          allowLeave();
          deleteEntryWithUndo(entry, t).then(() => router.back(), err => showToast(errorMessage(err, t), { tone: 'error' }));
        }} />
      ) : null}
    </AppScreen>
  );
}

