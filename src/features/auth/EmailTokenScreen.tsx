import { zodResolver } from '@hookform/resolvers/zod';
import * as Linking from 'expo-linking';
import { useRouter } from 'expo-router';
import { CheckCircle2 } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { FormInput } from '@/components/forms/FormInput';
import { AppButton, AppEmptyState, AppScreen, AppText, InlineError } from '@/components/ui';
import { resetPasswordSchema, verifyEmailSchema } from '@/schemas/auth';
import { auth } from '@/services/api';

/** Reads `token` from the URL fragment (`lifetracker://verify-email#token=…`) so it is never sent to a server log. */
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
          <FormInput control={control} name="token" label={t('auth.code')} autoCapitalize="none" autoCorrect={false} maxLength={64} />
          {mode === 'reset' ? (
            <FormInput control={control} name="password" label={t('auth.newPassword')} hint={t('auth.passwordHint')} secureTextEntry
              autoCapitalize="none" autoComplete="new-password" textContentType="newPassword" />
          ) : null}
          <InlineError error={error} />
          <AppButton label={mode === 'reset' ? t('auth.savePassword') : t('auth.verify')} size="lg" loading={formState.isSubmitting} onPress={() => void submit()} fullWidth />
        </>
      )}
    </AppScreen>
  );
}
