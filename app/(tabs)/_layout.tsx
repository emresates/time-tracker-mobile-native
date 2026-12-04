import { Tabs } from 'expo-router';
import { CalendarDays, ChartNoAxesColumn, House, type LucideIcon, Timer, UserRound } from 'lucide-react-native';
import type { ComponentProps } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppText } from '@/components/ui';
import { SpotlightTarget } from '@/features/help/spotlight';
import { MiniPomodoro } from '@/features/focus/components';
import { MiniTimer } from '@/features/timer/components';
import { useTheme } from '@/theme/ThemeProvider';
import { haptics } from '@/utils/haptics';

type TabBarProps = Parameters<NonNullable<ComponentProps<typeof Tabs>['tabBar']>>[0];

const icons: Record<string, LucideIcon> = { index: House, planner: CalendarDays, track: Timer, insights: ChartNoAxesColumn, profile: UserRound };

/** Tab bar with the global mini timer docked above it, so the active timer is reachable from every tab. */
function TabBar({ state, descriptors, navigateToTab }: TabBarProps) {
  const { colors, scheme } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View style={{ backgroundColor: 'transparent' }}>
      <MiniTimer />
      <MiniPomodoro />
      <View accessibilityRole="tablist" style={{
        flexDirection: 'row', backgroundColor: colors.surface, borderTopWidth: 1, borderColor: colors.border,
        paddingBottom: Math.max(insets.bottom, 8), paddingTop: 8, paddingHorizontal: 6,
        shadowColor: colors.shadow, shadowOpacity: scheme === 'dark' ? 0.4 : 0.06, shadowRadius: 16, shadowOffset: { width: 0, height: -4 },
      }}>
        {state.routes.map((route, index) => {
          const options = descriptors[route.key].options;
          const focused = state.index === index;
          const Icon = icons[route.name] ?? House;
          const label = typeof options.title === 'string' ? options.title : route.name;
          return (
            <SpotlightTarget key={route.key} id={`tab.${route.name}`} style={{ flex: 1 }}>
            <Pressable
              accessibilityRole="tab"
              accessibilityState={{ selected: focused }}
              accessibilityLabel={label}
              onPress={() => { if (!focused) { haptics.selection(); navigateToTab(route.key); } }}
              style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 4, minHeight: 48 }}>
              {/* The selected tab sits in a soft pill. */}
              <View style={{ width: 56, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: focused ? colors.primarySoft : 'transparent' }}>
                <Icon size={21} color={focused ? colors.primaryText : colors.textTertiary} strokeWidth={focused ? 2.3 : 1.8} />
              </View>
              <AppText variant="caption" color={focused ? colors.text : colors.textTertiary} weight={focused ? 'bold' : 'medium'} numberOfLines={1}>
                {label}
              </AppText>
            </Pressable>
            </SpotlightTarget>
          );
        })}
      </View>
    </View>
  );
}

export default function TabsLayout() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  return (
    <Tabs tabBar={props => <TabBar {...props} />} screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: colors.background } }}>
      <Tabs.Screen name="index" options={{ title: t('tabs.today') }} />
      <Tabs.Screen name="planner" options={{ title: t('tabs.planner') }} />
      <Tabs.Screen name="track" options={{ title: t('tabs.track') }} />
      <Tabs.Screen name="insights" options={{ title: t('tabs.insights') }} />
      <Tabs.Screen name="profile" options={{ title: t('tabs.profile') }} />
    </Tabs>
  );
}
