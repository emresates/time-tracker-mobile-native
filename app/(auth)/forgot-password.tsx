import { zodResolver } from '@hookform/resolvers/zod';
import { useRouter } from 'expo-router';
import { MailCheck } from 'lucide-react-native';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { FormInput } from '@/components/forms/FormInput';
import { AppButton, AppEmptyState, AppScreen, AppText, InlineError } from '@/components/ui';
import { emailSchema } from '@/schemas/auth';
import { auth } from '@/services/api';

export default function ForgotPassword() {
  const { t } = useTranslation();
  const router = useRouter();
  const [error, setError] = useState<unknown>(null);
  const [sent, setSent] = useState(false);
  const { control, handleSubmit, formState } = useForm({ resolver: zodResolver(emailSchema), defaultValues: { email: '' } });
  const submit = handleSubmit(async ({ email }) => {
    setError(null);
    try { await auth.forgotPassword(email.trim()); setSent(true); } catch (err) { setError(err); }
  });

  return (
    <AppScreen title={t('auth.resetPassword')} large back="back">
      {sent ? (
        <>
          <AppEmptyState icon={MailCheck} title={t('auth.resetSentTitle')} message={t('auth.resetSentBody')} />
          <AppButton label={t('auth.enterResetCode')} fullWidth onPress={() => router.push('/reset-password')} />
        </>
      ) : (
        <>
          <AppText tone="secondary">{t('auth.resetIntro')}</AppText>
          <FormInput control={control} name="email" label={t('auth.email')} keyboardType="email-address" autoCapitalize="none" autoComplete="email" />
          <InlineError error={error} />
          <AppButton label={t('auth.sendResetLink')} size="lg" loading={formState.isSubmitting} onPress={() => void submit()} fullWidth />
        </>
      )}
    </AppScreen>
  );
}
