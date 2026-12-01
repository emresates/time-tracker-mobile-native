import * as Haptics from 'expo-haptics';
import { usePreferences } from '@/stores/preferences';

const enabled = () => usePreferences.getState().haptics;

export const haptics = {
  success: () => { if (enabled()) void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined); },
  warning: () => { if (enabled()) void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => undefined); },
  impact: () => { if (enabled()) void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => undefined); },
  selection: () => { if (enabled()) void Haptics.selectionAsync().catch(() => undefined); },
};
