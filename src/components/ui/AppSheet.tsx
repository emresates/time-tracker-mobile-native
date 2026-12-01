import { Check, ChevronDown } from 'lucide-react-native';
import { useState, type PropsWithChildren, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '@/theme/ThemeProvider';
import { AppSearchBar } from './AppInput';
import { AppText } from './AppText';
import { ColorDot } from './controls';

/** Bottom sheet on top of the current screen. Dismiss by tapping the scrim or the system back gesture. */
export function AppBottomSheet({ visible, onClose, title, children, footer }: PropsWithChildren<{
  visible: boolean; onClose: () => void; title?: string; footer?: ReactNode;
}>) {
  const { colors, radius, reduceMotion } = useTheme();
  const insets = useSafeAreaInsets();
  const { t } = useTranslation();
  return (
    <Modal visible={visible} transparent animationType={reduceMotion ? 'fade' : 'slide'} onRequestClose={onClose} statusBarTranslucent>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <Pressable accessibilityRole="button" accessibilityLabel={t('common.close')} onPress={onClose} style={{ flex: 1, backgroundColor: colors.overlay }} />
        <View style={{ backgroundColor: colors.surface, borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl, paddingBottom: insets.bottom + 12, maxHeight: '86%' }}>
          <View style={{ alignItems: 'center', paddingTop: 8 }}>
            <View style={{ width: 36, height: 5, borderRadius: 3, backgroundColor: colors.borderStrong }} />
          </View>
          {title ? <AppText variant="headline" align="center" accessibilityRole="header" style={{ paddingVertical: 12 }}>{title}</AppText> : <View style={{ height: 12 }} />}
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 8, gap: 12 }}>
            {children}
          </ScrollView>
          {footer ? <View style={{ paddingHorizontal: 20, paddingTop: 8 }}>{footer}</View> : null}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

export type SelectOption<T extends string> = { value: T; label: string; description?: string; color?: string };

/** Field that opens a searchable option sheet. `null` value represents "none" when `noneLabel` is provided. */
export function AppSelect<T extends string>({ label, value, options, onChange, placeholder, noneLabel, searchable, disabled, renderTrigger }: {
  label: string; value: T | null; options: SelectOption<T>[]; onChange: (value: T | null) => void;
  placeholder?: string; noneLabel?: string; searchable?: boolean; disabled?: boolean;
  /** Replaces the labelled field with a custom control that opens the same option sheet. */
  renderTrigger?: (open: () => void) => ReactNode;
}) {
  const { colors, radius } = useTheme();
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const selected = options.find(option => option.value === value);
  const filtered = search ? options.filter(option => option.label.toLocaleLowerCase().includes(search.toLocaleLowerCase())) : options;
  const choose = (next: T | null) => { onChange(next); setOpen(false); setSearch(''); };
  return (
    <View style={{ gap: 6 }}>
      {renderTrigger ? renderTrigger(() => setOpen(true)) : <>
      <AppText variant="footnote" weight="semibold" tone="secondary">{label}</AppText>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${selected?.label ?? noneLabel ?? placeholder ?? ''}`}
        accessibilityState={{ disabled: !!disabled }}
        disabled={disabled}
        onPress={() => setOpen(true)}
        style={({ pressed }) => ({
          minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, borderRadius: radius.md,
          borderWidth: 1, borderColor: colors.border, backgroundColor: pressed ? colors.surfacePressed : disabled ? colors.surfaceSecondary : colors.surface,
        })}>
        {selected?.color ? <ColorDot color={selected.color} /> : null}
        <AppText style={{ flex: 1 }} tone={selected ? 'primary' : 'tertiary'} numberOfLines={1}>{selected?.label ?? noneLabel ?? placeholder ?? ''}</AppText>
        <ChevronDown size={18} color={colors.textSecondary} />
      </Pressable>
      </>}
      <AppBottomSheet visible={open} onClose={() => { setOpen(false); setSearch(''); }} title={label}>
        {searchable && options.length > 8 ? <AppSearchBar value={search} onChangeText={setSearch} /> : null}
        <View style={{ borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, overflow: 'hidden' }}>
          {noneLabel ? <OptionRow label={noneLabel} selected={value === null} onPress={() => choose(null)} /> : null}
          {filtered.map(option => (
            <OptionRow key={option.value} label={option.label} description={option.description} color={option.color}
              selected={option.value === value} onPress={() => choose(option.value)} />
          ))}
        </View>
        {search && !filtered.length ? <AppText variant="subhead" tone="secondary" align="center" style={{ paddingVertical: 8 }}>{t('common.noMatches')}</AppText> : null}
      </AppBottomSheet>
    </View>
  );
}

function OptionRow({ label, description, color, selected, onPress }: { label: string; description?: string; color?: string; selected: boolean; onPress: () => void }) {
  const { colors } = useTheme();
  return (
    <Pressable accessibilityRole="radio" accessibilityState={{ selected }} accessibilityLabel={label} onPress={onPress}
      style={({ pressed }) => ({
        flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 12, minHeight: 48,
        borderBottomWidth: 1, borderColor: colors.border, backgroundColor: pressed ? colors.surfacePressed : colors.surface,
      })}>
      {color ? <ColorDot color={color} /> : null}
      <View style={{ flex: 1 }}>
        <AppText numberOfLines={1}>{label}</AppText>
        {description ? <AppText variant="footnote" tone="secondary" numberOfLines={1}>{description}</AppText> : null}
      </View>
      {selected ? <Check size={18} color={colors.primary} strokeWidth={2.6} /> : null}
    </Pressable>
  );
}
