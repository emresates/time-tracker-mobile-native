import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ArrowUpRight, Timer as TimerIcon } from 'lucide-react-native';
import { randomUUID } from 'expo-crypto';
import { useEffect, useState } from 'react';
import { Alert, Pressable, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { timer } from '../services/api';
import type { Activity, Timer, TimerCommand, TimerRepeat, TimerStart } from '../services/api/contracts';
import { ApiError } from '../services/api/http';
import { useTimer } from './data';
import { Button, duration, Feedback, usePalette } from './ui';

type Command =
  | { action: 'start'; body: TimerStart }
  | { action: 'repeat'; body: TimerRepeat }
  | { action: 'pause' | 'resume' | 'stop' | 'cancel'; body: TimerCommand };

export function useTimerAction() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ action, body }: Command) => {
      if (action === 'start') return timer.start(body);
      if (action === 'repeat') return timer.repeat(body);
      return timer.command(action, body);
    },
    onSuccess: async result => {
      client.setQueryData(['timer'], result.status === 'Running' || result.status === 'Paused' ? result : null);
      await Promise.all([client.invalidateQueries({ queryKey: ['entries'] }), client.invalidateQueries({ queryKey: ['summary'] }), client.invalidateQueries({ queryKey: ['sync'] })]);
    },
    onError: error => {
      if (error instanceof ApiError && error.status === 409) void client.invalidateQueries({ queryKey: ['timer'] });
    },
  });
}

export const startTimer = (activity: Activity): Command => ({ action: 'start', body: { id: randomUUID(), mutationId: randomUUID(), activity } });
export const repeatTimer = (timeEntryId: string): Command => ({ action: 'repeat', body: { id: randomUUID(), mutationId: randomUUID(), timeEntryId } });

function Counter({ timer, receivedAt, compact = false }: { timer: Timer; receivedAt: number; compact?: boolean }) {
  const p = usePalette();
  const [clock, setClock] = useState({ receivedAt, seconds: 0 });
  useEffect(() => {
    if (timer.status !== 'Running') return;
    const anchor = performance.now() - Math.max(0, Date.now() - receivedAt);
    const tick = () => setClock({ receivedAt, seconds: (performance.now() - anchor) / 1000 });
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [receivedAt, timer.status]);
  const elapsed = timer.elapsedSeconds +
    (timer.status === 'Running' && clock.receivedAt === receivedAt ? clock.seconds : 0);
  return <Text style={{ fontSize: compact ? 18 : 52, letterSpacing: compact ? 0 : -2, fontWeight: '800', fontVariant: ['tabular-nums'], color: compact ? p.text : p.heroText }}>{duration(elapsed)}</Text>;
}

export function TimerPanel() {
  const p = usePalette();
  const active = useTimer();
  const mutation = useTimerAction();
  const current = active.data;
  const command = (action: 'pause' | 'resume' | 'stop' | 'cancel') => {
    if (!current) return;
    mutation.mutate({ action, body: { id: current.id, version: current.version, mutationId: randomUUID() } });
  };
  const retryable = mutation.isError && (!(mutation.error instanceof ApiError) || mutation.error.status >= 500);
  return (
    <View style={{ gap: 10 }}>
      <View style={{ backgroundColor: p.hero, borderRadius: 24, padding: 20, gap: 8 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <Text accessibilityRole="header" style={{ color: p.highlight, fontWeight: '800', fontSize: 15 }}>Kronometre</Text>
          <TimerIcon color={p.highlight} size={23} />
        </View>
        {current ? <>
          <Counter timer={current} receivedAt={active.dataUpdatedAt} />
          <Text style={{ color: p.heroMuted, fontWeight: '600' }}>
            {current.activity.description || 'Zaman takibi'} · {current.status === 'Running' ? 'Çalışıyor' : 'Duraklatıldı'}
          </Text>
        </> : <Text style={{ color: p.heroText, fontWeight: '800', fontSize: 45, letterSpacing: -1.8 }}>00:00:00</Text>}
        {active.isSuccess && !current && !retryable && <Text style={{ color: p.heroMuted }}>Başlatmaya hazır</Text>}
      </View>
      <Feedback busy={active.isPending || mutation.isPending} error={mutation.error ?? active.error} />
      {active.isError && <Button label="Durumu yenile" secondary onPress={() => void active.refetch()} />}
      {retryable && mutation.variables && <Button label="Son işlemi yeniden dene" secondary
        onPress={() => { if (mutation.variables) mutation.mutate(mutation.variables); }} />}
      {current && <>
        <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
          <Button disabled={mutation.isPending} label={current.status === 'Running' ? 'Duraklat' : 'Sürdür'}
            onPress={() => command(current.status === 'Running' ? 'pause' : 'resume')} secondary />
          <Button disabled={mutation.isPending} label="Durdur ve kaydet" onPress={() => command('stop')} />
          <Button disabled={mutation.isPending} label="Kaydetmeden iptal et" secondary onPress={() =>
            Alert.alert('Kronometre iptal edilsin mi?', 'Bu oturum geçmişe eklenmeyecek.', [
              { text: 'Vazgeç', style: 'cancel' },
              { text: 'İptal et', style: 'destructive', onPress: () => command('cancel') },
            ])} />
        </View>
      </>}
    </View>
  );
}

export function MiniTimer({ open }: { open: () => void }) {
  const p = usePalette();
  const active = useTimer();
  const current = active.data;
  if (!current) return null;
  return <SafeAreaView edges={['top', 'left', 'right']} style={{ backgroundColor: p.surface }}>
    <Pressable accessibilityRole="button" accessibilityLabel="Aktif kronometreyi aç" onPress={open} style={{
      minHeight: 46, borderBottomWidth: 1, borderColor: p.border, paddingHorizontal: 22,
      flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12,
    }}>
      <Text numberOfLines={1} style={{ flex: 1, color: p.accent, fontWeight: '800' }}>
        {current.status === 'Running' ? '●' : 'Ⅱ'}  {current.activity.description || 'Kronometre'}
      </Text>
      <Counter timer={current} receivedAt={active.dataUpdatedAt} compact />
      <ArrowUpRight color={p.accent} size={16} />
    </Pressable>
  </SafeAreaView>;
}
