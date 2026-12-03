import { zodResolver } from '@hookform/resolvers/zod';
import { useRouter } from 'expo-router';
import { Eye, EyeOff, MailCheck } from 'lucide-react-native';
import { useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { openLegal } from '@/utils/legal';
import { FormInput } from '@/components/forms/FormInput';
import { Pressable, type TextInputInstance } from 'react-native';
import { AppButton, AppEmptyState, AppScreen, AppText, InlineError } from '@/components/ui';
import { signUpSchema, type SignUpValues } from '@/schemas/auth';
import { auth } from '@/services/api';
import { signIn } from '@/services/api/session';
import { useTheme } from '@/theme/ThemeProvider';

export default function SignUp() {
  const { t, i18n } = useTranslation();
  const router = useRouter();
  const { colors } = useTheme();
  const [visible, setVisible] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [registered, setRegistered] = useState<SignUpValues | null>(null);
  const [signingIn, setSigningIn] = useState(false);
  // Return moves to the next field; on the password it submits (like sign-in).
  const usernameRef = useRef<TextInputInstance>(null);
  const emailRef = useRef<TextInputInstance>(null);
  const passwordRef = useRef<TextInputInstance>(null);
  const { control, handleSubmit, formState } = useForm<SignUpValues>({
    resolver: zodResolver(signUpSchema), defaultValues: { displayName: '', username: '', email: '', password: '' },
  });

  const submit = handleSubmit(async values => {
    setError(null);
    try {
      await auth.register({ ...values, email: values.email.trim(), username: values.username.trim(), displayName: values.displayName.trim() });
      setRegistered(values);
    } catch (err) {
      setError(err);
    }
  });

  if (registered) {
    // The backend answers 202 even for existing addresses (no account enumeration), so sign-in is the real check.
    return (
      <AppScreen title={t('auth.checkInboxTitle')} back="back">
        <AppEmptyState icon={MailCheck} title={t('auth.checkInboxTitle')} message={t('auth.checkInboxBody', { email: registered.email.trim() })} />
        <InlineError error={error} />
        <AppButton label={t('auth.continueToApp')} size="lg" loading={signingIn} fullWidth onPress={async () => {
          setSigningIn(true);
          setError(null);
          try { await signIn(registered.email.trim(), registered.password); } catch (err) { setError(err); } finally { setSigningIn(false); }
        }} />
        <AppButton label={t('auth.enterVerificationCode')} variant="secondary" fullWidth onPress={() => router.push('/verify-email')} />
      </AppScreen>
    );
  }

  return (
    <AppScreen title={t('auth.createAccount')} large back="back">
      <FormInput control={control} name="displayName" label={t('auth.displayName')} autoComplete="name" textContentType="name"
        returnKeyType="next" onSubmitEditing={() => usernameRef.current?.focus()} />
      <FormInput ref={usernameRef} control={control} name="username" label={t('auth.username')} hint={t('auth.usernameHint')} autoCapitalize="none"
        autoCorrect={false} autoComplete="username" textContentType="username" returnKeyType="next" onSubmitEditing={() => emailRef.current?.focus()} />
      <FormInput ref={emailRef} control={control} name="email" label={t('auth.email')} keyboardType="email-address" autoCapitalize="none"
        autoComplete="email" textContentType="emailAddress" returnKeyType="next" onSubmitEditing={() => passwordRef.current?.focus()} />
      <FormInput ref={passwordRef} control={control} name="password" label={t('auth.password')} hint={t('auth.passwordHint')} secureTextEntry={!visible}
        autoCapitalize="none" autoComplete="new-password" textContentType="newPassword" returnKeyType="go" onSubmitEditing={() => void submit()}
        trailing={(
          <Pressable accessibilityRole="button" accessibilityLabel={visible ? t('auth.hidePassword') : t('auth.showPassword')} hitSlop={10} onPress={() => setVisible(!visible)}>
            {visible ? <EyeOff size={20} color={colors.textSecondary} /> : <Eye size={20} color={colors.textSecondary} />}
          </Pressable>
        )} />
      <InlineError error={error} />
      <AppButton label={t('auth.createAccount')} size="lg" loading={formState.isSubmitting} onPress={() => void submit()} fullWidth />
      <AppText variant="footnote" tone="secondary" align="center">
        {t('auth.legal.before')}
        <AppText variant="footnote" tone="accent" accessibilityRole="link" onPress={() => openLegal('terms', i18n.language)}>{t('auth.legal.terms')}</AppText>
        {t('auth.legal.between')}
        <AppText variant="footnote" tone="accent" accessibilityRole="link" onPress={() => openLegal('privacy', i18n.language)}>{t('auth.legal.privacy')}</AppText>
        {t('auth.legal.after')}
      </AppText>
      <AppButton label={t('auth.haveAccount')} variant="ghost" onPress={() => router.replace('/sign-in')} />
    </AppScreen>
  );
}
