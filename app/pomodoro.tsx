import { useRouter } from 'expo-router';
import { Play } from 'lucide-react-native';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import {
  AppButton, AppListGroup, AppListItem, AppNumberStepper, AppScreen, AppSegmentedControl, AppSwitch, AppText, ScreenSection,
} from '@/components/ui';
import { useTimeEntries } from '@/features/data/hooks';
import { TourHint } from '@/features/help/components';
import { useStartPomodoro } from '@/features/focus/components';
import { POMODORO_TAG, savePomodoroConfig, usePomodoro, type PomodoroConfig } from '@/features/focus/pomodoro';
import { parseTags } from '@/features/time-tracking/ActivityFields';
import { QuickActivityFields, useQuickActivity } from '@/features/time-tracking/QuickActivityFields';
import { formatDuration } from '@/utils/format';
import { ProBadge } from '@/features/premium/components';
import { usePremiumGate } from '@/features/premium/gate';
import { usePremium } from '@/features/premium/state';

type Preset = 'classic' | 'long' | 'deep' | 'custom';
const presets: Record<Exclude<Preset, 'custom'>, Pick<PomodoroConfig, 'focusMinutes' | 'shortBreakMinutes' | 'longBreakMinutes'>> = {
  classic: { focusMinutes: 25, shortBreakMinutes: 5, longBreakMinutes: 15 },
  long: { focusMinutes: 50, shortBreakMinutes: 10, longBreakMinutes: 30 },
  deep: { focusMinutes: 90, shortBreakMinutes: 20, longBreakMinutes: 30 },
};
const presetOf = (config: PomodoroConfig): Preset =>
  (Object.entries(presets).find(([, value]) => value.focusMinutes === config.focusMinutes
    && value.shortBreakMinutes === config.shortBreakMinutes && value.longBreakMinutes === config.longBreakMinutes)?.[0] as Preset) ?? 'custom';

/** Sets up a pomodoro: what to focus on, the rhythm, and today's focus time. */
export default function PomodoroSetup() {
  const { t } = useTranslation();
  const router = useRouter();
  const stored = usePomodoro(state => state.config);
  const active = usePomodoro(state => state.session);
  const [config, setConfig] = useState(stored);
  const [custom, setCustom] = useState(presetOf(stored) === 'custom');
  const [activity, setActivity] = useQuickActivity();
  const [tagsText, setTagsText] = useState('');
  const [starting, setStarting] = useState(false);
  const start = useStartPomodoro();
  const set = (patch: Partial<PomodoroConfig>) => setConfig(current => ({ ...current, ...patch }));
  const premium = usePremium();
  const gate = usePremiumGate();

  const [todayStart] = useState(() => { const day = new Date(); day.setHours(0, 0, 0, 0); return day; });
  const entries = useTimeEntries({ from: todayStart });
  const focusToday = useMemo(() => (entries.data ?? [])
    .filter(entry => entry.activity.tags?.includes(POMODORO_TAG))
    .reduce((sum, entry) => sum + entry.durationSeconds, 0), [entries.data]);

  // Free plan: the classic 25/5 rhythm (a rhythm saved while Premium falls back to it).
  const preset = !premium ? 'classic' : custom ? 'custom' : presetOf(config);
  const effective = premium ? config : { ...config, ...presets.classic };
  const go = async () => {
    setStarting(true);
    try {
      await savePomodoroConfig(effective);
      const ok = await start({ ...activity, description: activity.description?.trim() || null, tags: parseTags(tagsText) }, effective);
      if (ok) router.replace('/focus');
    } finally {
      setStarting(false);
    }
  };

  if (active) {
    return (
      <AppScreen back="close" title={t('focus.pomodoro')}>
        <AppText tone="secondary">{t('focus.alreadyRunning')}</AppText>
        <AppButton label={t('focus.open')} onPress={() => router.replace('/focus')} />
      </AppScreen>
    );
  }

  return (
    <AppScreen back="close" title={t('focus.pomodoro')}
      footer={<AppButton label={t('focus.startPomodoro')} icon={Play} size="lg" loading={starting} fullWidth onPress={() => void go()} />}>
      <TourHint step="pomodoro" />
      <AppText tone="secondary">{t('focus.intro')}</AppText>
      <ScreenSection title={t('focus.rhythm')}>
        <AppSegmentedControl<Preset> value={preset} onChange={value => {
          if (value !== 'classic' && !gate('pomodoroCustom')) return;
          setCustom(value === 'custom');
          if (value !== 'custom') set(presets[value]);
        }} options={[
          { value: 'classic', label: '25/5' }, { value: 'long', label: '50/10' }, { value: 'deep', label: '90/20' },
          { value: 'custom', label: t('focus.custom') },
        ]} />
        {preset === 'custom' ? (
          <View style={{ gap: 12 }}>
            <AppNumberStepper label={t('focus.focusLength')} value={config.focusMinutes} min={5} max={180}
              onChange={focusMinutes => set({ focusMinutes })} format={value => t('focus.minutes', { count: value })} />
            <AppNumberStepper label={t('focus.shortBreakLength')} value={config.shortBreakMinutes} min={1} max={60}
              onChange={shortBreakMinutes => set({ shortBreakMinutes })} format={value => t('focus.minutes', { count: value })} />
            <AppNumberStepper label={t('focus.longBreakLength')} value={config.longBreakMinutes} min={1} max={120}
              onChange={longBreakMinutes => set({ longBreakMinutes })} format={value => t('focus.minutes', { count: value })} />
          </View>
        ) : (
          <AppText variant="footnote" tone="secondary">
            {t('focus.rhythmSummary', { focus: effective.focusMinutes, short: effective.shortBreakMinutes, long: effective.longBreakMinutes })}
          </AppText>
        )}
        {premium ? null : (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <ProBadge />
            <AppText variant="footnote" tone="tertiary" style={{ flex: 1 }}>{t('premium.features.pomodoroCustom.body')}</AppText>
          </View>
        )}
        <AppNumberStepper label={t('focus.longBreakEvery')} value={config.longBreakEvery} min={1} max={12}
          onChange={longBreakEvery => set({ longBreakEvery })} format={value => t('focus.everyNth', { count: value })} />
      </ScreenSection>
      <AppListGroup footer={t('focus.autoStartHint')}>
        <AppListItem title={t('focus.autoStartBreaks')} chevron={false}
          trailing={<AppSwitch label={t('focus.autoStartBreaks')} value={config.autoStartBreaks} onValueChange={autoStartBreaks => set({ autoStartBreaks })} />} />
        <AppListItem title={t('focus.autoStartFocus')} chevron={false}
          trailing={<AppSwitch label={t('focus.autoStartFocus')} value={config.autoStartFocus} onValueChange={autoStartFocus => set({ autoStartFocus })} />} />
      </AppListGroup>
      <ScreenSection title={t('focus.what')}>
        <QuickActivityFields value={activity} onChange={setActivity} tagsText={tagsText} onTagsText={setTagsText} />
      </ScreenSection>
      <AppListGroup footer={t('focus.savedAsEntries')}>
        <AppListItem title={t('focus.focusToday')} value={formatDuration(focusToday)} chevron={false} />
      </AppListGroup>
    </AppScreen>
  );
}
