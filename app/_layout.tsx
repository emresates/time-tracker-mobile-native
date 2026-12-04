import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ToastHost } from '@/components/ui';
import { bindLocalInvalidation } from '@/features/data/hooks';
import { useOnboarding } from '@/features/onboarding/state';
import { handleTimerSessions, refreshTimer } from '@/features/timer/engine';
import { TimerLiveActivity } from '@/features/timer/TimerLiveActivity';
import { PomodoroDriver } from '@/features/focus/PomodoroDriver';
import { NotificationDriver } from '@/features/notifications/NotificationDriver';
import { LockedWidget, WidgetBridge } from '@/features/widgets/WidgetBridge';
import { ShortcutsBridge } from '@/features/shortcuts/ShortcutsBridge';
import { WhatsNewDriver } from '@/features/whatsNew/WhatsNewDriver';
import { PremiumDriver } from '@/features/premium/components';
import { usePremium, usePremiumStore } from '@/features/premium/state';
import { TourWatcher } from '@/features/help/components';
import { SpotlightOverlay } from '@/features/help/spotlight';
import { applyLanguage } from '@/locales/i18n';
import { bootLocal, prepareAccount } from '@/providers/boot';
import { useSession } from '@/services/api/session';
import { onReconnect } from '@/services/network';
import { onTimerChangedFromSync, startSyncTriggers, synchronize } from '@/services/sync/engine';
import { noteAppUse } from '@/features/review/prompt';
import { usePreferences } from '@/stores/preferences';
import { ThemeProvider, useTheme } from '@/theme/ThemeProvider';

void SplashScreen.preventAutoHideAsync().catch(() => undefined);

export default function RootLayout() {
  const [booted, setBooted] = useState(false);
  useEffect(() => {
    void bootLocal().finally(() => {
      setBooted(true);
      void SplashScreen.hideAsync().catch(() => undefined);
      void noteAppUse().catch(() => undefined);
    });
  }, []);
  const language = usePreferences(state => state.language);
  useEffect(() => { applyLanguage(language); }, [language]);

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <ThemeProvider>
          {booted ? <SessionScope /> : null}
        </ThemeProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

/** Everything below is rebuilt per account, so caches can never leak between users. */
function SessionScope() {
  const ownerId = useSession(state => state.ownerId);
  const [prepared, setPrepared] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    void prepareAccount().finally(() => { if (!cancelled) setPrepared(ownerId ?? ''); });
    return () => { cancelled = true; };
  }, [ownerId]);
  // Avoid flashing the wrong group while per-account state (onboarding flag, timer) loads.
  if (prepared !== (ownerId ?? '')) return null;
  return <AccountNavigation key={ownerId ?? 'signed-out'} ownerId={ownerId} />;
}

