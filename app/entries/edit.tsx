import { addDays, differenceInCalendarDays, startOfDay } from 'date-fns';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { AlertTriangle, Combine, Scissors, Trash2 } from 'lucide-react-native';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, View } from 'react-native';
import {
  AppBanner, AppButton, AppDateTimeField, AppIconButton, AppListGroup, AppScreen, AppText, ColorDot, InlineError, ScreenSection, showToast, SkeletonList,
} from '@/components/ui';
import { useEntity, useTimeEntries } from '@/features/data/hooks';
import { findOverlaps, mergeTimeEntries, saveTimeEntry } from '@/features/data/service';
import { usePremiumGate } from '@/features/premium/gate';
import { useLookups } from '@/features/data/lookups';
import { NotFoundState } from '@/features/forms/NotFound';
import { useDiscardGuard } from '@/features/forms/useDiscardGuard';
import { ActivityFields, parseTags } from '@/features/time-tracking/ActivityFields';
import { deleteEntryWithUndo } from '@/features/time-tracking/deleteEntry';
import { mergeCandidates, splitBounds } from '@/features/time-tracking/splitMerge';
import type { Activity, TimeEntry } from '@/services/api/contracts';
import { fromDayKey } from '@/utils/dates';
import { errorMessage } from '@/utils/errors';
import { formatDate, formatDuration, formatTime } from '@/utils/format';
import { haptics } from '@/utils/haptics';

function combine(day: Date, time: Date) {
  return new Date(day.getFullYear(), day.getMonth(), day.getDate(), time.getHours(), time.getMinutes(), 0, 0);
}

export default function EditEntry() {
  const { t } = useTranslation();
  // `start`, `end` (epoch ms) and `description` prefill a new entry (e.g. from a calendar event).
  const params = useLocalSearchParams<{ id?: string; date?: string; start?: string; end?: string; description?: string }>();
  const existing = useEntity('TimeEntry', params.id);
  if (params.id && !existing.data) {
    return <AppScreen back="close" title={t('entries.edit')}>{existing.isPending ? <SkeletonList /> : <NotFoundState />}</AppScreen>;
  }
  const prefill = params.start && params.end && Number(params.end) > Number(params.start)
    ? { start: Number(params.start), end: Number(params.end), description: params.description ?? '' } : undefined;
  return <EntryForm key={existing.data?.id ?? 'new'} entry={existing.data ?? undefined} date={params.date} prefill={prefill} />;
}

