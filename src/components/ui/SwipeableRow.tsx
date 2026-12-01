import type { LucideIcon } from 'lucide-react-native';
import { useRef, type PropsWithChildren } from 'react';
import { Pressable, View } from 'react-native';
import ReanimatedSwipeable, { type SwipeableMethods } from 'react-native-gesture-handler/ReanimatedSwipeable';
import { useTheme } from '@/theme/ThemeProvider';
import { haptics } from '@/utils/haptics';
import { AppText } from './AppText';

export type SwipeAction = { label: string; icon: LucideIcon; tone: 'accent' | 'success' | 'warning' | 'error'; onPress: () => void };

/**
 * Row with swipe actions (left = leading, right = trailing). Every action must also be reachable without swiping
 * (detail screen or long-press), so screen reader users are never locked out.
 */
export function SwipeableRow({ leading = [], trailing = [], children }: PropsWithChildren<{ leading?: SwipeAction[]; trailing?: SwipeAction[] }>) {
  const ref = useRef<SwipeableMethods>(null);
  const { colors } = useTheme();
  const toneColor = { accent: colors.primary, success: colors.success, warning: colors.warning, error: colors.error };

  const renderActions = (actions: SwipeAction[]) => function SwipeActions() {
    return (
    <View style={{ flexDirection: 'row' }}>
      {actions.map(action => (
        <Pressable key={action.label} accessibilityRole="button" accessibilityLabel={action.label}
          onPress={() => { haptics.selection(); ref.current?.close(); action.onPress(); }}
          style={{ width: 76, alignItems: 'center', justifyContent: 'center', gap: 4, backgroundColor: toneColor[action.tone] }}>
          <action.icon size={20} color={colors.onStatus} />
          <AppText variant="caption" color={colors.onStatus} numberOfLines={1}>{action.label}</AppText>
        </Pressable>
      ))}
    </View>
    );
  };

  return (
    <ReanimatedSwipeable
      ref={ref}
      friction={2}
      overshootLeft={false}
      overshootRight={false}
      renderLeftActions={leading.length ? renderActions(leading) : undefined}
      renderRightActions={trailing.length ? renderActions(trailing) : undefined}>
      <View style={{ backgroundColor: colors.surface }}>{children}</View>
    </ReanimatedSwipeable>
  );
}
