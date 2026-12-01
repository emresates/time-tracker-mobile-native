import { useMutation } from '@tanstack/react-query';
import * as Linking from 'expo-linking';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { account } from '../services/api';
import { Button, Copy, Feedback, Input, Screen } from './ui';

export function EmailAction({ reset }: { reset?: boolean }) {
  const url = Linking.useLinkingURL();
  const fragment = url?.split('#')[1];
  const linkedToken = fragment ? new URLSearchParams(fragment).get('token') : null;
  const [token, setToken] = useState<string | null>(null);
  const [password, setPassword] = useState('');
  const router = useRouter();
  const code = (token ?? linkedToken ?? '').trim();
  const action = useMutation({
    mutationFn: () => reset ? account.resetPassword(code, password) : account.verifyEmail(code),
  });
  return (
    <Screen title={reset ? 'Parolayı sıfırla' : 'E-postayı doğrula'}>
      {action.isSuccess ? <Copy>{reset ? 'Parola güncellendi.' : 'E-posta doğrulandı.'}</Copy> : <>
        <Input label="E-posta bağlantısındaki kod" value={token ?? linkedToken ?? ''} onChangeText={setToken}
          autoCapitalize="none" autoCorrect={false} maxLength={64} />
        {reset && <Input label="Yeni parola (en az 12 karakter)" value={password} onChangeText={setPassword} secureTextEntry maxLength={128} />}
        <Feedback busy={action.isPending} error={action.error} />
        <Button label={reset ? 'Parolayı kaydet' : 'Doğrula'}
          disabled={code.length < 43 || action.isPending || (reset && password.length < 12)} onPress={() => action.mutate()} />
      </>}
      <Button label="Ana ekrana dön" secondary onPress={() => router.replace('/')} />
    </Screen>
  );
}
