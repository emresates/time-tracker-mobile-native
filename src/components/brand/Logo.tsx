import { Image } from 'react-native';

/** Brand mark: the app icon (a clock with the Timelance "T"), as the home screen shows it. */
export function Logo({ size = 44 }: { size?: number }) {
  return (
    <Image source={require('../../../assets/brand/mark.png')} accessibilityElementsHidden importantForAccessibility="no"
      style={{ width: size, height: size }} resizeMode="contain" />
  );
}

/** The brand's own colors, independent of the light/dark theme (splash, welcome). */
export const brand = {
  night: '#070B24',
  nightRaised: '#11173A',
  border: 'rgba(255,255,255,0.12)',
  text: '#F4F6FF',
  textSecondary: 'rgba(232,236,255,0.72)',
  textTertiary: 'rgba(232,236,255,0.48)',
  cyan: '#38C7F5',
  blue: '#3F6BFF',
  violet: '#8B5CF6',
} as const;
