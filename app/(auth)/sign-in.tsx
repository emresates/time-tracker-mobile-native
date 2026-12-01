import { zodResolver } from '@hookform/resolvers/zod';
import { useRouter } from 'expo-router';
import { Eye, EyeOff } from 'lucide-react-native';
import { useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Pressable, type TextInputInstance } from 'react-native';
import { FormInput } from '@/components/forms/FormInput';
import { AppBanner, AppButton, AppScreen, AppText, InlineError } from '@/components/ui';
import { signInSchema, type SignInValues } from '@/schemas/auth';
import { signIn, useSession } from '@/services/api/session';
import { useNetwork } from '@/services/network';
import { useTheme } from '@/theme/ThemeProvider';

export default function SignIn() {
  const { t } = useTranslation();
  const router = useRouter();
  const { colors } = useTheme();
  const [visible, setVisible] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const online = useNetwork(state => state.online);
  const storageError = useSession(state => state.storageError);
  const passwordRef = useRef<TextInputInstance>(null);
  const { control, handleSubmit, formState } = useForm<SignInValues>({ resolver: zodResolver(signInSchema), defaultValues: { email: '', password: '' } });

  const submit = handleSubmit(async values => {
    setError(null);
    try {
      await signIn(values.email.trim(), values.password);
    } catch (err) {
      setError(err);
    }
  });

  return (
    <AppScreen title={t('auth.signIn')} large back="back">
      {online === false ? <AppBanner message={t('auth.firstSignInNeedsInternet')} /> : null}
      {storageError ? <AppBanner tone="error" message={t('auth.secureStorageError')} /> : null}
      <FormInput control={control} name="email" label={t('auth.email')} keyboardType="email-address" autoCapitalize="none"
        autoComplete="email" textContentType="emailAddress" returnKeyType="next" onSubmitEditing={() => passwordRef.current?.focus()} />
      <FormInput ref={passwordRef} control={control} name="password" label={t('auth.password')} secureTextEntry={!visible}
        autoCapitalize="none" autoComplete="current-password" textContentType="password" returnKeyType="go" onSubmitEditing={() => void submit()}
        trailing={(
          <Pressable accessibilityRole="button" accessibilityLabel={visible ? t('auth.hidePassword') : t('auth.showPassword')} hitSlop={10} onPress={() => setVisible(!visible)}>
            {visible ? <EyeOff size={20} color={colors.textSecondary} /> : <Eye size={20} color={colors.textSecondary} />}
          </Pressable>
        )} />
      <Pressable accessibilityRole="link" onPress={() => router.push('/forgot-password')} style={{ alignSelf: 'flex-end', minHeight: 44, justifyContent: 'center' }}>
        <AppText variant="subhead" tone="accent" weight="semibold">{t('auth.forgotPassword')}</AppText>
      </Pressable>
      <InlineError error={error} />
      <AppButton label={t('auth.signIn')} size="lg" loading={formState.isSubmitting} onPress={() => void submit()} fullWidth />
      <AppButton label={t('auth.noAccount')} variant="ghost" onPress={() => router.replace('/sign-up')} />
    </AppScreen>
  );
}
