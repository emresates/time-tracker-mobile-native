import { useRouter } from 'expo-router';
import { ChevronLeft, X } from 'lucide-react-native';
import type { PropsWithChildren, ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { KeyboardAvoidingView, Platform, RefreshControl, ScrollView, View, type StyleProp, type ViewStyle } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTheme } from '@/theme/ThemeProvider';
import { AppIconButton } from './AppButton';
import { AppText } from './AppText';

export type AppScreenProps = PropsWithChildren<{
  title?: string;
  subtitle?: string;
  /** Large title for top-level screens; compact centered title for pushed screens and modals. */
  large?: boolean;
  back?: 'back' | 'close' | false;
  headerLeft?: ReactNode;
  headerRight?: ReactNode;
  scroll?: boolean;
  footer?: ReactNode;
  onRefresh?: () => void;
  refreshing?: boolean;
  contentStyle?: StyleProp<ViewStyle>;
  /** Content rendered between header and the scroll area (segmented controls, banners). */
  toolbar?: ReactNode;
  edges?: ('top' | 'bottom')[];
}>;

export function AppScreen({
  title, subtitle, large = false, back = false, headerLeft, headerRight, scroll = true, footer, onRefresh, refreshing = false,
  contentStyle, toolbar, edges = ['top'], children,
}: AppScreenProps) {
  const { colors, spacing } = useTheme();
  const router = useRouter();
  const { t } = useTranslation();

  const leading = headerLeft ?? (back ? (
    <AppIconButton icon={back === 'close' ? X : ChevronLeft} label={back === 'close' ? t('common.close') : t('common.back')}
      size={back === 'close' ? 22 : 26} onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} />
  ) : null);

  const header = large ? (
    <View style={{ paddingHorizontal: spacing.xl, paddingTop: spacing.sm, paddingBottom: spacing.md, gap: 2 }}>
      {(leading || headerRight) ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginHorizontal: -10, minHeight: 44 }}>
          <View>{leading}</View>
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>{headerRight}</View>
        </View>
      ) : null}
      {subtitle ? <AppText variant="footnote" tone="secondary" weight="semibold">{subtitle}</AppText> : null}
      {title ? <AppText variant="largeTitle" accessibilityRole="header">{title}</AppText> : null}
    </View>
  ) : (
    <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: 56, paddingTop: back === 'close' ? spacing.sm : 0, paddingHorizontal: spacing.sm }}>
      <View style={{ minWidth: 88, alignItems: 'flex-start' }}>{leading}</View>
      <View style={{ flex: 1, alignItems: 'center' }}>
        {title ? <AppText variant="headline" numberOfLines={1} accessibilityRole="header">{title}</AppText> : null}
        {subtitle ? <AppText variant="caption" tone="secondary" numberOfLines={1}>{subtitle}</AppText> : null}
      </View>
      <View style={{ minWidth: 88, flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'center' }}>{headerRight}</View>
    </View>
  );

  const padding = [{ paddingHorizontal: spacing.xl, paddingBottom: spacing.huge, gap: spacing.xl }, contentStyle];
  return (
    <SafeAreaView edges={edges} style={{ flex: 1, backgroundColor: colors.background }}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        {header}
        {toolbar}
        {scroll ? (
          <ScrollView
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="interactive"
            contentContainerStyle={[{ paddingTop: spacing.sm }, ...padding]}
            refreshControl={onRefresh ? <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.textSecondary} /> : undefined}>
            {children}
          </ScrollView>
        ) : <View style={{ flex: 1 }}>{children}</View>}
        {footer ? (
          <View style={{ paddingHorizontal: spacing.xl, paddingTop: spacing.md, paddingBottom: spacing.lg, borderTopWidth: 1, borderColor: colors.border, backgroundColor: colors.background }}>
            {footer}
          </View>
        ) : null}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

/** Titled block inside a screen. Not a card: content sits on the background unless it wraps itself in a group. */
export function ScreenSection({ title, action, children, style }: PropsWithChildren<{ title?: string; action?: ReactNode; style?: StyleProp<ViewStyle> }>) {
  const { spacing } = useTheme();
  return (
    <View style={[{ gap: spacing.sm }, style]}>
      {title || action ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 28 }}>
          {title ? <AppText variant="headline" accessibilityRole="header">{title}</AppText> : <View />}
          {action}
        </View>
      ) : null}
      {children}
    </View>
  );
}
