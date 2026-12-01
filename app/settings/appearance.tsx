import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { AppListGroup, AppRadio, AppScreen, AppSwitch, AppText } from '@/components/ui';
import { usePreferences, type ThemePreference } from '@/stores/preferences';

function ToggleRow({ title, subtitle, value, onChange }: { title: string; subtitle?: string; value: boolean; onChange: (value: boolean) => void }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 12 }}>
      <View style={{ flex: 1, gap: 2 }}>
        <AppText>{title}</AppText>
        {subtitle ? <AppText variant="footnote" tone="secondary">{subtitle}</AppText> : null}
      </View>
      <AppSwitch label={title} value={value} onValueChange={onChange} />
    </View>
  );
}

export default function AppearanceSettings() {
  const { t } = useTranslation();
  const preferences = usePreferences();
  return (
    <AppScreen back="back" title={t('settings.appearance.title')}>
      <AppListGroup header={t('settings.appearance.theme')} footer={t('settings.appearance.localOnly')}>
        {(['system', 'light', 'dark'] as ThemePreference[]).map(value => (
          <AppRadio key={value} label={t(`settings.appearance.themes.${value}`)} selected={preferences.theme === value} onPress={() => preferences.update({ theme: value })} />
        ))}
      </AppListGroup>
      <AppListGroup header={t('settings.appearance.motion')}>
        <ToggleRow title={t('settings.appearance.reduceMotion')} subtitle={t('settings.appearance.reduceMotionHint')}
          value={preferences.reduceMotion} onChange={reduceMotion => preferences.update({ reduceMotion })} />
        <ToggleRow title={t('settings.appearance.haptics')} value={preferences.haptics} onChange={haptics => preferences.update({ haptics })} />
      </AppListGroup>
    </AppScreen>
  );
}
