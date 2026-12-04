import { nativeApplicationVersion } from 'expo-application';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { CalendarDays, Mic, Newspaper, Sparkles, Target, ToggleRight, LayoutGrid, type LucideIcon } from 'lucide-react-native';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { AppButton, AppScreen, AppText } from '@/components/ui';
import { releaseFor, type ReleaseIcon } from '@/features/whatsNew/releases';
import { useTheme } from '@/theme/ThemeProvider';

const icons: Record<ReleaseIcon, LucideIcon> = {
  mic: Mic, toggle: ToggleRight, newspaper: Newspaper, calendar: CalendarDays, target: Target, widget: LayoutGrid, sparkles: Sparkles,
};

/** Release notes: opened once after an update (WhatsNewDriver) and from About. */
export default function WhatsNew() {
  const { t } = useTranslation();
  const router = useRouter();
  const { colors, radius } = useTheme();
  const params = useLocalSearchParams<{ version?: string }>();
  const release = releaseFor(params.version ?? nativeApplicationVersion ?? '0');
  const close = () => (router.canGoBack() ? router.back() : router.replace('/'));
  return (
    <AppScreen back="close" title={t('whatsNew.title')}
      footer={<AppButton label={t('whatsNew.continue')} size="lg" fullWidth onPress={close} />}>
      <View style={{ alignItems: 'center', gap: 6, paddingVertical: 8 }}>
        <View style={{ width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primarySoft }}>
          <Sparkles size={28} color={colors.primary} />
        </View>
        <AppText variant="title" align="center">{t('whatsNew.heading')}</AppText>
        {release ? <AppText tone="secondary" align="center">{t('whatsNew.version', { version: release.version })}</AppText> : null}
      </View>
      {release?.items.map(item => {
        const Icon = icons[item.icon];
        return (
          <View key={item.id} style={{ flexDirection: 'row', gap: 14, padding: 14, borderRadius: radius.lg, backgroundColor: colors.surface }}>
            <View style={{ width: 36, height: 36, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primarySoft }}>
              <Icon size={20} color={colors.primary} />
            </View>
            <View style={{ flex: 1, gap: 2 }}>
              <AppText weight="semibold">{t(`whatsNew.items.${item.id}.title` as 'whatsNew.items.siri.title')}</AppText>
              <AppText variant="footnote" tone="secondary">{t(`whatsNew.items.${item.id}.body` as 'whatsNew.items.siri.body')}</AppText>
            </View>
          </View>
        );
      })}
    </AppScreen>
  );
}
