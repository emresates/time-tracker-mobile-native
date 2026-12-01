import { ChevronLeft, ChevronRight } from 'lucide-react-native';
import type { PropsWithChildren, ReactNode } from 'react';
import { Pressable, Text, View } from 'react-native';
import { usePalette } from '../ui';
import { shiftDay } from './dates';

export function Block({ title, children }: PropsWithChildren<{ title: string }>) {
  const p = usePalette();
  return <View style={{ gap: 12, paddingVertical: 8 }}>
    <Text accessibilityRole="header" style={{ color: p.text, fontSize: 22, fontWeight: '800', letterSpacing: -0.7 }}>{title}</Text>
    {children}
  </View>;
}

export function Pill({ text, onPress, selected = false, label, icon }: { text: string; onPress: () => void; selected?: boolean; label?: string; icon?: ReactNode }) {
  const p = usePalette();
  return <Pressable accessibilityRole="button" accessibilityLabel={label ?? text} accessibilityState={{ selected }}
    onPress={onPress} style={({ pressed }) => ({
      paddingHorizontal: 14, minHeight: 44, flexDirection: 'row', gap: 7, alignItems: 'center', justifyContent: 'center', borderRadius: 24,
      backgroundColor: selected ? p.accent : p.surface, borderWidth: 1, borderColor: selected ? p.accent : p.border,
      opacity: pressed ? 0.65 : 1,
    })}>
    {icon}
    {!!text && <Text style={{ color: selected ? p.ink : p.text, fontWeight: '700' }}>{text}</Text>}
  </Pressable>;
}

export function DateStrip({ date, onChange }: { date: Date; onChange: (date: Date) => void }) {
  const p = usePalette();
  return <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
    <Pill text="" icon={<ChevronLeft size={18} color={p.text} />} label="Önceki gün" onPress={() => onChange(shiftDay(date, -1))} />
    <Text style={{ flex: 1, textAlign: 'center', color: p.text, fontSize: 15, fontWeight: '700' }}>
      {date.toLocaleDateString('tr-TR', { weekday: 'long', day: 'numeric', month: 'long' })}
    </Text>
    <Pill text="" icon={<ChevronRight size={18} color={p.text} />} label="Sonraki gün" onPress={() => onChange(shiftDay(date, 1))} />
  </View>;
}

export function PlanRow({ title, time, minutes, done }: { title: string; time: string; minutes: number; done: boolean }) {
  const p = usePalette();
  return <View style={{ flexDirection: 'row', gap: 14, paddingVertical: 13, borderBottomWidth: 1, borderColor: p.border, alignItems: 'center' }}>
    <Text style={{ color: p.accent, fontWeight: '800', fontVariant: ['tabular-nums'] }}>{time}</Text>
    <View style={{ flex: 1, gap: 4 }}>
      <Text style={{ color: p.text, fontSize: 16, fontWeight: '700', textDecorationLine: done ? 'line-through' : 'none' }}>{title}</Text>
      <Text style={{ color: p.muted, fontSize: 13 }}>{minutes} dk</Text>
    </View>
    {done && <Text accessibilityLabel="Tamamlandı" style={{ color: p.accent, fontSize: 17 }}>✓</Text>}
  </View>;
}

export function Hero({ label, value, detail, icon }: { label: string; value: string; detail: string; icon?: ReactNode }) {
  const p = usePalette();
  return <View style={{ padding: 22, borderRadius: 24, backgroundColor: p.hero, gap: 9 }}>
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
      <Text style={{ color: p.highlight, fontSize: 14, fontWeight: '700' }}>{label}</Text>
      {icon}
    </View>
    <Text style={{ color: p.heroText, fontSize: 46, fontWeight: '800', letterSpacing: -2, fontVariant: ['tabular-nums'] }}>{value}</Text>
    <Text style={{ color: p.heroMuted, fontSize: 14 }}>{detail}</Text>
  </View>;
}