function EntryForm({ entry, date, prefill }: { entry?: TimeEntry; date?: string; prefill?: { start: number; end: number; description: string } }) {
  const { t } = useTranslation();
  const gate = usePremiumGate();
  const router = useRouter();
  const isTimer = entry?.source === 'Timer';
  const [day, setDay] = useState(() => (entry ? startOfDay(new Date(entry.startedAt)) : prefill ? startOfDay(new Date(prefill.start)) : date ? fromDayKey(date) : startOfDay(new Date())));
  const [startTime, setStartTime] = useState(() => {
    if (entry) return new Date(entry.startedAt);
    if (prefill) return new Date(prefill.start);
    const now = new Date(); now.setMinutes(now.getMinutes() - 60, 0, 0); return now;
  });
  const [endTime, setEndTime] = useState(() => {
    if (entry) return new Date(entry.endedAt);
    if (prefill) return new Date(prefill.end);
    const now = new Date(); now.setSeconds(0, 0); return now;
  });
  // Days between the start and the end (calendar events and long manual entries can span several days).
  const [endDayOffset] = useState(() => {
    const from = entry ? Date.parse(entry.startedAt) : prefill?.start;
    const to = entry ? Date.parse(entry.endedAt) : prefill?.end;
    return from != null && to != null ? Math.max(0, differenceInCalendarDays(to, from)) : 0;
  });
  const [activity, setActivity] = useState<Activity>(() => ({ ...entry?.activity, description: entry?.activity.description ?? prefill?.description ?? '' }));
  const [tagsText, setTagsText] = useState(() => (entry?.activity.tags ?? []).join(', '));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const snapshot = JSON.stringify({ day: day.getTime(), start: startTime.getHours() * 60 + startTime.getMinutes(), end: endTime.getHours() * 60 + endTime.getMinutes(), activity, tagsText });
  const [initial] = useState(snapshot);
  const { allowLeave } = useDiscardGuard(snapshot !== initial);

  const startMs = isTimer && entry ? Date.parse(entry.startedAt) : combine(day, startTime).getTime();
  let endMs = isTimer && entry ? Date.parse(entry.endedAt) : combine(addDays(day, endDayOffset), endTime).getTime();
  // An end time earlier than the start means the entry crosses midnight; the same time is an empty entry, not 24 hours.
  if (!isTimer && endMs < startMs) endMs = addDays(new Date(endMs), 1).getTime();
  const start = new Date(startMs);
  const end = new Date(endMs);
  const seconds = Math.max(0, (endMs - startMs) / 1000);
  const spanDays = differenceInCalendarDays(end, start);

  const neighbours = useTimeEntries({ from: startOfDay(addDays(start, -1)), until: startOfDay(addDays(end, 2)) });
  const overlaps = useMemo(() => findOverlaps(neighbours.data ?? [], startMs, endMs, entry?.id), [neighbours.data, startMs, endMs, entry?.id]);
  const lookups = useLookups();
  const dirty = snapshot !== initial;
  // Same activity, no overlap, close in time: offered for merging (only for the saved state of the entry).
  const candidates = useMemo(() => (entry ? mergeCandidates(entry, neighbours.data ?? []).slice(0, 5) : []), [entry, neighbours.data]);
  // Tracked time differs from the interval for paused timer entries and merged entries.
  const sameTimes = !!entry && startMs === Date.parse(entry.startedAt) && endMs === Date.parse(entry.endedAt);
  const tracked = sameTimes && entry ? entry.durationSeconds : seconds;

  const merge = (other: TimeEntry) => {
    if (!entry || !gate('splitMerge')) return;
    const [first, second] = Date.parse(entry.startedAt) <= Date.parse(other.startedAt) ? [entry, other] : [other, entry];
    const from = Date.parse(first.startedAt);
    const to = Math.max(Date.parse(first.endedAt), Date.parse(second.endedAt));
    const total = first.durationSeconds + second.durationSeconds;
    const gap = Math.max(0, (Date.parse(second.startedAt) - Date.parse(first.endedAt)) / 1000);
    const range = { from: formatTime(from), to: formatTime(to), total: formatDuration(total) };
    Alert.alert(t('entries.mergeTitle'), gap >= 60 ? t('entries.mergeMessage', { ...range, gap: formatDuration(gap) }) : t('entries.mergeMessageNoGap', range), [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('entries.merge'), onPress: () => {
          mergeTimeEntries([entry, other]).then(() => {
            haptics.success();
            showToast(t('entries.merged'), { tone: 'success' });
            allowLeave();
            router.back();
          }, err => showToast(errorMessage(err, t), { tone: 'error' }));
        },
      },
    ]);
  };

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
          {formatDuration(seconds)}{spanDays === 1 ? ` · ${t('entries.endsNextDay')}` : spanDays > 1 ? ` · ${t('entries.endsOn', { date: formatDate(end, 'long') })}` : ''}
        </AppText>
      </View>
      {tracked < seconds - 59 ? <AppText variant="footnote" tone="secondary">{t('entries.trackedNote', { tracked: formatDuration(tracked) })}</AppText> : null}
      {seconds <= 0 ? <AppText variant="footnote" tone="error">{t('entries.zeroLength')}</AppText> : null}
      {overlaps.length ? (
        <AppBanner icon={AlertTriangle} tone="warning" message={t('entries.overlapWarning', {
          count: overlaps.length, range: `${formatTime(overlaps[0].startedAt)} – ${formatTime(overlaps[0].endedAt)}`,
        })} />
      ) : null}
      <ActivityFields value={activity} onChange={setActivity} tagsText={tagsText} onTagsText={setTagsText} allowArchived={!!entry} />
      <InlineError error={error} />
      {entry && (splitBounds(entry) || candidates.length) ? (
        <ScreenSection>
          {dirty ? <AppText variant="footnote" tone="secondary">{t('entries.saveFirst')}</AppText> : null}
          {splitBounds(entry) ? (
            <AppButton label={t('entries.split')} icon={Scissors} variant="secondary" disabled={dirty}
              onPress={() => { if (gate('splitMerge')) router.push({ pathname: '/entries/split', params: { id: entry.id } }); }} />
          ) : null}
          {candidates.length ? (
            <AppListGroup header={t('entries.mergeable')} footer={t('entries.mergeHint')}>
              {candidates.map(other => (
                <View key={other.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingLeft: 16, paddingRight: 6, minHeight: 56 }}>
                  <ColorDot color={lookups.colorOf(other.activity)} />
                  <View style={{ flex: 1 }}>
                    <AppText numberOfLines={1}>{lookups.nameOf(other.activity, t('entries.untitled'))}</AppText>
                    <AppText variant="footnote" tone="secondary" tabular>
                      {formatTime(other.startedAt)} – {formatTime(other.endedAt)} · {formatDuration(other.durationSeconds, { compact: true })}
                    </AppText>
                  </View>
                  <AppIconButton icon={Combine} label={t('entries.merge')} variant="tinted" disabled={dirty} onPress={() => merge(other)} />
                </View>
              ))}
            </AppListGroup>
          ) : null}
        </ScreenSection>
      ) : null}
      {entry ? (
        <AppButton label={t('entries.delete')} icon={Trash2} variant="destructive" onPress={() => {
          allowLeave();
          deleteEntryWithUndo(entry, t).then(() => router.back(), err => showToast(errorMessage(err, t), { tone: 'error' }));
        }} />
      ) : null}
    </AppScreen>
  );
}

