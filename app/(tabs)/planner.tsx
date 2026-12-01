import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, View } from 'react-native';
import { Block, DateStrip, Pill, PlanRow } from '../../src/features/dashboard/components';
import { dayKey, shiftDay } from '../../src/features/dashboard/dates';
import { usePlans } from '../../src/features/dashboard/plans';
import { Button, Copy, Feedback, Input, Screen, Section } from '../../src/features/ui';

export default function Planner() {
  const { date } = useLocalSearchParams<{ date?: string }>();
  return <PlannerDay key={date ?? 'today'} initialDate={date} />;
}

function PlannerDay({ initialDate }: { initialDate?: string }) {
  const [date, setDate] = useState(() => {
    const parsed = initialDate && /^\d{4}-\d{2}-\d{2}$/.test(initialDate) ? new Date(initialDate + 'T00:00:00') : new Date();
    return shiftDay(Number.isFinite(parsed.getTime()) ? parsed : new Date(), 0);
  });
  const [adding, setAdding] = useState(false);
  const [title, setTitle] = useState('');
  const [time, setTime] = useState('09:00');
  const [minutes, setMinutes] = useState('30');
  const { plans, edit, profile } = usePlans(dayKey(date));
  const valid = !!title.trim() && /^([01]\d|2[0-3]):[0-5]\d$/.test(time) &&
    /^\d{1,4}$/.test(minutes) && Number(minutes) >= 1 && Number(minutes) <= 1440;

  return <Screen title="Planlayıcı">
    <DateStrip date={date} onChange={setDate} />
    <Feedback busy={profile.isPending || plans.isLoading || edit.isPending} error={edit.error ?? plans.error ?? profile.error} />
    {profile.isError && <Button label="Profili yenile" secondary onPress={() => void profile.refetch()} />}
    {profile.data && !adding && <Pill text="+ Aktivite ekle" selected onPress={() => setAdding(true)} />}
    {adding && <Section title="Yeni aktivite">
      <Input label="Aktivite adı" value={title} onChangeText={setTitle} maxLength={120} />
      <Input label="Başlangıç saati (SS:DD)" value={time} onChangeText={setTime} maxLength={5} />
      <Input label="Süre (dakika)" value={minutes} onChangeText={setMinutes} keyboardType="number-pad" maxLength={4} />
      <Button label="Plana ekle" disabled={!valid || edit.isPending} onPress={() => edit.mutate(
        { type: 'create', title: title.trim(), time, minutes: Number(minutes) },
        { onSuccess: () => { setTitle(''); setAdding(false); } },
      )} />
      <Button label="Vazgeç" secondary disabled={edit.isPending} onPress={() => { setAdding(false); edit.reset(); }} />
    </Section>}
    <Block title="Günlük ajanda">
      {plans.data?.length === 0 && <Copy muted>Bu gün için planlanmış aktivite yok.</Copy>}
      {plans.data?.map(item => <View key={item.id} style={{ gap: 8 }}>
        <PlanRow {...item} done={!!item.completed} />
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          <Button label={item.completed ? 'Tamamlamayı geri al' : 'Tamamla'} secondary disabled={edit.isPending}
            onPress={() => edit.mutate({ type: 'toggle', item })} />
          <Button label="Sil" secondary disabled={edit.isPending} onPress={() => Alert.alert('Aktivite silinsin mi?', item.title, [
            { text: 'Vazgeç', style: 'cancel' },
            { text: 'Sil', style: 'destructive', onPress: () => edit.mutate({ type: 'remove', item }) },
          ])} />
        </View>
      </View>)}
    </Block>
    <Copy muted>Planlar bu cihazda saklanır.</Copy>
  </Screen>;
}
