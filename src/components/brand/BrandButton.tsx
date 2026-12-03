import { useId } from 'react';
import { ActivityIndicator, Pressable, View } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { AppText } from '@/components/ui';
import { brand } from './Logo';

/** Primary call to action on brand (night) surfaces: the icon's cyan → blue → violet gradient. */
export function BrandButton({ label, onPress, loading }: { label: string; onPress: () => void; loading?: boolean }) {
  const id = `brand-${useId().replace(/:/g, '')}`;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} disabled={loading}
      style={({ pressed }) => ({ height: 54, borderRadius: 16, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.88 : 1 })}>
      <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}>
        <Svg width="100%" height="100%">
          <Defs>
            <LinearGradient id={id} x1="0" y1="0" x2="1" y2="1">
              <Stop offset="0" stopColor={brand.cyan} />
              <Stop offset="0.5" stopColor={brand.blue} />
              <Stop offset="1" stopColor={brand.violet} />
            </LinearGradient>
          </Defs>
          <Rect x="0" y="0" width="100%" height="100%" fill={`url(#${id})`} />
        </Svg>
      </View>
      {loading ? <ActivityIndicator color="#FFFFFF" /> : <AppText variant="headline" weight="bold" color="#FFFFFF">{label}</AppText>}
    </Pressable>
  );
}

