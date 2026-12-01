import DateTimePicker, { DateTimePickerAndroid, type DateTimePickerEvent } from '@react-native-community/datetimepicker';
import { Calendar, Check, Clock, Minus, Plus } from 'lucide-react-native';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Platform, Pressable, View } from 'react-native';
import { currentLocale } from '@/locales/i18n';
import { useTheme } from '@/theme/ThemeProvider';
import { entityColors, readableOn } from '@/theme/tokens';
import { formatDate, formatDuration, formatTime, uses24h } from '@/utils/format';
import { haptics } from '@/utils/haptics';
import { AppBottomSheet } from './AppSheet';
import { AppButton } from './AppButton';
import { AppText } from './AppText';
import { entityIcons } from './icons';

function FieldShell({ label, value, icon: Icon, onPress, placeholder, onClear, error, disabled }: {
  label: string; value: string | null; icon: typeof Calendar; onPress: () => void; placeholder?: string; onClear?: () => void; error?: string;
  disabled?: boolean;
}) {
  const { colors, radius } = useTheme();
  const { t } = useTranslation();
  return (
    <View style={{ gap: 6, flex: 1 }}>
      <AppText variant="footnote" weight="semibold" tone="secondary">{label}</AppText>
      <Pressable accessibilityRole="button" accessibilityLabel={`${label}: ${value ?? placeholder ?? ''}`} onPress={onPress}
        disabled={disabled} accessibilityState={{ disabled: !!disabled }}
        style={({ pressed }) => ({ opacity: disabled ? 0.55 : 1,
          minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, borderRadius: radius.md, borderWidth: 1,
          borderColor: error ? colors.error : colors.border, backgroundColor: pressed ? colors.surfacePressed : colors.surface,
        })}>
        <Icon size={17} color={colors.textSecondary} />
        <AppText style={{ flex: 1 }} tone={value ? 'primary' : 'tertiary'} numberOfLines={1} tabular>{value ?? placeholder ?? ''}</AppText>
        {onClear && value && !disabled ? (
          <Pressable accessibilityRole="button" accessibilityLabel={t('common.clear')} hitSlop={10} onPress={onClear}>
            <AppText variant="footnote" tone="accent" weight="semibold">{t('common.clear')}</AppText>
          </Pressable>
        ) : null}
      </Pressable>
      {error ? <AppText variant="footnote" tone="error">{error}</AppText> : null}
    </View>
  );
}

/**
 * Date or time field. Android opens the native dialog; iOS shows the inline/spinner picker in a sheet,
 * committing on Done so scrolling the wheel never writes intermediate values.
 */
export function AppDateTimeField({ label, value, onChange, mode, placeholder, onClear, maximumDate, minimumDate, error, disabled }: {
  label: string; value: Date | null; onChange: (value: Date) => void; mode: 'date' | 'time'; placeholder?: string;
  onClear?: () => void; maximumDate?: Date; minimumDate?: Date; error?: string;
  /** Shown but not editable (e.g. times recorded by the timer). */
  disabled?: boolean;
}) {
  const { t } = useTranslation();
  const { scheme } = useTheme();
  const [draft, setDraft] = useState<Date | null>(null);
  const display = value ? (mode === 'date' ? formatDate(value, 'medium') : formatTime(value)) : null;

  const open = () => {
    const initial = value ?? new Date();
    if (Platform.OS === 'android') {
      DateTimePickerAndroid.open({
        value: initial, mode, is24Hour: uses24h(), maximumDate, minimumDate,
        onChange: (event: DateTimePickerEvent, date?: Date) => { if (event.type === 'set' && date) onChange(date); },
      });
      return;
    }
    setDraft(initial);
  };

  return (
    <>
      <FieldShell label={label} value={display} icon={mode === 'date' ? Calendar : Clock} onPress={open} placeholder={placeholder} onClear={onClear} error={error} disabled={disabled} />
      {Platform.OS === 'ios' ? (
        <AppBottomSheet visible={draft !== null} onClose={() => setDraft(null)} title={label}
          footer={<AppButton label={t('common.done')} icon={Check} onPress={() => { if (draft) onChange(draft); setDraft(null); }} fullWidth />}>
          {draft ? (
            <DateTimePicker value={draft} mode={mode} display={mode === 'date' ? 'inline' : 'spinner'} locale={currentLocale()}
              themeVariant={scheme} is24Hour={uses24h()} maximumDate={maximumDate} minimumDate={minimumDate}
              onChange={(_, date) => { if (date) setDraft(date); }} style={{ alignSelf: 'center' }} />
          ) : null}
        </AppBottomSheet>
      ) : null}
    </>
  );
}

