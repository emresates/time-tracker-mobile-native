import type { TextStyle } from 'react-native';

export type ColorScheme = 'light' | 'dark';

const light = {
  background: '#F7F8FA',
  surface: '#FFFFFF',
  surfaceSecondary: '#EEF0F4',
  surfacePressed: '#E6E9EF',
  primary: '#5267DF',
  primaryPressed: '#4356C6',
  primarySoft: '#E8EBFB',
  onPrimary: '#FFFFFF',
  text: '#18202E',
  textSecondary: '#727B8C',
  textTertiary: '#A1A8B5',
  border: '#E4E7ED',
  borderStrong: '#D3D7E0',
  success: '#3A9D78',
  successSoft: '#E3F3EC',
  warning: '#D99A42',
  warningSoft: '#FBF0E0',
  error: '#D75C66',
  errorSoft: '#FAE6E8',
  overlay: 'rgba(16, 18, 24, 0.36)',
  shadow: '#18202E',
  timelineNow: '#D75C66',
};

const dark: typeof light = {
  background: '#101218',
  surface: '#181B24',
  surfaceSecondary: '#222633',
  surfacePressed: '#2A2F3D',
  primary: '#8998FF',
  primaryPressed: '#7383F2',
  primarySoft: '#262B47',
  onPrimary: '#101218',
  text: '#F1F3F8',
  textSecondary: '#9BA3B4',
  textTertiary: '#6B7385',
  border: '#2B3040',
  borderStrong: '#394055',
  success: '#65C39B',
  successSoft: '#1D3229',
  warning: '#E6B66C',
  warningSoft: '#3A2F1E',
  error: '#F08089',
  errorSoft: '#3D2328',
  overlay: 'rgba(0, 0, 0, 0.55)',
  shadow: '#000000',
  timelineNow: '#F08089',
};

export const palettes = { light, dark };
export type Colors = typeof light;

/**
 * Categorical palette shared by charts, projects and categories.
 * Each entry has a tone that reads on light and dark surfaces.
 */
export const chartPalette: Record<ColorScheme, string[]> = {
  light: ['#5267DF', '#3A9D78', '#D99A42', '#D75C66', '#3F95C4', '#9466C9', '#C9725A', '#5E8C3A', '#C4579A', '#6F7A8F'],
  dark: ['#8998FF', '#65C39B', '#E6B66C', '#F08089', '#6CB8E2', '#B691E6', '#E39A82', '#8DBA67', '#E383BC', '#9BA3B4'],
};

/** Stored identifiers for user-chosen colors. Values are stable across themes. */
export const entityColors = ['indigo', 'green', 'amber', 'rose', 'sky', 'violet', 'clay', 'olive', 'pink', 'slate'] as const;
export type EntityColor = (typeof entityColors)[number];

export function resolveEntityColor(value: string | null | undefined, scheme: ColorScheme, fallbackIndex = 0) {
  const palette = chartPalette[scheme];
  const index = entityColors.indexOf((value ?? '') as EntityColor);
  if (index >= 0) return palette[index];
  if (value && /^#[0-9a-f]{6}$/i.test(value)) return value;
  return palette[Math.abs(fallbackIndex) % palette.length];
}

export const spacing = { none: 0, xxs: 2, xs: 4, sm: 8, md: 12, lg: 16, xl: 20, xxl: 24, xxxl: 32, huge: 48 } as const;

export const radius = { xs: 4, sm: 8, md: 12, lg: 16, xl: 22, pill: 999 } as const;

export const fontWeight = {
  regular: '400', medium: '500', semibold: '600', bold: '700', heavy: '800',
} as const satisfies Record<string, TextStyle['fontWeight']>;

export const typography = {
  display: { fontSize: 44, lineHeight: 50, fontWeight: fontWeight.bold, letterSpacing: -1.2 },
  largeTitle: { fontSize: 30, lineHeight: 36, fontWeight: fontWeight.bold, letterSpacing: -0.6 },
  title: { fontSize: 22, lineHeight: 28, fontWeight: fontWeight.bold, letterSpacing: -0.3 },
  headline: { fontSize: 17, lineHeight: 22, fontWeight: fontWeight.semibold, letterSpacing: -0.2 },
  body: { fontSize: 16, lineHeight: 22, fontWeight: fontWeight.regular },
  callout: { fontSize: 15, lineHeight: 20, fontWeight: fontWeight.regular },
  subhead: { fontSize: 14, lineHeight: 19, fontWeight: fontWeight.regular },
  footnote: { fontSize: 13, lineHeight: 17, fontWeight: fontWeight.regular },
  caption: { fontSize: 12, lineHeight: 15, fontWeight: fontWeight.medium },
  overline: { fontSize: 11, lineHeight: 14, fontWeight: fontWeight.semibold, letterSpacing: 0.6, textTransform: 'uppercase' },
} as const satisfies Record<string, TextStyle>;
export type TypographyVariant = keyof typeof typography;

export const iconSize = { xs: 14, sm: 16, md: 20, lg: 24, xl: 32 } as const;

export const duration = { instant: 90, fast: 160, normal: 240, slow: 360 } as const;

export const springs = {
  snappy: { damping: 22, stiffness: 320, mass: 0.8 },
  gentle: { damping: 18, stiffness: 180, mass: 1 },
} as const;

export const elevation = {
  none: {},
  low: { shadowOpacity: 0.05, shadowRadius: 6, shadowOffset: { width: 0, height: 2 }, elevation: 1 },
  medium: { shadowOpacity: 0.08, shadowRadius: 14, shadowOffset: { width: 0, height: 6 }, elevation: 4 },
  high: { shadowOpacity: 0.14, shadowRadius: 24, shadowOffset: { width: 0, height: 12 }, elevation: 10 },
} as const;

/** Minimum interactive size (iOS 44pt, Android 48dp). */
export const touchTarget = 44;
