import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Alert, View } from 'react-native';
import { useEntries, useProjects, useTimer } from '../../src/features/data';
import { repeatTimer, startTimer, TimerPanel, useTimerAction } from '../../src/features/timer';
import { Button, Copy, duration, Feedback, Input, Screen, Section } from '../../src/features/ui';
import { Block } from '../../src/features/dashboard/components';
import { entries } from '../../src/services/api';
import type { TimeEntry } from '../../src/services/api/contracts';
import { ApiError } from '../../src/services/api/http';

export default function Track() {
  const client = useQueryClient();
  const router = useRouter();
  const current = useTimer();
  const list = useEntries();
  const projects = useProjects();
  const [projectId, setProjectId] = useState<string | null>(null);
  const [notes, setNotes] = useState('');
  const [minutes, setMinutes] = useState('');
  const mutation = useTimerAction();
  const change = useMutation({
    mutationFn: (operation: () => Promise<unknown>) => operation(),
    onSettled: async () => {
      await Promise.all([client.invalidateQueries({ queryKey: ['entries'] }), client.invalidateQueries({ queryKey: ['summary'] }), client.invalidateQueries({ queryKey: ['sync'] })]);
    },
  });
  const busy = mutation.isPending || current.isPending || !!current.data || current.isError;
  const activity = { description: notes.trim() || null, projectId };
  const retryable = mutation.isError && (!(mutation.error instanceof ApiError) || mutation.error.status >= 500);

  function remove(item: TimeEntry) {
    Alert.alert('Süre kaydı silinsin mi?', '', [
      { text: 'Vazgeç', style: 'cancel' },
      { text: 'Sil', style: 'destructive', onPress: () => change.mutate(() => entries.remove(item)) },
    ]);
  }

  return (
    <Screen title="Zaman takibi">
      <TimerPanel />
      <Button label="Projeleri ve görevleri yönet" secondary onPress={() => router.push('/projects')} />
      <Section title="Yeni aktivite">
        <Feedback busy={projects.isPending || mutation.isPending || change.isPending} error={mutation.error ?? change.error ?? projects.error} />
        <Input label="Aktivite notu" value={notes} onChangeText={setNotes} maxLength={4000} />
        <Button label={projectId ? 'Proje seçimini kaldır' : '✓ Projesiz'} secondary onPress={() => setProjectId(null)} />
        {projects.data?.filter(item => !item.isArchived).map(item => (
          <Button key={item.id} label={(projectId === item.id ? '✓ ' : '') + item.data.name} secondary onPress={() => setProjectId(item.id)} />
        ))}
        <Button label="Kronometreyi başlat" disabled={busy || retryable} onPress={() => mutation.mutate(startTimer(activity))} />
        {retryable && mutation.variables && <Button label="Son kronometre isteğini yeniden dene" secondary
          onPress={() => { if (mutation.variables) mutation.mutate(mutation.variables); }} />}
        <Input label="Şimdi biten süre (dakika)" value={minutes} onChangeText={setMinutes} keyboardType="number-pad" maxLength={5} />
        <Button label="Manuel süre kaydet" secondary disabled={change.isPending || !/^\d{1,5}$/.test(minutes) || Number(minutes) <= 0} onPress={() =>
          change.mutate(async () => {
            const end = Date.now();
            await entries.create({ activity, startedAt: new Date(end - Number(minutes) * 60_000).toISOString(), endedAt: new Date(end).toISOString() });
            setMinutes('');
          })} />
      </Section>
      <Block title="Geçmiş">
        <Feedback busy={list.isPending} error={list.error} />
        {list.isError && <Button label="Geçmişi yenile" secondary onPress={() => void list.refetch()} />}
        {list.data?.length === 0 && <Copy muted>Henüz süre kaydı yok.</Copy>}
        {list.data?.map(item => (
          <Section key={item.id} title={item.activity.description || 'Zaman kaydı'}>
            <Copy muted>{new Date(item.startedAt).toLocaleString('tr-TR')} · {duration(item.durationSeconds)}</Copy>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              <Button label="Tekrarla" secondary disabled={busy || retryable} onPress={() => mutation.mutate(repeatTimer(item.id))} />
              <Button label="Sil" secondary disabled={change.isPending} onPress={() => remove(item)} />
            </View>
          </Section>
        ))}
      </Block>
    </Screen>
  );
}
