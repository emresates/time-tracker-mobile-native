import { useRouter } from 'expo-router';
import { BarChart3, CalendarClock, Layers } from 'lucide-react-native';
import { useTranslation } from 'react-i18next';
import { ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Logo } from '@/components/brand/Logo';
import { AppBanner, AppButton, AppText } from '@/components/ui';
import { useSession } from '@/services/api/session';
import { useNetwork } from '@/services/network';
import { useTheme } from '@/theme/ThemeProvider';

export default function Welcome() {
  const router = useRouter();
  const { t } = useTranslation();
  const { colors, spacing } = useTheme();
  const online = useNetwork(state => state.online);
  const expired = useSession(state => state.expired);
  const features = [
    { icon: CalendarClock, title: t('welcome.planTitle'), body: t('welcome.planBody') },
    { icon: Layers, title: t('welcome.trackTitle'), body: t('welcome.trackBody') },
    { icon: BarChart3, title: t('welcome.understandTitle'), body: t('welcome.understandBody') },
  ];
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.background }}>
      {/* Scrolls with large text or on small phones; the buttons stay pinned below. */}
      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingHorizontal: spacing.xxl, paddingTop: spacing.huge, paddingBottom: spacing.xl, gap: spacing.xxxl }}>
        <View style={{ gap: spacing.lg }}>
          <Logo size={52} />
          <AppText variant="display" accessibilityRole="header">LifeTracker</AppText>
          <AppText variant="title" tone="secondary" weight="medium">{t('welcome.slogan')}</AppText>
        </View>
        <View style={{ gap: spacing.xl }}>
          {features.map(feature => (
            <View key={feature.title} style={{ flexDirection: 'row', gap: spacing.md }}>
              <View style={{ width: 36, height: 36, borderRadius: 10, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center' }}>
                <feature.icon size={18} color={colors.primary} />
              </View>
              <View style={{ flex: 1, gap: 2 }}>
                <AppText variant="headline">{feature.title}</AppText>
                <AppText variant="subhead" tone="secondary">{feature.body}</AppText>
              </View>
            </View>
          ))}
        </View>
      </ScrollView>
      <View style={{ paddingHorizontal: spacing.xxl, paddingBottom: spacing.xl, gap: spacing.md }}>
        {expired ? <AppBanner tone="warning" message={t('auth.sessionExpired')} /> : null}
        {online === false ? <AppBanner message={t('auth.firstSignInNeedsInternet')} /> : null}
        <AppButton label={t('auth.createAccount')} size="lg" onPress={() => router.push('/sign-up')} fullWidth />
        <AppButton label={t('auth.signIn')} size="lg" variant="secondary" onPress={() => router.push('/sign-in')} fullWidth />
      </View>
    </SafeAreaView>
  );
}
