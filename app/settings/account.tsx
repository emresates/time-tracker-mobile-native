import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert } from 'react-native';
import { AppBadge, AppButton, AppInput, AppListGroup, AppListItem, AppScreen, InlineError, ScreenSection, showToast } from '@/components/ui';
import { changePassword, deleteAccount } from '@/features/auth/account';
import { useProfile } from '@/features/data/hooks';
import { auth, users } from '@/services/api';
import { useSession } from '@/services/api/session';
import { kvSetJson, userKey } from '@/services/database/db';

export default function AccountSettings() {
  const { t } = useTranslation();
  const router = useRouter();
  const client = useQueryClient();
  const owner = useSession(state => state.ownerId);
  const profile = useProfile();
  const user = profile.data;
  const [name, setName] = useState<string | null>(null);
  const [password, setPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [deletePassword, setDeletePassword] = useState('');

  const rename = useMutation({
    mutationFn: async (displayName: string) => users.update({
      displayName, avatarUrl: user!.avatarUrl, timeZone: user!.timeZone, language: user!.language, weekStartDay: user!.weekStartDay,
    }),
    onSuccess: async next => {
      client.setQueryData(['profile', owner], next);
      if (owner) await kvSetJson(userKey(owner, 'profile'), next);
      setName(null);
      showToast(t('common.saved'), { tone: 'success' });
    },
  });
  const verification = useMutation({
    mutationFn: () => auth.requestVerification(user!.email),
    onSuccess: () => showToast(t('settings.account.verificationSent'), { tone: 'success' }),
  });
  const passwordChange = useMutation({ mutationFn: () => changePassword(password, newPassword) });
  const removal = useMutation({ mutationFn: () => deleteAccount(deletePassword) });

  return (
    <AppScreen back="back" title={t('settings.account.title')}>
      {user ? (
        <>
          <AppListGroup>
            <AppListItem title={t('auth.email')} value={user.email} trailing={<AppBadge label={user.emailVerified ? t('profile.verified') : t('profile.unverified')} tone={user.emailVerified ? 'success' : 'warning'} />} />
            <AppListItem title={t('auth.username')} value={'@' + user.username} />
          </AppListGroup>
          {!user.emailVerified ? (
            <AppListGroup footer={t('settings.account.verifyHint')}>
              <AppListItem title={t('settings.account.resendVerification')} onPress={() => verification.mutate()} disabled={verification.isPending} />
              <AppListItem title={t('auth.enterVerificationCode')} onPress={() => router.push('/verify-email')} />
            </AppListGroup>
          ) : null}
          <InlineError error={verification.error} />
          <ScreenSection title={t('settings.account.profile')}>
            <AppInput label={t('auth.displayName')} value={name ?? user.displayName} onChangeText={setName} maxLength={100} />
            <AppButton label={t('common.save')} variant="secondary" loading={rename.isPending} disabled={!name?.trim() || name.trim() === user.displayName}
              onPress={() => rename.mutate(name!.trim())} />
            <InlineError error={rename.error} />
          </ScreenSection>
        </>
      ) : null}

      <ScreenSection title={t('settings.account.changePassword')}>
        <AppInput label={t('settings.account.currentPassword')} value={password} onChangeText={setPassword} secureTextEntry autoCapitalize="none" textContentType="password" />
        <AppInput label={t('auth.newPassword')} hint={t('auth.passwordHint')} value={newPassword} onChangeText={setNewPassword} secureTextEntry autoCapitalize="none" textContentType="newPassword" />
        <InlineError error={passwordChange.error} />
        <AppButton label={t('settings.account.changePassword')} variant="secondary" loading={passwordChange.isPending}
          disabled={!password || newPassword.length < 12}
          onPress={() => Alert.alert(t('settings.account.changePassword'), t('settings.account.changePasswordWarning'), [
            { text: t('common.cancel'), style: 'cancel' },
            { text: t('common.continue'), onPress: () => passwordChange.mutate() },
          ])} />
      </ScreenSection>

      <ScreenSection title={t('settings.account.deleteTitle')}>
        <AppInput label={t('settings.account.currentPassword')} value={deletePassword} onChangeText={setDeletePassword} secureTextEntry autoCapitalize="none"
          hint={t('settings.account.deleteHint')} />
        <InlineError error={removal.error} />
        <AppButton label={t('settings.account.deleteAccount')} variant="destructive" loading={removal.isPending} disabled={!deletePassword}
          onPress={() => Alert.alert(t('settings.account.deleteTitle'), t('settings.account.deleteConfirm'), [
            { text: t('common.cancel'), style: 'cancel' },
            { text: t('settings.account.deleteAccount'), style: 'destructive', onPress: () => removal.mutate() },
          ])} />
      </ScreenSection>
    </AppScreen>
  );
}
