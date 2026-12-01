import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { Feedback, Screen } from '../src/features/ui';
import { clearOtherCaches } from '../src/services/cache';
import { hydrateSession, useSession } from '../src/services/api/session';

export default function Layout() {
  const ready = useSession(state => state.ready);
  const sessionId = useSession(state => state.tokens?.sessionId);
  useEffect(() => { void hydrateSession(); }, []);
  useEffect(() => {
    if (ready) void clearOtherCaches(sessionId).catch(() => undefined);
  }, [ready, sessionId]);

  if (!ready) return <Screen title="LifeTracker"><Feedback busy /></Screen>;
  return <Navigation key={sessionId ?? 'signed-out'} sessionId={sessionId} />;
}

function Navigation({ sessionId }: { sessionId?: string }) {
  const [client] = useState(() => new QueryClient({ defaultOptions: {
    queries: { retry: false, staleTime: 10_000 }, mutations: { retry: false },
  } }));
  useEffect(() => () => client.clear(), [client]);
  return (
    <QueryClientProvider client={client}>
      <StatusBar style="auto" />
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Protected guard={!sessionId}><Stack.Screen name="sign-in" /></Stack.Protected>
        <Stack.Protected guard={!!sessionId}><Stack.Screen name="(tabs)" /></Stack.Protected>
        <Stack.Screen name="verify-email" />
        <Stack.Screen name="reset-password" />
      </Stack>
    </QueryClientProvider>
  );
}
