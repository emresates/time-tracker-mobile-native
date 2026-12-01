import { useState } from 'react';
import { Pressable, View } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import { AppText } from '@/components/ui/AppText';
import { ColorDot } from '@/components/ui/controls';
import { useTheme } from '@/theme/ThemeProvider';
import { formatPercent } from '@/utils/format';
import { haptics } from '@/utils/haptics';

export type Slice = { key: string; label: string; value: number; color: string };

/** Keeps the largest `limit - 1` slices and folds the rest into one "Other" slice (no generated 9th hue). */
export function foldSlices(slices: Slice[], otherLabel: string, otherColor: string, limit = 6) {
  const sorted = [...slices].filter(slice => slice.value > 0).sort((a, b) => b.value - a.value);
  if (sorted.length <= limit) return sorted;
  const rest = sorted.slice(limit - 1).reduce((sum, slice) => sum + slice.value, 0);
  return [...sorted.slice(0, limit - 1), { key: '__other', label: otherLabel, value: rest, color: otherColor }];
}

/** 100% horizontal bar with 2px surface gaps, followed by a legend that doubles as the value table. */
export function DistributionBar({ slices, formatValue, summary }: { slices: Slice[]; formatValue: (value: number) => string; summary: string }) {
  const { colors, radius } = useTheme();
  const total = slices.reduce((sum, slice) => sum + slice.value, 0);
  const [selected, setSelected] = useState<string | null>(null);
  if (total <= 0) return null;
  return (
    <View style={{ gap: 12 }}>
      <View accessible accessibilityRole="image" accessibilityLabel={summary}
        style={{ flexDirection: 'row', height: 14, borderRadius: radius.xs, overflow: 'hidden', gap: 2, backgroundColor: colors.surface }}>
        {slices.map(({ key, value: share, color }) => (
          <View key={key} style={{ flex: share, backgroundColor: color, opacity: selected && selected !== key ? 0.35 : 1 }} />
        ))}
      </View>
      <Legend slices={slices} total={total} formatValue={formatValue} selected={selected} onSelect={setSelected} />
    </View>
  );
}

export function Legend({ slices, total, formatValue, selected, onSelect }: {
  slices: Slice[]; total: number; formatValue: (value: number) => string; selected: string | null; onSelect: (key: string | null) => void;
}) {
  const { colors } = useTheme();
  return (
    <View>
      {slices.map(slice => (
        <Pressable key={slice.key} accessibilityRole="button"
          accessibilityLabel={`${slice.label}, ${formatValue(slice.value)}, ${formatPercent(slice.value / total)}`}
          onPress={() => { haptics.selection(); onSelect(selected === slice.key ? null : slice.key); }}
          style={({ pressed }) => ({
            flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8, minHeight: 40,
            backgroundColor: pressed ? colors.surfacePressed : 'transparent', opacity: selected && selected !== slice.key ? 0.5 : 1,
          })}>
          <ColorDot color={slice.color} />
          <AppText style={{ flex: 1 }} numberOfLines={1}>{slice.label}</AppText>
          <AppText variant="subhead" tone="secondary" tabular>{formatPercent(slice.value / total)}</AppText>
          <AppText variant="subhead" weight="semibold" tabular style={{ minWidth: 72, textAlign: 'right' }}>{formatValue(slice.value)}</AppText>
        </Pressable>
      ))}
    </View>
  );
}

function arc(cx: number, cy: number, r: number, start: number, end: number) {
  const point = (angle: number) => [cx + r * Math.cos(angle), cy + r * Math.sin(angle)];
  const [x1, y1] = point(start);
  const [x2, y2] = point(end);
  return `M${x1},${y1} A${r},${r} 0 ${end - start > Math.PI ? 1 : 0} 1 ${x2},${y2}`;
}

/** Donut with a center label. Segments are separated by small angular gaps; selection is driven by the legend. */
export function DonutChart({ slices, formatValue, centerLabel, centerValue, summary, size = 168 }: {
  slices: Slice[]; formatValue: (value: number) => string; centerLabel: string; centerValue: string; summary: string; size?: number;
}) {
  const { colors } = useTheme();
  const [selected, setSelected] = useState<string | null>(null);
  const total = slices.reduce((sum, slice) => sum + slice.value, 0);
  if (total <= 0) return null;
  const stroke = 18;
  const r = (size - stroke) / 2;
  const c = size / 2;
  const gap = slices.length > 1 ? 0.035 : 0;
  const arcs = slices.reduce<{ slice: Slice; start: number; sweep: number }[]>((list, slice) => {
    const previous = list[list.length - 1];
    const start = previous ? previous.start + previous.sweep : -Math.PI / 2;
    return [...list, { slice, start, sweep: (slice.value / total) * Math.PI * 2 }];
  }, []);
  const focus = slices.find(slice => slice.key === selected);
  return (
    <View style={{ gap: 12 }}>
      <View style={{ alignItems: 'center' }} accessible accessibilityRole="image" accessibilityLabel={summary}>
        <Svg width={size} height={size}>
          <Circle cx={c} cy={c} r={r} stroke={colors.surfaceSecondary} strokeWidth={stroke} fill="none" />
          {arcs.map(({ slice, start: from, sweep }) => {
            const start = from + gap / 2;
            const end = from + sweep - gap / 2;
            if (end <= start) return null;
            return (
              <Path key={slice.key} d={sweep >= Math.PI * 2 - 0.001 ? arc(c, c, r, -Math.PI / 2, Math.PI * 1.4999) : arc(c, c, r, start, end)}
                stroke={slice.color} strokeWidth={stroke} fill="none" strokeLinecap="butt"
                opacity={selected && selected !== slice.key ? 0.3 : 1} />
            );
          })}
        </Svg>
        <View pointerEvents="none" style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, alignItems: 'center', justifyContent: 'center', paddingHorizontal: stroke + 10 }}>
          <AppText variant="caption" tone="secondary" numberOfLines={1}>{focus?.label ?? centerLabel}</AppText>
          <AppText variant="headline" tabular numberOfLines={1} adjustsFontSizeToFit>{focus ? formatValue(focus.value) : centerValue}</AppText>
        </View>
      </View>
      <Legend slices={slices} total={total} formatValue={formatValue} selected={selected} onSelect={setSelected} />
    </View>
  );
}
