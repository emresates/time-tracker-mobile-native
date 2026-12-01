import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { MonitorSmartphone } from 'lucide-react-native';
import { useTranslation } from 'react-i18next';
import { Alert } from 'react-native';
import { AppBadge, AppButton, AppErrorState, AppListGroup, AppListItem, AppScreen, InlineError, SkeletonList, showToast } from '@/components/ui';
import { logout } from '@/features/auth/account';
import { auth } from '@/services/api';
import { useSession } from '@/services/api/session';
import { errorMessage } from '@/utils/errors';
import { formatDate } from '@/utils/format';

export default function SessionsSettings() {
  const { t } = useTranslation();
  const client = useQueryClient();
  const current = useSession(state => state.tokens?.sessionId);
  const sessions = useQuery({ queryKey: ['sessions'], queryFn: auth.sessions });
  const revoke = useMutation({
    mutationFn: (id: string) => auth.revokeSession(id),
    onSuccess: () => client.invalidateQueries({ queryKey: ['sessions'] }),
  });
  return (
    <AppScreen back="back" title={t('settings.sessions.title')}>
      {sessions.isPending ? <SkeletonList rows={3} /> : sessions.isError ? <AppErrorState error={sessions.error} onRetry={() => void sessions.refetch()} /> : (
        <AppListGroup footer={t('settings.sessions.hint')}>
          {(sessions.data ?? []).map(session => (
            <AppListItem key={session.id} icon={MonitorSmartphone} title={session.deviceName}
              subtitle={t('settings.sessions.signedIn', { date: formatDate(session.createdAt, 'medium') })}
              trailing={session.id === current ? <AppBadge label={t('settings.sessions.thisDevice')} tone="accent" /> : undefined}
              onPress={session.id === current ? undefined : () => Alert.alert(t('settings.sessions.revokeTitle'), t('settings.sessions.revokeBody', { device: session.deviceName }), [
                { text: t('common.cancel'), style: 'cancel' },
                { text: t('settings.sessions.revoke'), style: 'destructive', onPress: () => revoke.mutate(session.id) },
              ])} />
          ))}
        </AppListGroup>
      )}
      <InlineError error={revoke.error} />
      <AppButton label={t('settings.sessions.logoutAll')} variant="destructive" fullWidth onPress={() => Alert.alert(t('settings.sessions.logoutAll'), t('settings.sessions.logoutAllBody'), [
        { text: t('common.cancel'), style: 'cancel' },
        { text: t('settings.sessions.logoutAll'), style: 'destructive', onPress: () => { logout({ everywhere: true }).catch(error => showToast(errorMessage(error, t), { tone: 'error' })); } },
      ])} />
    </AppScreen>
  );
}
