import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'expo-router';
import { useState } from 'react';
import { Alert } from 'react-native';
import { useProfile } from '../../src/features/data';
import { Button, Copy, Feedback, Input, Screen, Section, usePalette } from '../../src/features/ui';
import { account } from '../../src/services/api';
import { clearSession, useSession } from '../../src/services/api/session';

export default function Profile() {
  const p = usePalette();
  const client = useQueryClient();
  const profile = useProfile();
  const sessionId = useSession(state => state.tokens?.sessionId);
  const sessions = useQuery({ queryKey: ['sessions'], queryFn: account.sessions });
  const [name, setName] = useState<string | null>(null);
  const [password, setPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const action = useMutation({
    mutationFn: (operation: () => Promise<unknown>) => operation(),
    onSuccess: () => client.invalidateQueries(),
  });

  function confirm(title: string, operation: () => Promise<unknown>) {
    Alert.alert(title, '', [
      { text: 'Vazgeç', style: 'cancel' },
      { text: 'Onayla', style: 'destructive', onPress: () => action.mutate(operation) },
    ]);
  }

  const user = profile.data;
  return (
    <Screen title="Profil">
      <Feedback error={action.error} busy={action.isPending} />
      <Section title="Hesap">
        <Feedback error={profile.error} busy={profile.isPending} />
        {profile.isError && <Button label="Profili yenile" secondary onPress={() => void profile.refetch()} />}
        {user && <>
          <Copy>{user.email} · {user.emailVerified ? 'Doğrulandı' : 'Doğrulama bekliyor'}</Copy>
          <Input label="Görünen ad" value={name ?? user.displayName} onChangeText={setName} maxLength={100} />
          <Button label="Adı güncelle" disabled={action.isPending || !name?.trim()} onPress={() => action.mutate(async () => {
            const displayName = name?.trim();
            if (!displayName) return;
            const { avatarUrl, timeZone, language, weekStartDay } = user;
            await account.updateProfile({ displayName, avatarUrl, timeZone, language, weekStartDay });
            setName(null);
          })} />
          {!user.emailVerified && <>
            <Button label="Doğrulama e-postası iste" secondary disabled={action.isPending} onPress={() => action.mutate(async () => {
              await account.requestVerification(user.email);
              Alert.alert('İstek alındı', 'Doğrulama bağlantısı için e-postanı kontrol et.');
            })} />
            <Link href="/verify-email" style={{ color: p.accent }}>Doğrulama kodunu gir</Link>
          </>}
        </>}
      </Section>
      <Section title="Cihazlar">
        <Feedback error={sessions.error} busy={sessions.isPending} />
        {sessions.data?.map(item => item.id === sessionId
          ? <Copy key={item.id}>{item.deviceName} · Bu cihaz</Copy>
          : <Button key={item.id} label={item.deviceName + ' oturumunu kapat'} secondary
              disabled={action.isPending} onPress={() => confirm('Cihaz oturumu kapatılsın mı?', () => account.revoke(item.id))} />)}
        <Button label="Çıkış yap" disabled={action.isPending} onPress={() => action.mutate(() => account.logout())} />
        {action.isError && <Button label="Bu cihazdaki oturumu kaldır" secondary disabled={action.isPending}
          onPress={() => confirm('Yerel oturum kaldırılsın mı?', clearSession)} />}
        <Button label="Tüm cihazlardan çıkış yap" secondary disabled={action.isPending}
          onPress={() => confirm('Tüm cihazlarda oturum kapatılsın mı?', () => account.logout(true))} />
      </Section>
      <Section title="Güvenlik">
        <Input label="Mevcut parola" value={password} onChangeText={setPassword} secureTextEntry maxLength={128} />
        <Input label="Yeni parola" value={newPassword} onChangeText={setNewPassword} secureTextEntry maxLength={128} />
        <Button label="Parolayı değiştir" disabled={!password || newPassword.length < 12 || action.isPending}
          onPress={() => action.mutate(() => account.changePassword(password, newPassword))} />
        <Button label="Hesabı sil" secondary disabled={!password || action.isPending}
          onPress={() => confirm('Hesap ve tüm veriler silinsin mi?', () => account.delete(password))} />
      </Section>
    </Screen>
  );
}
