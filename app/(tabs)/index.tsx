import { useRouter } from 'expo-router';
import { CalendarPlus, Clock3, Play } from 'lucide-react-native';
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useEntries, useTimer } from '../../src/features/data';
import { Block, DateStrip, Hero, Pill, PlanRow } from '../../src/features/dashboard/components';
import { dayKey, shiftDay, shortDuration } from '../../src/features/dashboard/dates';
import { recordedOn } from '../../src/features/dashboard/metrics';
import { usePlans } from '../../src/features/dashboard/plans';
import { Copy, Feedback, Screen, usePalette } from '../../src/features/ui';

export default function Today() {
  const router = useRouter();
  const p = usePalette();
  const [date, setDate] = useState(() => shiftDay(new Date(), 0));
  const end = shiftDay(date, 1);
  const entries = useEntries(date.toISOString(), end.toISOString());
  const timer = useTimer();
  const { plans, profile } = usePlans(dayKey(date));
  const items = plans.data ?? [];
  const completed = items.filter(item => item.completed).length;
  const minutes = items.reduce((sum, item) => sum + item.minutes, 0);
  const today = dayKey(date) === dayKey(new Date());

  return (
    <Screen title={today ? 'Bugün' : 'Gün özeti'} subtitle={profile.data ? `Merhaba, ${profile.data.displayName}` : undefined}
      accessory={profile.data && <Pressable accessibilityRole="button" accessibilityLabel="Profili aç"
        onPress={() => router.navigate('/profile')} style={{ width: 46, height: 46, borderRadius: 23,
          alignItems: 'center', justifyContent: 'center', backgroundColor: p.soft }}>
        <Text style={{ color: p.accent, fontSize: 17, fontWeight: '800' }}>{profile.data.displayName.trim().slice(0, 1).toLocaleUpperCase('tr-TR')}</Text>
      </Pressable>}>
      <DateStrip date={date} onChange={setDate} />
      {entries.data ? <Hero label="Kaydedilen zaman" value={shortDuration(recordedOn(entries.data, date, end))}
        detail={`${entries.data.length} zaman kaydı`} icon={<Clock3 size={22} color={p.highlight} />} /> : <Feedback error={entries.error} busy={entries.isPending} />}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        <Pill text={timer.data ? 'Kronometreyi aç' : 'Zaman takibi'} icon={<Play size={15} color={p.ink} />} onPress={() => router.push('/track')} selected />
        <Pill text="Günü planla" icon={<CalendarPlus size={17} color={p.accent} />} onPress={() => router.push({ pathname: '/planner', params: { date: dayKey(date) } })} />
      </View>
      <Block title="Günün planı">
        <Feedback error={profile.error ?? plans.error} busy={profile.isPending || plans.isLoading} />
        {plans.data && (items.length ? <View style={{ gap: 9 }}>
          <Copy muted>{completed}/{items.length} tamamlandı · {minutes} dk planlandı</Copy>
          <View style={{ height: 6, borderRadius: 3, backgroundColor: p.soft, overflow: 'hidden' }}>
            <View style={{ width: `${completed / items.length * 100}%`, height: '100%', backgroundColor: p.accent }} />
          </View>
        </View> : <View style={{ backgroundColor: p.surface, borderColor: p.border, borderWidth: 1,
          borderRadius: 18, padding: 16, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <CalendarPlus size={20} color={p.accent} />
          <View style={{ flex: 1 }}><Copy muted>Bu gün için planlanmış aktivite yok.</Copy></View>
        </View>)}
        {items.map(item => <PlanRow key={item.id} {...item} done={!!item.completed} />)}
      </Block>
      {entries.data && entries.data.length > 0 && <Block title="Son kayıtlar">
        {entries.data.slice(0, 3).map(item => <PlanRow key={item.id} title={item.activity.description || 'Zaman kaydı'}
          time={new Date(item.startedAt).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })}
          minutes={Math.round(item.durationSeconds / 60)} done={false} />)}
        <Pill text="Tüm kayıtlar" onPress={() => router.push('/track')} />
      </Block>}
    </Screen>
  );
}
