import { useId } from 'react';
import { View } from 'react-native';
import Svg, { Defs, LinearGradient, RadialGradient, Rect, Stop } from 'react-native-svg';
import { brand } from './Logo';

/** Text colors on a night surface (same in light and dark mode). */
export const night = {
  /** Solid fallback behind the gradient (lets iOS compute the card's shadow). */
  base: brand.night,
  text: brand.text,
  textSecondary: brand.textSecondary,
  textTertiary: brand.textTertiary,
  /** Translucent fills for controls on the night surface. */
  control: 'rgba(255,255,255,0.10)',
  controlPressed: 'rgba(255,255,255,0.18)',
  border: brand.border,
};

/**
 * Fills its parent (absolutely positioned, behind the content) with the brand's night indigo, as on the icon,
 * the splash and the widget, plus an optional soft glow of `glow` from the top-right corner. `radius` clips it (the
 * card itself stays unclipped, so its shadow shows).
 */
export function NightSurface({ glow, glowOpacity = 0.55, radius = 0 }: { glow?: string; glowOpacity?: number; radius?: number }) {
  const id = useId().replace(/:/g, '');
  return (
    <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, borderRadius: radius, overflow: 'hidden' }}>
      <Svg width="100%" height="100%">
        <Defs>
          <LinearGradient id={`base-${id}`} x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0" stopColor="#1A2152" />
            <Stop offset="1" stopColor={brand.night} />
          </LinearGradient>
          {glow ? (
            <RadialGradient id={`glow-${id}`} cx="0.95" cy="0" rx="0.85" ry="1.1" fx="0.95" fy="0">
              <Stop offset="0" stopColor={glow} stopOpacity={glowOpacity} />
              <Stop offset="1" stopColor={glow} stopOpacity={0} />
            </RadialGradient>
          ) : null}
          <LinearGradient id={`sheen-${id}`} x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor="#FFFFFF" stopOpacity={0.07} />
            <Stop offset="0.5" stopColor="#FFFFFF" stopOpacity={0} />
          </LinearGradient>
        </Defs>
        <Rect x="0" y="0" width="100%" height="100%" fill={`url(#base-${id})`} />
        {glow ? <Rect x="0" y="0" width="100%" height="100%" fill={`url(#glow-${id})`} /> : null}
        <Rect x="0" y="0" width="100%" height="100%" fill={`url(#sheen-${id})`} />
      </Svg>
    </View>
  );
}
