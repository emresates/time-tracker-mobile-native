import { zodResolver } from '@hookform/resolvers/zod';
import * as Linking from 'expo-linking';
import { useRouter } from 'expo-router';
import { CheckCircle2, Eye, EyeOff } from 'lucide-react-native';
import { useEffect, useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { FormInput } from '@/components/forms/FormInput';
import { Pressable, type TextInputInstance } from 'react-native';
import { AppButton, AppEmptyState, AppScreen, AppText, InlineError } from '@/components/ui';
import { resetPasswordSchema, verifyEmailSchema } from '@/schemas/auth';
import { auth } from '@/services/api';
import { useTheme } from '@/theme/ThemeProvider';

/**
 * Reads `token` from the URL fragment (`https://<link host>/verify-email#token=…`, or the `lifetracker://` scheme in
 * development) so it is never sent to a server log.
 */
function useLinkedToken() {
  const url = Linking.useLinkingURL();
  const fragment = url?.split('#')[1];
  const token = fragment ? new URLSearchParams(fragment).get('token') : null;
  return token && /^[A-Za-z0-9_-]{43,64}$/.test(token) ? token : null;
}

export function EmailTokenScreen({ mode }: { mode: 'verify' | 'reset' }) {
  const { t } = useTranslation();
  const router = useRouter();
  const linked = useLinkedToken();
  const [error, setError] = useState<unknown>(null);
  const [done, setDone] = useState(false);
  const [visible, setVisible] = useState(false);
  const { colors } = useTheme();
  const passwordRef = useRef<TextInputInstance>(null);
  const { control, handleSubmit, formState, setValue } = useForm({
    resolver: zodResolver(mode === 'reset' ? resetPasswordSchema : verifyEmailSchema),
    defaultValues: { token: '', password: '' },
  });
  useEffect(() => { if (linked) setValue('token', linked); }, [linked, setValue]);

  const submit = handleSubmit(async values => {
    setError(null);
    try {
      if (mode === 'reset') await auth.resetPassword(values.token.trim(), values.password ?? '');
      else await auth.verifyEmail(values.token.trim());
      setDone(true);
    } catch (err) {
      setError(err);
    }
  });

  const title = mode === 'reset' ? t('auth.resetPassword') : t('auth.verifyEmail');
  return (
    <AppScreen title={title} large back="back">
      {done ? (
        <>
          <AppEmptyState icon={CheckCircle2} title={mode === 'reset' ? t('auth.passwordUpdated') : t('auth.emailVerified')}
            message={mode === 'reset' ? t('auth.passwordUpdatedBody') : undefined} />
          <AppButton label={t('common.continue')} fullWidth onPress={() => router.replace('/')} />
        </>
      ) : (
        <>
          <AppText tone="secondary">{mode === 'reset' ? t('auth.resetCodeIntro') : t('auth.verifyIntro')}</AppText>
          <FormInput control={control} name="token" label={t('auth.code')} autoCapitalize="none" autoCorrect={false} maxLength={64}
            returnKeyType={mode === 'reset' ? 'next' : 'go'} onSubmitEditing={() => (mode === 'reset' ? passwordRef.current?.focus() : void submit())} />
          {mode === 'reset' ? (
            <FormInput ref={passwordRef} control={control} name="password" label={t('auth.newPassword')} hint={t('auth.passwordHint')} secureTextEntry={!visible}
              autoCapitalize="none" autoComplete="new-password" textContentType="newPassword" returnKeyType="go" onSubmitEditing={() => void submit()}
              trailing={(
                <Pressable accessibilityRole="button" accessibilityLabel={visible ? t('auth.hidePassword') : t('auth.showPassword')} hitSlop={10} onPress={() => setVisible(!visible)}>
                  {visible ? <EyeOff size={20} color={colors.textSecondary} /> : <Eye size={20} color={colors.textSecondary} />}
                </Pressable>
              )} />
          ) : null}
          <InlineError error={error} />
          <AppButton label={mode === 'reset' ? t('auth.savePassword') : t('auth.verify')} size="lg" loading={formState.isSubmitting} onPress={() => void submit()} fullWidth />
        </>
      )}
    </AppScreen>
  );
}
