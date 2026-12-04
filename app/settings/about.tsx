import * as Application from 'expo-application';
import Constants from 'expo-constants';
import { Database, FileText, ShieldCheck, Sparkles, Trash2 } from 'lucide-react-native';
import { useRouter } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, View } from 'react-native';
import { Logo } from '@/components/brand/Logo';
import { AppListGroup, AppListItem, AppScreen, AppText, showToast } from '@/components/ui';
import { hasDemoData, removeDemoData, seedDemoData } from '@/features/demo/seed';
import { errorMessage } from '@/utils/errors';
import { getApiBaseUrl, useSession } from '@/services/api/session';
import { legalUrl, openLegal } from '@/utils/legal';

export default function AboutSettings() {
  const { t, i18n } = useTranslation();
  const router = useRouter();
  const signedIn = useSession(state => state.status === 'signedIn');
  let apiHost = '—';
  try { apiHost = new URL(getApiBaseUrl()).host; } catch { /* misconfigured build: shown as a dash */ }
  const environment = (Constants.expoConfig?.extra as { appEnv?: string } | undefined)?.appEnv ?? 'development';
  return (
    <AppScreen back="back" title={t('settings.about.title')}>
      <View style={{ alignItems: 'center', gap: 8, paddingVertical: 16 }}>
        <Logo size={56} />
        <AppText variant="title">Timelance</AppText>
        <AppText tone="secondary" align="center">{t('welcome.slogan')}</AppText>
      </View>
      <AppListGroup>
        <AppListItem title={t('settings.about.version')} value={Application.nativeApplicationVersion ?? Constants.expoConfig?.version ?? '—'} />
        <AppListItem title={t('settings.about.build')} value={Application.nativeBuildVersion ?? '—'} />
        <AppListItem title={t('settings.about.environment')} value={environment} />
        {signedIn ? <AppListItem title={t('settings.about.server')} value={apiHost} /> : null}
      </AppListGroup>
      {signedIn ? (
        <AppListGroup>
          <AppListItem icon={Sparkles} title={t('whatsNew.title')} onPress={() => router.push('/whats-new')} />
        </AppListGroup>
      ) : null}
      {legalUrl('privacy') ? (
        <AppListGroup>
          <AppListItem icon={ShieldCheck} title={t('auth.legal.privacy')} onPress={() => openLegal('privacy', i18n.language)} />
          <AppListItem icon={FileText} title={t('auth.legal.terms')} onPress={() => openLegal('terms', i18n.language)} />
        </AppListGroup>
      ) : null}
      <AppText variant="footnote" tone="tertiary">{t('settings.about.privacy')}</AppText>
      {__DEV__ && signedIn ? <DemoData /> : null}
    </AppScreen>
  );
}

/** Development builds only: fill this account with demo data for screenshots, or remove it again. */
function DemoData() {
  const { t } = useTranslation();
  const client = useQueryClient();
  const [busy, setBusy] = useState(false);
  const seeded = useQuery({ queryKey: ['demo', 'seeded'], queryFn: hasDemoData });
  const run = (action: () => Promise<number>, done: string) => {
    setBusy(true);
    action().then(count => {
      showToast(t(done as 'settings.about.demo.loaded', { count }), { tone: 'success' });
      void client.invalidateQueries();
    }, error => showToast(errorMessage(error, t), { tone: 'error' })).finally(() => setBusy(false));
  };
  const load = () => Alert.alert(t('settings.about.demo.loadTitle'), t('settings.about.demo.loadBody'), [
    { text: t('common.cancel'), style: 'cancel' },
    { text: t('settings.about.demo.load'), onPress: () => run(() => seedDemoData(), 'settings.about.demo.loaded') },
  ]);
  const remove = () => Alert.alert(t('settings.about.demo.removeTitle'), t('settings.about.demo.removeBody'), [
    { text: t('common.cancel'), style: 'cancel' },
    { text: t('settings.about.demo.remove'), style: 'destructive', onPress: () => run(removeDemoData, 'settings.about.demo.removed') },
  ]);
  return (
    <AppListGroup header={t('settings.about.demo.header')} footer={t('settings.about.demo.hint')}>
      <AppListItem icon={Database} title={t('settings.about.demo.load')} disabled={busy} onPress={load} />
      {seeded.data ? <AppListItem icon={Trash2} title={t('settings.about.demo.remove')} destructive disabled={busy} onPress={remove} /> : null}
    </AppListGroup>
  );
}
