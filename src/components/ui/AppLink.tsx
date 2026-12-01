import { Pressable, type StyleProp, type ViewStyle } from 'react-native';
import { AppText } from './AppText';

/** A text action ("See all", "Open planner"): reads as a link, but keeps a 44pt touch target. */
export function AppLink({ label, onPress, tone = 'accent', align, role = 'link', style }: {
  label: string; onPress: () => void; tone?: 'accent' | 'secondary'; align?: 'left' | 'center' | 'right';
  role?: 'link' | 'button'; style?: StyleProp<ViewStyle>;
}) {
  return (
    <Pressable accessibilityRole={role} accessibilityLabel={label} onPress={onPress} hitSlop={{ left: 8, right: 8 }}
      style={({ pressed }) => [{
        minHeight: 44, justifyContent: 'center', opacity: pressed ? 0.6 : 1,
        alignSelf: align === 'center' ? 'center' : align === 'right' ? 'flex-end' : 'flex-start',
      }, style]}>
      <AppText variant="footnote" tone={tone} weight="semibold" align={align}>{label}</AppText>
    </Pressable>
  );
}
