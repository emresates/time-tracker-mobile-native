import { useRouter } from 'expo-router';
import { SearchX } from 'lucide-react-native';
import { useTranslation } from 'react-i18next';
import { AppButton, AppEmptyState } from '@/components/ui';

/** Shown when a screen opens a record that no longer exists (deleted here or on another device). */
export function NotFoundState() {
  const { t } = useTranslation();
  const router = useRouter();
  return (
    <AppEmptyState icon={SearchX} title={t('errors.notFoundTitle')} message={t('errors.notFoundBody')}
      action={<AppButton label={t('common.close')} variant="secondary" onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} />} />
  );
}
