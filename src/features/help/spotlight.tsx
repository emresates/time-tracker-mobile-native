// Coach marks: dims the screen, cuts a hole around a real control and explains it in a bubble next to it.
// Screens wrap controls in <SpotlightTarget id="…">; startSpotlight() walks through a list of targets. Targets that
// are not on screen (hidden section, running timer instead of the start button, scrolled away) are skipped.
import { useEffect, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Animated, Easing, Modal, Pressable, useWindowDimensions, View, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { create } from 'zustand';
import { AppButton, AppLink, AppText } from '@/components/ui';
import { useTheme } from '@/theme/ThemeProvider';
import { haptics } from '@/utils/haptics';

/** `action`: tapping the highlighted control runs it (and is used directly if the control is not on screen). */
export type SpotlightStep = { target: string; title: string; body: string; action?: () => void };

type Measurable = { measureInWindow: (callback: (x: number, y: number, width: number, height: number) => void) => void };
const targets = new Map<string, Measurable>();

/** `direction`: which way the user last moved, so a missing target is skipped the same way. */
type SpotlightState = { steps: SpotlightStep[]; index: number; direction: 1 | -1; tag?: string; onClose?: (finished: boolean) => void };
const useSpotlight = create<SpotlightState>(() => ({ steps: [], index: 0, direction: 1 }));

/** Shows the steps one by one. `onClose(finished)` runs when the user finishes or skips. */
export function startSpotlight(steps: SpotlightStep[], onClose?: (finished: boolean) => void, tag?: string) {
  useSpotlight.setState({ steps, index: 0, direction: 1, onClose, tag });
}

/** Ends a run started with `tag` without calling its onClose, e.g. when its screen is left mid-way (it can start again). */
export function stopSpotlight(tag: string) {
  if (useSpotlight.getState().tag === tag) useSpotlight.setState({ steps: [], index: 0, onClose: undefined, tag: undefined });
}

export const isSpotlightActive = () => useSpotlight.getState().steps.length > 0;

function close(finished: boolean) {
  const { onClose } = useSpotlight.getState();
  useSpotlight.setState({ steps: [], index: 0, onClose: undefined, tag: undefined });
  onClose?.(finished);
}

function go(delta: number) {
  const { steps, index } = useSpotlight.getState();
  const next = index + delta;
  if (next >= steps.length) close(true);
  else useSpotlight.setState({ index: Math.max(0, next), direction: delta < 0 ? -1 : 1 });
}

/** Marks a control that the spotlight can point at. `style` should carry the layout the child needs (e.g. flex). */
export function SpotlightTarget({ id, children, style }: { id: string; children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return (
    <View collapsable={false} style={style} ref={node => {
      if (!node) return;
      targets.set(id, node);
      return () => { if (targets.get(id) === node) targets.delete(id); };
    }}>
      {children}
    </View>
  );
}

type Rect = { x: number; y: number; width: number; height: number };

function roundedHole({ x, y, width, height }: Rect, r: number) {
  return `M${x + r},${y} H${x + width - r} A${r},${r} 0 0 1 ${x + width},${y + r} V${y + height - r} A${r},${r} 0 0 1 ${x + width - r},${y + height}`
    + ` H${x + r} A${r},${r} 0 0 1 ${x},${y + height - r} V${y + r} A${r},${r} 0 0 1 ${x + r},${y} Z`;
}

/** Mounted once at the root. */
export function SpotlightOverlay() {
  const { t } = useTranslation();
  const { colors, radius, reduceMotion } = useTheme();
  const { width: screenWidth, height: screenHeight } = useWindowDimensions();
  const steps = useSpotlight(state => state.steps);
  const index = useSpotlight(state => state.index);
  const step = steps[index] as SpotlightStep | undefined;
  // The measured rect belongs to one step; a stale one is ignored while the next target is measured.
  const [found, setFound] = useState<{ step: SpotlightStep; rect: Rect } | null>(null);
  const rect = found && found.step === step ? found.rect : null;
  const [pulse] = useState(() => new Animated.Value(0));

  // Find the target: it may still be mounting (navigation) or animating in, so retry for a moment.
  useEffect(() => {
    if (!step) return;
    let cancelled = false;
    let tries = 0;
    let timer: ReturnType<typeof setTimeout>;
    const miss = () => {
      if (cancelled) return;
      if (++tries < 15) timer = setTimeout(attempt, 100);
      else if (step.action) { close(false); step.action(); }
      else go(useSpotlight.getState().direction);
    };
    const attempt = () => {
      const node = targets.get(step.target);
      if (!node) { miss(); return; }
      node.measureInWindow((x, y, width, height) => {
        if (cancelled) return;
        // Fully visible targets are used as they are, wherever they are (the tab bar sits at the very bottom).
        // A tall one running off screen (a list) is clipped, as long as enough of it shows.
        if (width <= 0 || height <= 0) { miss(); return; }
        if (y >= 0 && y + height <= screenHeight) { setFound({ step, rect: { x, y, width, height } }); return; }
        const top = Math.max(y, 0);
        const bottom = Math.min(y + height, screenHeight - 100);
        if (bottom - top >= 48) setFound({ step, rect: { x, y: top, width, height: bottom - top } }); else miss();
      });
    };
    timer = setTimeout(attempt, index === 0 ? 450 : 60);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [step, index, screenHeight]);

  useEffect(() => {
    if (!rect || reduceMotion) return;
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(pulse, { toValue: 1, duration: 900, easing: Easing.out(Easing.quad), useNativeDriver: true }),
      Animated.timing(pulse, { toValue: 0, duration: 0, useNativeDriver: true }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [rect, reduceMotion, pulse]);

  if (!step) return null;
  const pad = 6;
  const hole = rect ? { x: rect.x - pad, y: rect.y - pad, width: rect.width + pad * 2, height: rect.height + pad * 2 } : null;
  const holeRadius = hole ? Math.min(radius.lg, hole.height / 2) : 0;
  const below = hole ? hole.y + hole.height / 2 < screenHeight / 2 : true;
  const caretX = hole ? Math.min(screenWidth - 36, Math.max(28, hole.x + hole.width / 2)) : 0;
  const last = index === steps.length - 1;

  return (
    <Modal visible={!!hole || index > 0} transparent animationType="fade" statusBarTranslucent onRequestClose={() => close(false)}>
      <Svg width={screenWidth} height={screenHeight} style={{ position: 'absolute' }}>
        <Path fill="rgba(8, 12, 28, 0.72)" fillRule="evenodd"
          d={`M0,0 H${screenWidth} V${screenHeight} H0 Z ${hole ? roundedHole(hole, holeRadius) : ''}`} />
      </Svg>
      {hole ? (
        <>
          <Animated.View pointerEvents="none" style={{
            position: 'absolute', left: hole.x, top: hole.y, width: hole.width, height: hole.height, borderRadius: holeRadius,
            borderWidth: 2, borderColor: colors.primary,
            opacity: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.9, 0] }),
            transform: [{ scale: pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 1.08] }) }],
          }} />
          <View pointerEvents="none" style={{ position: 'absolute', left: hole.x, top: hole.y, width: hole.width, height: hole.height,
            borderRadius: holeRadius, borderWidth: 2, borderColor: colors.primary }} />
          {/* Tapping the highlighted control moves on. */}
          <Pressable accessibilityRole="button" accessibilityLabel={last ? t('help.spotlight.finish') : t('help.spotlight.next')}
            onPress={() => {
              haptics.selection();
              if (step.action) { const run = step.action; close(true); run(); return; }
              go(1);
            }}
            style={{ position: 'absolute', left: hole.x, top: hole.y, width: hole.width, height: hole.height }} />
          <View style={{ position: 'absolute', left: 16, right: 16, ...(below ? { top: hole.y + hole.height + 14 } : { bottom: screenHeight - hole.y + 14 }) }}>
            <View style={{ position: 'absolute', left: caretX - 16 - 8, width: 16, height: 16, backgroundColor: colors.surface, transform: [{ rotate: '45deg' }],
              ...(below ? { top: -7 } : { bottom: -7 }) }} />
            <View accessibilityViewIsModal style={{ backgroundColor: colors.surface, borderRadius: radius.lg, padding: 16, gap: 8 }}>
              <AppText variant="caption" weight="semibold" tone="accent">{t('help.spotlight.counter', { current: index + 1, total: steps.length })}</AppText>
              <AppText variant="headline" accessibilityRole="header">{step.title}</AppText>
              <AppText variant="subhead" tone="secondary">{step.body}</AppText>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingTop: 6 }}>
                {steps.length > 1 && !last ? (
                  <AppLink label={t('help.spotlight.skip')} tone="secondary" role="button" onPress={() => close(false)} />
                ) : null}
                <View style={{ flex: 1 }} />
                {index > 0 ? <AppButton label={t('common.back')} size="sm" variant="secondary" onPress={() => go(-1)} /> : null}
                <AppButton label={last ? t('help.spotlight.finish') : t('help.spotlight.next')} size="sm"
                  onPress={() => go(1)} />
              </View>
            </View>
          </View>
        </>
      ) : null}
    </Modal>
  );
}
