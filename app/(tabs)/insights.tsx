import { useState } from 'react';
import { Text, View } from 'react-native';
import { useEntries, useProjects } from '../../src/features/data';
import { Block, Hero, Pill } from '../../src/features/dashboard/components';
import { shiftDay, shortDuration } from '../../src/features/dashboard/dates';
import { projectBreakdown, recordedOn } from '../../src/features/dashboard/metrics';
import { Copy, Feedback, Screen, usePalette } from '../../src/features/ui';

export default function Insights() {
  const p = usePalette();
  const [period, setPeriod] = useState(7);
  const end = shiftDay(new Date(), 1);
  const start = shiftDay(end, -period);
  const entries = useEntries(start.toISOString(), end.toISOString());
  const projects = useProjects();
  const items = entries.data ?? [];
  const daily = Array.from({ length: period }, (_, index) => {
    const date = shiftDay(start, index);
    return { date, seconds: recordedOn(items, date, shiftDay(date, 1)) };
  });
  const max = Math.max(1, ...daily.map(day => day.seconds));
  const breakdown = projectBreakdown(items, start, end);

  return <Screen title="Analiz">
    <View accessibilityRole="toolbar" style={{ flexDirection: 'row', gap: 8 }}>
      {[7, 30].map(days => <Pill key={days} text={`Son ${days} gün`} selected={period === days} onPress={() => setPeriod(days)} />)}
    </View>
    <Feedback busy={entries.isPending} error={entries.error} />
    {entries.data && <>
      <Hero label="Toplam kaydedilen zaman" value={shortDuration(recordedOn(items, start, end))}
        detail={`${daily.filter(day => day.seconds > 0).length} aktif gün · ${items.length} kayıt`} />
      <Block title="Günlük dağılım">
        {items.length === 0 ? <Copy muted>Bu dönem için zaman kaydı bulunamadı.</Copy> : <>
          <View style={{ height: 134, flexDirection: 'row', alignItems: 'flex-end', gap: period === 7 ? 10 : 3, borderBottomWidth: 1, borderColor: p.border }}>
            {daily.map(({ date, seconds }) => <View key={date.getTime()} accessible
              accessibilityLabel={`${date.toLocaleDateString('tr-TR')}, ${shortDuration(seconds)}`}
              style={{ flex: 1, height: Math.max(2, seconds / max * 125), borderTopLeftRadius: 4,
                borderTopRightRadius: 4, backgroundColor: seconds > 0 ? p.accent : p.border }} />)}
          </View>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
            <Copy muted>{start.toLocaleDateString('tr-TR', { day: 'numeric', month: 'short' })}</Copy>
            <Copy muted>{shiftDay(end, -1).toLocaleDateString('tr-TR', { day: 'numeric', month: 'short' })}</Copy>
          </View>
        </>}
      </Block>
      {breakdown.length > 0 && <Block title="Projeye göre">
        {breakdown.map(([id, seconds]) => <View key={id ?? 'unassigned'} style={{
          flexDirection: 'row', justifyContent: 'space-between', gap: 10, paddingVertical: 12, borderBottomWidth: 1, borderColor: p.border,
        }}>
          <Text style={{ flex: 1, color: p.text, fontWeight: '700' }}>{id ? projects.data?.find(project => project.id === id)?.data.name ?? 'Proje' : 'Projesiz kayıtlar'}</Text>
          <Copy muted>{shortDuration(seconds)}</Copy>
        </View>)}
      </Block>}
    </>}
  </Screen>;
}