function AccountNavigation({ ownerId }: { ownerId: string | null }) {
  const theme = useTheme();
  const onboarded = useOnboarding(state => state.done);
  const [client] = useState(() => new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 5_000, networkMode: 'always' }, mutations: { retry: false, networkMode: 'always' } },
  }));

  useEffect(() => () => client.clear(), [client]);
  useEffect(() => bindLocalInvalidation(client), [client]);
  useEffect(() => {
    if (!ownerId) return;
    const stopTriggers = startSyncTriggers();
    const stopTimerSync = onTimerChangedFromSync(sessions => { void handleTimerSessions(sessions).finally(() => refreshTimer()); });
    const stopReconnect = onReconnect(() => { void refreshTimer(); });
    const appState = AppState.addEventListener('change', state => {
      if (state === 'active') { void refreshTimer(); void client.invalidateQueries({ queryKey: ['profile'] }); }
    });
    // Initial synchronization runs after the UI is visible.
    void synchronize({ force: true });
    void refreshTimer();
    return () => { stopTriggers(); stopTimerSync(); stopReconnect(); appState.remove(); };
  }, [ownerId, client]);

  const signedIn = !!ownerId;
  const premium = usePremium();
  const premiumReady = usePremiumStore(state => state.ready);
  return (
    <QueryClientProvider client={client}>
      <StatusBar style={theme.scheme === 'dark' ? 'light' : 'dark'} />
      <Stack screenOptions={{ headerShown: false, statusBarStyle: theme.scheme === 'dark' ? 'light' : 'dark', contentStyle: { backgroundColor: theme.colors.background }, animation: theme.reduceMotion ? 'none' : 'default' }}>
        <Stack.Protected guard={!signedIn}>
          <Stack.Screen name="(auth)" />
        </Stack.Protected>
        <Stack.Protected guard={signedIn && onboarded === false}>
          <Stack.Screen name="(onboarding)" />
        </Stack.Protected>
        <Stack.Protected guard={signedIn && onboarded === true}>
          <Stack.Screen name="(tabs)" />
          <Stack.Screen name="projects/index" />
          <Stack.Screen name="projects/[id]" />
          <Stack.Screen name="projects/edit" options={{ presentation: 'modal' }} />
          <Stack.Screen name="tasks/[id]" />
          <Stack.Screen name="tasks/edit" options={{ presentation: 'modal' }} />
          <Stack.Screen name="categories/index" />
          <Stack.Screen name="categories/edit" options={{ presentation: 'modal' }} />
          <Stack.Screen name="entries/index" />
          <Stack.Screen name="entries/edit" options={{ presentation: 'modal' }} />
          <Stack.Screen name="entries/split" options={{ presentation: 'modal' }} />
          <Stack.Screen name="timer/index" options={{ presentation: 'modal' }} />
          <Stack.Screen name="timer/start" options={{ presentation: 'modal' }} />
          <Stack.Screen name="pomodoro" options={{ presentation: 'modal' }} />
          <Stack.Screen name="focus" options={{ presentation: 'fullScreenModal', animation: theme.reduceMotion ? 'none' : 'fade' }} />
          <Stack.Screen name="planner/edit" options={{ presentation: 'modal' }} />
          <Stack.Screen name="settings/appearance" />
          <Stack.Screen name="settings/preferences" />
          <Stack.Screen name="settings/account" />
          <Stack.Screen name="settings/sessions" />
          <Stack.Screen name="settings/sync" />
          <Stack.Screen name="settings/notifications" />
          <Stack.Screen name="settings/about" />
          <Stack.Screen name="analytics/index" />
          <Stack.Screen name="help/index" />
          <Stack.Screen name="help/[id]" />
          <Stack.Screen name="help/tour" />
          <Stack.Screen name="premium" options={{ presentation: 'modal' }} />
          <Stack.Screen name="goals/index" />
          <Stack.Screen name="recap" />
          <Stack.Screen name="whats-new" options={{ presentation: 'modal' }} />
          <Stack.Screen name="settings/calendar" />
          <Stack.Screen name="calendar/event" options={{ presentation: 'modal' }} />
          <Stack.Screen name="goals/edit" options={{ presentation: 'modal' }} />
        </Stack.Protected>
        {/* Email links must open whether or not the user is signed in. */}
        <Stack.Screen name="verify-email" />
        <Stack.Screen name="reset-password" />
      </Stack>
      <ToastHost />
      {signedIn ? <PremiumDriver /> : null}
      {/* Widget and Live Activity are Premium; they wait for the cached plan so a restart doesn't flicker them off. */}
      {signedIn && premiumReady && premium ? <TimerLiveActivity /> : null}
      {signedIn && onboarded ? <PomodoroDriver /> : null}
      {signedIn && onboarded ? <NotificationDriver /> : null}
      {signedIn && onboarded ? <ShortcutsBridge /> : null}
      {signedIn && onboarded ? <WhatsNewDriver /> : null}
      {signedIn && onboarded && premiumReady ? (premium ? <WidgetBridge /> : <LockedWidget />) : null}
      {signedIn && onboarded ? <TourWatcher /> : null}
      {signedIn && onboarded ? <SpotlightOverlay /> : null}
    </QueryClientProvider>
  );
}
