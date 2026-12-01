import type { PropsWithChildren, ReactNode } from 'react';
import {
  ActivityIndicator, Pressable, ScrollView, Text, TextInput, View, useColorScheme,
  type TextInputProps,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

export function usePalette() {
  return useColorScheme() === 'dark'
    ? { background: '#111613', surface: '#1A231E', text: '#F1F5EF', muted: '#A9B6AD', border: '#314138', soft: '#24372D', accent: '#A3D9BF', ink: '#12251E', hero: '#1B3C32', heroText: '#F7FBF8', heroMuted: '#CADDD5', highlight: '#B9E8C9', error: '#F08089' }
    : { background: '#F4F5EF', surface: '#FFFFFF', text: '#14221B', muted: '#54655A', border: '#DCE5DA', soft: '#E4EEE3', accent: '#24634C', ink: '#FFFFFF', hero: '#173A31', heroText: '#F7FBF8', heroMuted: '#CADDD5', highlight: '#B9E8C9', error: '#B72F40' };
}

export function Screen({ title, subtitle, leading, accessory, children }: PropsWithChildren<{ title: string; subtitle?: string; leading?: ReactNode; accessory?: ReactNode }>) {
  const p = usePalette();
  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={{ flex: 1, backgroundColor: p.background }}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 24, paddingBottom: 44, paddingTop: 23, gap: 20, width: '100%', maxWidth: 680, alignSelf: 'center' }}>
        {leading}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
          <View style={{ flex: 1, gap: 5 }}>
            {subtitle && <Text style={{ color: p.muted, fontSize: 14, fontWeight: '600' }}>{subtitle}</Text>}
            <Text accessibilityRole="header" style={{ color: p.text, fontSize: 40, fontWeight: '800', letterSpacing: -1.8 }}>{title}</Text>
          </View>
          {accessory}
        </View>
        {children}
      </ScrollView>
    </SafeAreaView>
  );
}

export function Copy({ children, muted = false }: PropsWithChildren<{ muted?: boolean }>) {
  const p = usePalette();
  return <Text style={{ color: muted ? p.muted : p.text, fontSize: 15, lineHeight: 22 }}>{children}</Text>;
}

export function Section({ title, children }: PropsWithChildren<{ title: string }>) {
  const p = usePalette();
  return (
    <View style={{ gap: 12, backgroundColor: p.surface, padding: 18, borderRadius: 20, borderWidth: 1, borderColor: p.border }}>
      <Text accessibilityRole="header" style={{ color: p.text, fontSize: 19, fontWeight: '700' }}>{title}</Text>
      {children}
    </View>
  );
}

export function Input({ label, trailing, ...props }: TextInputProps & { label: string; trailing?: ReactNode }) {
  const p = usePalette();
  return (
    <View style={{ gap: 7 }}>
      <Text style={{ color: p.text, fontWeight: '700', fontSize: 13 }}>{label}</Text>
      <View style={{ backgroundColor: p.surface, borderRadius: 14, borderColor: p.border, borderWidth: 1,
        flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14 }}>
        <TextInput {...props} accessibilityLabel={label} placeholderTextColor={p.muted}
          style={{ flex: 1, color: p.text, minHeight: 52, fontSize: 16 }} />
        {trailing}
      </View>
    </View>
  );
}

export function Button({ label, onPress, disabled, secondary }: { label: string; onPress: () => void; disabled?: boolean; secondary?: boolean }) {
  const p = usePalette();
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ disabled }} onPress={onPress} disabled={disabled}
      style={({ pressed }) => ({
        minHeight: 50, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 12,
        borderRadius: 14, borderWidth: 1, borderColor: secondary || disabled ? p.border : p.accent,
        backgroundColor: secondary ? p.surface : disabled ? p.soft : p.accent, opacity: pressed ? 0.7 : 1,
      })}>
      <Text style={{ color: secondary ? p.text : disabled ? p.muted : p.ink, fontWeight: '700', fontSize: 14 }}>{label}</Text>
    </Pressable>
  );
}

export function Feedback({ error, busy }: { error?: unknown; busy?: boolean }) {
  const p = usePalette();
  if (busy) return <ActivityIndicator color={p.accent} accessibilityLabel="Yükleniyor" />;
  if (!error) return null;
  return <Text accessibilityRole="alert" style={{ color: p.error }}>{error instanceof Error ? error.message : String(error)}</Text>;
}

export function duration(seconds: number) {
  const whole = Math.max(0, Math.floor(seconds));
  return [Math.floor(whole / 3600), Math.floor(whole / 60) % 60, whole % 60]
    .map(part => String(part).padStart(2, '0')).join(':');
}
