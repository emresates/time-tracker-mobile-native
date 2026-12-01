import Svg, { Circle, Path, Rect } from 'react-native-svg';
import { useTheme } from '@/theme/ThemeProvider';

/** Brand mark: a rounded tile with a clock arc rising into a trend line. */
export function Logo({ size = 44 }: { size?: number }) {
  const { colors } = useTheme();
  return (
    <Svg width={size} height={size} viewBox="0 0 48 48" accessibilityElementsHidden>
      <Rect x={0} y={0} width={48} height={48} rx={13} fill={colors.primary} />
      <Path d="M24 11a13 13 0 1 0 13 13" stroke={colors.onPrimary} strokeWidth={3.2} strokeLinecap="round" fill="none" opacity={0.55} />
      <Path d="M16 28.5l5.5-5.5 4 4L35 17.5" stroke={colors.onPrimary} strokeWidth={3.2} strokeLinecap="round" strokeLinejoin="round" fill="none" />
      <Circle cx={35} cy={17.5} r={2.6} fill={colors.onPrimary} />
    </Svg>
  );
}
