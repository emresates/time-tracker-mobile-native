import { useLocalSearchParams, useRouter } from 'expo-router';
import { Play } from 'lucide-react-native';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AppButton, AppListGroup, AppListItem, AppScreen, ColorDot } from '@/components/ui';
import { useTimeEntries } from '@/features/data/hooks';
import { useLookups } from '@/features/data/lookups';
import { ActivityFields, parseTags } from '@/features/time-tracking/ActivityFields';
import { useStartTimer } from '@/features/timer/components';
import { useTimerStore } from '@/features/timer/engine';
import type { Activity } from '@/services/api/contracts';
import { formatDuration } from '@/utils/format';

export default function StartTimer() {
  const { t } = useTranslation();
  const router = useRouter();
  const params = useLocalSearchParams<{ projectId?: string; taskId?: string; categoryId?: string; description?: string }>();
  const [activity, setActivity] = useState<Activity>({
    projectId: params.projectId ?? null, projectTaskId: params.taskId ?? null, categoryId: params.categoryId ?? null, description: params.description ?? '',
  });
  const [tagsText, setTagsText] = useState('');
  const busy = useTimerStore(state => state.busy);
  const start = useStartTimer();
  // Recent distinct activities come from the latest entries only.
  const entries = useTimeEntries({ limit: 200 });
  const lookups = useLookups();

  // Distinct recent activities, newest first: one tap restarts a previous activity.
  const recent = useMemo(() => {
    const seen = new Set<string>();
    const result: { activity: Activity; seconds: number }[] = [];
    for (const entry of entries.data ?? []) {
      const key = [entry.activity.projectId, entry.activity.projectTaskId, entry.activity.categoryId, entry.activity.description?.trim()].join('|');
      if (seen.has(key)) continue;
      seen.add(key);
      result.push({ activity: entry.activity, seconds: entry.durationSeconds });
      if (result.length === 6) break;
    }
    return result;
  }, [entries.data]);

  const go = async (next: Activity) => {
    const started = await start(next);
    if (started) router.replace('/timer');
  };

  return (
    <AppScreen back="close" title={t('timer.startNew')}
      footer={<AppButton label={t('timer.start')} icon={Play} size="lg" loading={busy} fullWidth
        onPress={() => void go({ ...activity, description: activity.description?.trim() || null, tags: parseTags(tagsText) })} />}>
      <ActivityFields value={activity} onChange={setActivity} tagsText={tagsText} onTagsText={setTagsText} />
      {recent.length ? (
        <AppListGroup header={t('timer.recent')}>
          {recent.map(item => (
            <AppListItem key={[item.activity.projectId, item.activity.projectTaskId, item.activity.description].join('|')}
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
