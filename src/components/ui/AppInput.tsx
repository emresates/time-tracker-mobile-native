import { Search, X } from 'lucide-react-native';
import { forwardRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, TextInput, View, type TextInputInstance, type TextInputProps } from 'react-native';
import { useTheme } from '@/theme/ThemeProvider';
import { AppText } from './AppText';

export type AppInputProps = TextInputProps & {
  label?: string;
  hint?: string;
  error?: string;
  trailing?: ReactNode;
  leading?: ReactNode;
};

export const AppInput = forwardRef<TextInputInstance, AppInputProps>(function AppInput(
  { label, hint, error, trailing, leading, multiline, style, onFocus, onBlur, editable = true, ...props }, ref) {
  const { colors, radius, typography } = useTheme();
  const [focused, setFocused] = useState(false);
  return (
    <View style={{ gap: 6 }}>
      {label ? <AppText variant="footnote" weight="semibold" tone="secondary">{label}</AppText> : null}
      <View style={{
        flexDirection: 'row', alignItems: multiline ? 'flex-start' : 'center', gap: 8, paddingHorizontal: 14,
        minHeight: multiline ? 96 : 48, borderRadius: radius.md, borderWidth: 1,
        borderColor: error ? colors.error : focused ? colors.primary : colors.border,
        backgroundColor: editable ? colors.surface : colors.surfaceSecondary,
      }}>
        {leading}
        <TextInput
          ref={ref}
          accessibilityLabel={label ?? props.placeholder}
          accessibilityHint={error ?? hint}
          placeholderTextColor={colors.textTertiary}
          selectionColor={colors.primary}
          editable={editable}
          multiline={multiline}
          textAlignVertical={multiline ? 'top' : 'center'}
          onFocus={event => { setFocused(true); onFocus?.(event); }}
          onBlur={event => { setFocused(false); onBlur?.(event); }}
          style={[typography.body, { flex: 1, color: colors.text, paddingVertical: multiline ? 12 : 10, minHeight: multiline ? 96 : 46 }, style]}
          {...props}
        />
        {trailing}
      </View>
      {error ? <AppText variant="footnote" tone="error" accessibilityRole="alert">{error}</AppText>
        : hint ? <AppText variant="footnote" tone="tertiary">{hint}</AppText> : null}
    </View>
  );
});

export function AppTextArea(props: AppInputProps) {
  return <AppInput multiline {...props} />;
}

export function AppSearchBar({ value, onChangeText, placeholder }: { value: string; onChangeText: (value: string) => void; placeholder?: string }) {
  const { colors, radius, typography } = useTheme();
  const { t } = useTranslation();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, height: 40, borderRadius: radius.md, backgroundColor: colors.surfaceSecondary }}>
      <Search size={17} color={colors.textSecondary} />
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder ?? t('common.search')}
        placeholderTextColor={colors.textTertiary}
        accessibilityLabel={placeholder ?? t('common.search')}
        returnKeyType="search"
        autoCorrect={false}
        style={[typography.callout, { flex: 1, color: colors.text, paddingVertical: 0 }]}
      />
      {value ? (
        <Pressable accessibilityRole="button" accessibilityLabel={t('common.clear')} hitSlop={10} onPress={() => onChangeText('')}>
          <X size={16} color={colors.textSecondary} />
        </Pressable>
      ) : null}
    </View>
  );
}
