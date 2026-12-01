import { createContext, useContext, useEffect, useMemo, useState, type PropsWithChildren } from 'react';
import { AccessibilityInfo, useColorScheme } from 'react-native';
import { usePreferences } from '@/stores/preferences';
import {
  chartOther, chartPalette, duration, elevation, iconSize, palettes, radius, resolveEntityColor, spacing, springs, typography,
  type ColorScheme, type Colors,
} from './tokens';

export type Theme = {
  scheme: ColorScheme;
  colors: Colors;
  chart: string[];
  chartOther: string;
  spacing: typeof spacing;
  radius: typeof radius;
  typography: typeof typography;
  iconSize: typeof iconSize;
  duration: typeof duration;
  springs: typeof springs;
  elevation: typeof elevation;
  reduceMotion: boolean;
  entityColor: (value: string | null | undefined, fallbackIndex?: number) => string;
};

function buildTheme(scheme: ColorScheme, reduceMotion: boolean): Theme {
  return {
    scheme,
    colors: palettes[scheme],
    chart: chartPalette[scheme],
    chartOther: chartOther[scheme],
    spacing, radius, typography, iconSize, duration, springs, elevation,
    reduceMotion,
    entityColor: (value, fallbackIndex = 0) => resolveEntityColor(value, scheme, fallbackIndex),
  };
}

const ThemeContext = createContext<Theme>(buildTheme('light', false));

export function ThemeProvider({ children }: PropsWithChildren) {
  const system = useColorScheme();
  const preference = usePreferences(state => state.theme);
  const reducePreference = usePreferences(state => state.reduceMotion);
  const [systemReduce, setSystemReduce] = useState(false);

  useEffect(() => {
    void AccessibilityInfo.isReduceMotionEnabled().then(setSystemReduce).catch(() => undefined);
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setSystemReduce);
    return () => sub.remove();
  }, []);

  const scheme: ColorScheme = preference === 'system' ? (system === 'dark' ? 'dark' : 'light') : preference;
  const theme = useMemo(() => buildTheme(scheme, reducePreference || systemReduce), [scheme, reducePreference, systemReduce]);
  return <ThemeContext.Provider value={theme}>{children}</ThemeContext.Provider>;
}

export const useTheme = () => useContext(ThemeContext);
