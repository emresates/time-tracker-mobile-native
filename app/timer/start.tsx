import { useLocalSearchParams, useRouter } from 'expo-router';
import { ArrowLeftRight, Play } from 'lucide-react-native';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AppBanner, AppButton, AppListGroup, AppListItem, AppScreen, ColorDot, showToast } from '@/components/ui';
import { useTimeEntries } from '@/features/data/hooks';
import { TourHint } from '@/features/help/components';
import { useLookups } from '@/features/data/lookups';
import { parseTags } from '@/features/time-tracking/ActivityFields';
import { QuickActivityFields, useQuickActivity } from '@/features/time-tracking/QuickActivityFields';
import { useStartTimer } from '@/features/timer/components';
import { isActive, switchActivity, timerActivity, useTimerStore } from '@/features/timer/engine';
import type { Activity } from '@/services/api/contracts';
import { errorMessage } from '@/utils/errors';
import { formatDuration } from '@/utils/format';

export default function StartTimer() {
  const { t } = useTranslation();
  const router = useRouter();
  const params = useLocalSearchParams<{ projectId?: string; taskId?: string; categoryId?: string; description?: string }>();
  const [activity, setActivity] = useQuickActivity({
    projectId: params.projectId, projectTaskId: params.taskId, categoryId: params.categoryId, description: params.description,
  });
  const [tagsText, setTagsText] = useState('');
  const busy = useTimerStore(state => state.busy);
  // With a timer running this screen switches activities: the running entry is saved and the new one starts at once.
  const running = useTimerStore(state => (isActive(state.snapshot) ? state.snapshot : null));
  const switching = !!running;
  const start = useStartTimer();
  // Recent distinct activities come from the latest entries only.
  const entries = useTimeEntries({ limit: 200 });
  const lookups = useLookups();

  // Distinct recent activities, newest first: one tap restarts a previous activity.
  const recent = useMemo(() => {
    const seen = new Set<string>();
    const result: { key: string; activity: Activity; seconds: number }[] = [];
    for (const entry of entries.data ?? []) {
      const key = [entry.activity.projectId, entry.activity.projectTaskId, entry.activity.categoryId, entry.activity.description?.trim()].join('|');
      if (seen.has(key)) continue;
      seen.add(key);
      result.push({ key, activity: entry.activity, seconds: entry.durationSeconds });
      if (result.length === 6) break;
    }
    return result;
  }, [entries.data]);

  const go = async (next: Activity) => {
    if (running) {
      const previous = lookups.nameOf(timerActivity(running), t('entries.untitled'));
      try {
        await switchActivity(next);
        showToast(t('timer.switched', { previous, next: lookups.nameOf(next, t('entries.untitled')) }), { tone: 'success' });
        // Back to where the switch was opened (Today's timer card or the full-screen timer, which now shows the new
        // activity); opening /timer again would stack a second timer screen on top of the first.
        router.back();
      } catch (error) {
        showToast(errorMessage(error, t), { tone: 'error' });
      }
      return;
    }
    const started = await start(next);
    if (started) router.replace('/timer');
  };

  return (
    <AppScreen back="close" title={switching ? t('timer.switch') : t('timer.startNew')}
      footer={<AppButton label={switching ? t('timer.switchAction') : t('timer.start')} icon={switching ? ArrowLeftRight : Play} size="lg" loading={busy} fullWidth
        onPress={() => void go({ ...activity, description: activity.description?.trim() || null, tags: parseTags(tagsText) })} />}>
      <TourHint step="timer" />
      {running ? (
        <AppBanner icon={ArrowLeftRight} message={`${t('timer.current', { name: lookups.nameOf(timerActivity(running), t('entries.untitled')) })}. ${t('timer.switchHint')}`} />
      ) : null}
      <QuickActivityFields value={activity} onChange={setActivity} tagsText={tagsText} onTagsText={setTagsText} />
      {recent.length ? (
        <AppListGroup header={t('timer.recent')}>
          {recent.map(item => (
            <AppListItem key={item.key}
              title={lookups.nameOf(item.activity, t('entries.untitled'))}
              subtitle={lookups.contextOf(item.activity) || undefined}
              leading={<ColorDot color={lookups.colorOf(item.activity)} />}
              value={formatDuration(item.seconds, { compact: true })}
              chevron={false}
              accessibilityHint={t('timer.restartHint')}
              onPress={() => void go(item.activity)} />
          ))}
        </AppListGroup>
      ) : null}
    </AppScreen>
  );
}
