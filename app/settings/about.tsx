import * as Application from 'expo-application';
import Constants from 'expo-constants';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { Logo } from '@/components/brand/Logo';
import { AppListGroup, AppListItem, AppScreen, AppText } from '@/components/ui';
import { getApiBaseUrl, useSession } from '@/services/api/session';

export default function AboutSettings() {
  const { t } = useTranslation();
  const signedIn = useSession(state => state.status === 'signedIn');
  let apiHost = '—';
  try { apiHost = new URL(getApiBaseUrl()).host; } catch { /* misconfigured build: shown as a dash */ }
  const environment = (Constants.expoConfig?.extra as { appEnv?: string } | undefined)?.appEnv ?? 'development';
  return (
    <AppScreen back="back" title={t('settings.about.title')}>
      <View style={{ alignItems: 'center', gap: 8, paddingVertical: 16 }}>
        <Logo size={56} />
        <AppText variant="title">LifeTracker</AppText>
        <AppText tone="secondary" align="center">{t('welcome.slogan')}</AppText>
      </View>
      <AppListGroup>
        <AppListItem title={t('settings.about.version')} value={Application.nativeApplicationVersion ?? Constants.expoConfig?.version ?? '—'} />
        <AppListItem title={t('settings.about.build')} value={Application.nativeBuildVersion ?? '—'} />
        <AppListItem title={t('settings.about.environment')} value={environment} />
        {signedIn ? <AppListItem title={t('settings.about.server')} value={apiHost} /> : null}
      </AppListGroup>
      <AppText variant="footnote" tone="tertiary">{t('settings.about.privacy')}</AppText>
    </AppScreen>
  );
}
