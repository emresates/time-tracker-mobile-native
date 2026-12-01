import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { ArrowDownRight, Eye, EyeOff } from 'lucide-react-native';
import { Pressable, Text, View } from 'react-native';
import { Button, Copy, Feedback, Input, Screen, usePalette } from '../src/features/ui';
import { account } from '../src/services/api';
import { signIn, useSession } from '../src/services/api/session';

type Mode = 'login' | 'register' | 'forgot';

export default function SignIn() {
  const p = usePalette();
  const [mode, setMode] = useState<Mode>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [visible, setVisible] = useState(false);
  const storageError = useSession(state => state.error);
  const action = useMutation({
    mutationFn: async () => {
      const address = email.trim();
      if (mode === 'forgot') { await account.forgotPassword(address); return; }
      if (mode === 'register') {
        await account.register({ email: address, password, username: username.trim(), displayName: displayName.trim() });
        return;
      }
      await signIn(address, password);
    },
  });

  function switchMode(next: Mode) {
    setPassword('');
    setMode(next);
    action.reset();
  }

  const valid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) &&
    (mode === 'forgot' || (mode === 'login' && !!password) ||
     (password.length >= 12 && /^[a-zA-Z0-9_.-]{3,40}$/.test(username.trim()) && !!displayName.trim()));
  const title = { login: 'Oturum aç', register: 'Hesap oluştur', forgot: 'Parolayı sıfırla' }[mode];

  return (
    <Screen title={title} leading={<View style={{ backgroundColor: p.hero, borderRadius: 25, padding: 22, gap: 16 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <View style={{ borderRadius: 11, padding: 7, backgroundColor: p.highlight }}>
          <ArrowDownRight size={20} strokeWidth={2.6} color={p.hero} />
        </View>
        <Text style={{ color: p.heroText, fontWeight: '800', fontSize: 18 }}>LifeTracker</Text>
      </View>
      <Text style={{ color: p.heroText, fontWeight: '800', fontSize: 34, lineHeight: 37, letterSpacing: -1.4 }}>
        Zamanını planla.
İlerlemeni takip et.
      </Text>
    </View>}>
      <View style={{ gap: 14 }}>
        <Input label="E-posta" value={email} onChangeText={setEmail} keyboardType="email-address" placeholder="ornek@eposta.com" autoComplete="email" autoCapitalize="none" maxLength={254} />
        {mode === 'register' && <>
          <Input label="Görünen ad" value={displayName} onChangeText={setDisplayName} maxLength={100} />
          <Input label="Kullanıcı adı" value={username} onChangeText={setUsername} autoCapitalize="none" maxLength={40} />
        </>}
        {mode !== 'forgot' && <>
          <Input label={mode === 'register' ? 'Parola (en az 12 karakter)' : 'Parola'} value={password}
            onChangeText={setPassword} secureTextEntry={!visible} maxLength={128} autoCapitalize="none"
            trailing={<Pressable accessibilityRole="button" accessibilityLabel={visible ? 'Parolayı gizle' : 'Parolayı göster'}
              onPress={() => setVisible(!visible)} style={{ padding: 10, marginRight: -7 }}>
              {visible ? <EyeOff size={20} color={p.muted} /> : <Eye size={20} color={p.muted} />}
            </Pressable>} />
          {mode === 'login' && <Pressable accessibilityRole="button" onPress={() => switchMode('forgot')}
            disabled={action.isPending} style={{ alignSelf: 'flex-end', minHeight: 44, justifyContent: 'center' }}>
            <Text style={{ color: p.accent, fontWeight: '700' }}>Parolamı unuttum</Text>
          </Pressable>}
        </>}
        <Feedback error={action.error ?? storageError} busy={action.isPending} />
        {action.isSuccess && mode !== 'login' && <Copy>
          {mode === 'register' ? 'Kayıt isteği alındı. Giriş yapabilir veya doğrulama için e-postanı kontrol edebilirsin.' : 'Adres kayıtlıysa parola sıfırlama bağlantısı gönderilir.'}
        </Copy>}
        <Button label={title} disabled={!valid || action.isPending} onPress={() => action.mutate()} />
      </View>
      {mode !== 'login' && <Button label="Oturum açmaya dön" disabled={action.isPending} onPress={() => switchMode('login')} secondary />}
      {mode === 'login' && <>
        <Button label="Hesap oluştur" disabled={action.isPending} onPress={() => switchMode('register')} secondary />
      </>}
    </Screen>
  );
}
