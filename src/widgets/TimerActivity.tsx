// iOS Live Activity for the running timer: Lock Screen banner + Dynamic Island.
// This function runs inside the widget extension's JS runtime ('widget' directive): no hooks, no module-scope values,
// only @expo/ui/swift-ui components. Everything it needs (localized labels, colors, times) arrives as props.
import { HStack, Image, Spacer, Text, VStack } from '@expo/ui/swift-ui';
import { font, foregroundStyle, monospacedDigit, padding } from '@expo/ui/swift-ui/modifiers';
import { createLiveActivity, type LiveActivityEnvironment } from 'expo-widgets';

export type TimerActivityProps = {
  title: string;
  subtitle: string;
  /** Status line, already localized ("Running" / "Paused"). */
  statusLabel: string;
  running: boolean;
  /** Epoch ms such that `now - effectiveStart` equals the tracked (pause-free) duration. Used while running. */
  effectiveStart: number;
  /** Frozen display while paused, e.g. "1:23:45". */
  pausedLabel: string;
  /** Hex color of the project. */
  color: string;
  /** Epoch ms when a countdown ends (pomodoro phase). When set and running, the clock counts down to it. */
  endsAt?: number;
  /** SF Symbol shown while running; defaults to a timer. */
  symbol?: 'brain.head.profile' | 'cup.and.saucer.fill';
};

const TimerActivity = (props: TimerActivityProps, environment: LiveActivityEnvironment) => {
  'widget';
  const dark = environment.colorScheme === 'dark';
  const secondary = dark ? '#9BA3B4' : '#727B8C';
  // A counting-up SwiftUI timer keeps ticking on the Lock Screen without the app running.
  const far = new Date(props.effectiveStart + 1000 * 60 * 60 * 24 * 7);
  const clock = (size: number) => props.running
    ? <Text timerInterval={{ lower: new Date(props.effectiveStart), upper: props.endsAt ? new Date(props.endsAt) : far }} countsDown={!!props.endsAt}
        modifiers={[font({ size, weight: 'semibold', design: 'rounded' }), monospacedDigit()]} />
    : <Text modifiers={[font({ size, weight: 'semibold', design: 'rounded' }), monospacedDigit(), foregroundStyle(secondary)]}>{props.pausedLabel}</Text>;
  const symbol = props.running ? props.symbol || 'timer' : 'pause.circle.fill';

  return {
    banner: (
      <HStack spacing={12} modifiers={[padding({ all: 16 })]}>
        <Image systemName={symbol} color={props.color} size={26} />
        <VStack alignment="leading" spacing={2}>
          <Text modifiers={[font({ size: 16, weight: 'semibold' })]}>{props.title}</Text>
          <Text modifiers={[font({ size: 13 }), foregroundStyle(secondary)]}>{props.subtitle || props.statusLabel}</Text>
        </VStack>
        <Spacer />
        {clock(30)}
      </HStack>
    ),
    compactLeading: <Image systemName={symbol} color={props.color} />,
    compactTrailing: clock(14),
    minimal: <Image systemName={symbol} color={props.color} />,
    expandedLeading: (
      <VStack alignment="leading" spacing={2} modifiers={[padding({ leading: 8 })]}>
        <Image systemName={symbol} color={props.color} size={22} />
        <Text modifiers={[font({ size: 12 }), foregroundStyle(secondary)]}>{props.statusLabel}</Text>
      </VStack>
    ),
    expandedTrailing: clock(26),
    expandedBottom: (
      <VStack alignment="leading" spacing={2} modifiers={[padding({ horizontal: 8 })]}>
        <Text modifiers={[font({ size: 15, weight: 'semibold' })]}>{props.title}</Text>
        {props.subtitle ? <Text modifiers={[font({ size: 12 }), foregroundStyle(secondary)]}>{props.subtitle}</Text> : null}
      </VStack>
    ),
  };
};

export default createLiveActivity('TimerActivity', TimerActivity);
