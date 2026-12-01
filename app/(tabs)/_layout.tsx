import { useQuery } from '@tanstack/react-query';
import { Tabs, useRouter } from 'expo-router';
import { CalendarDays, ChartNoAxesColumn, House, Timer, UserRound } from 'lucide-react-native';
import { View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRefreshOnForeground } from '../../src/features/data';
import { synchronize } from '../../src/services/cache';
import { MiniTimer } from '../../src/features/timer';
import { Copy, usePalette } from '../../src/features/ui';

const icons: Record<string, typeof House> = { index: House, planner: CalendarDays, track: Timer, insights: ChartNoAxesColumn, profile: UserRound };

export default function TabsLayout() {
  const p = usePalette();
  const router = useRouter();
  useRefreshOnForeground();
  const cache = useQuery({ queryKey: ['sync'], queryFn: async () => { await synchronize(); return true; }, refetchInterval: 60_000 });
  return (
    <View style={{ flex: 1 }}>
      <MiniTimer open={() => router.navigate('/track')} />
      <Tabs screenOptions={({ route }) => ({
        headerShown: false,
        tabBarActiveTintColor: p.accent,
        tabBarInactiveTintColor: p.muted,
        tabBarIcon: ({ color, focused }) => {
          const Icon = icons[route.name];
          return Icon ? <View style={{ borderRadius: 14, paddingHorizontal: 10, paddingVertical: 3,
            backgroundColor: focused ? p.soft : 'transparent' }}>
            <Icon color={color} size={21} strokeWidth={focused ? 2.5 : 1.8} />
          </View> : null;
        },
        tabBarLabelStyle: { fontSize: 11, fontWeight: '700' },
        tabBarStyle: { backgroundColor: p.surface, borderTopColor: p.border },
      })}>
        <Tabs.Screen name="index" options={{ title: 'Bugün' }} />
        <Tabs.Screen name="planner" options={{ title: 'Planla' }} />
        <Tabs.Screen name="projects" options={{ href: null }} />
        <Tabs.Screen name="track" options={{ title: 'Takip' }} />
        <Tabs.Screen name="insights" options={{ title: 'Analiz' }} />
        <Tabs.Screen name="profile" options={{ title: 'Profil' }} />
      </Tabs>
      {cache.isError && <SafeAreaView edges={['bottom']} style={{ backgroundColor: p.surface, paddingHorizontal: 16 }}>
        <Copy muted>Çevrimdışı kopya güncellenemedi.</Copy>
      </SafeAreaView>}
    </View>
  );
}