/** Hours/minutes stepper. Value in seconds, `null` = not set. */
export function AppDurationPicker({ label, value, onChange, step = 15 * 60, max = 24 * 3600 * 7, allowClear = true }: {
  label: string; value: number | null; onChange: (value: number | null) => void; step?: number; max?: number; allowClear?: boolean;
}) {
  const { colors, radius } = useTheme();
  const { t } = useTranslation();
  const current = value ?? 0;
  const set = (next: number) => { haptics.selection(); onChange(Math.max(0, Math.min(max, next))); };
  const presets = [15 * 60, 30 * 60, 3600, 2 * 3600, 4 * 3600];
  return (
    <View style={{ gap: 8 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <AppText variant="footnote" weight="semibold" tone="secondary">{label}</AppText>
        {allowClear && value !== null ? (
          <Pressable accessibilityRole="button" hitSlop={10} onPress={() => onChange(null)}>
            <AppText variant="footnote" tone="accent" weight="semibold">{t('common.clear')}</AppText>
          </Pressable>
        ) : null}
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, backgroundColor: colors.surface, padding: 6 }}>
        <Stepper icon={Minus} label={t('common.decrease')} onPress={() => set(current - step)} disabled={current <= 0} />
        <AppText variant="headline" align="center" style={{ flex: 1 }} tabular accessibilityLiveRegion="polite">
          {value === null ? t('common.notSet') : formatDuration(current)}
        </AppText>
        <Stepper icon={Plus} label={t('common.increase')} onPress={() => set(current + step)} disabled={current >= max} />
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
        {presets.map(preset => (
          <Pressable key={preset} accessibilityRole="button" onPress={() => set(preset)}
            style={({ pressed }) => ({ paddingHorizontal: 10, paddingVertical: 6, borderRadius: radius.pill, backgroundColor: preset === value ? colors.primarySoft : pressed ? colors.surfacePressed : colors.surfaceSecondary })}>
            <AppText variant="caption" tone={preset === value ? 'accent' : 'secondary'}>{formatDuration(preset, { compact: true })}</AppText>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

function Stepper({ icon: Icon, label, onPress, disabled }: { icon: typeof Plus; label: string; onPress: () => void; disabled?: boolean }) {
  const { colors, radius } = useTheme();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} disabled={disabled} onPress={onPress}
      style={({ pressed }) => ({ width: 44, height: 40, borderRadius: radius.sm, alignItems: 'center', justifyContent: 'center', backgroundColor: pressed ? colors.surfacePressed : colors.surfaceSecondary, opacity: disabled ? 0.4 : 1 })}>
      <Icon size={18} color={colors.text} />
    </Pressable>
  );
}

export function AppColorPicker({ label, value, onChange }: { label: string; value: string | null; onChange: (value: string) => void }) {
  const theme = useTheme();
  const { t } = useTranslation();
  return (
    <View style={{ gap: 8 }}>
      <AppText variant="footnote" weight="semibold" tone="secondary">{label}</AppText>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
        {entityColors.map((name, index) => {
          const selected = value === name;
          return (
            <Pressable key={name} accessibilityRole="radio" accessibilityState={{ selected }} accessibilityLabel={t(`colors.${name}`)}
              onPress={() => { haptics.selection(); onChange(name); }}
              hitSlop={4}
              style={{ width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: selected ? theme.colors.text : 'transparent' }}>
              <View style={{ width: 28, height: 28, borderRadius: 14, backgroundColor: theme.entityColor(name, index), alignItems: 'center', justifyContent: 'center' }}>
                {selected ? <Check size={15} color={readableOn(theme.entityColor(name, index))} strokeWidth={3} /> : null}
              </View>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

export function AppIconPicker({ label, value, onChange, color }: { label: string; value: string | null; onChange: (value: string) => void; color: string }) {
  const { colors, radius } = useTheme();
  return (
    <View style={{ gap: 8 }}>
      <AppText variant="footnote" weight="semibold" tone="secondary">{label}</AppText>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {Object.entries(entityIcons).map(([name, Icon]) => {
          const selected = value === name;
          return (
            <Pressable key={name} accessibilityRole="radio" accessibilityState={{ selected }} accessibilityLabel={name}
              onPress={() => { haptics.selection(); onChange(name); }}
              style={{ width: 44, height: 44, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center', backgroundColor: selected ? color + '26' : colors.surfaceSecondary, borderWidth: selected ? 1.5 : 0, borderColor: color }}>
              <Icon size={20} color={selected ? color : colors.textSecondary} />
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

/** Integer stepper, e.g. "every 2 weeks" or "10 times". */
export function AppNumberStepper({ label, value, onChange, min = 1, max = 999, format }: {
  label: string; value: number; onChange: (value: number) => void; min?: number; max?: number; format?: (value: number) => string;
}) {
  const { colors, radius } = useTheme();
  const { t } = useTranslation();
  const set = (next: number) => { haptics.selection(); onChange(Math.max(min, Math.min(max, next))); };
  return (
    <View style={{ gap: 8 }}>
      <AppText variant="footnote" weight="semibold" tone="secondary">{label}</AppText>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, backgroundColor: colors.surface, padding: 6 }}>
        <Stepper icon={Minus} label={t('common.decrease')} onPress={() => set(value - 1)} disabled={value <= min} />
        <AppText variant="headline" align="center" style={{ flex: 1 }} tabular accessibilityLiveRegion="polite">{format ? format(value) : String(value)}</AppText>
        <Stepper icon={Plus} label={t('common.increase')} onPress={() => set(value + 1)} disabled={value >= max} />
      </View>
    </View>
  );
}
