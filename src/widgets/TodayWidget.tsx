// Home screen widget "Today" in three sizes (small, medium, large).
// Runs inside the widget extension's JS runtime ('widget' directive): no hooks, no module-scope values, only
// @expo/ui/swift-ui components. Everything arrives as props from the app (see features/widgets/snapshot.ts);
// "now" is the timeline entry's date, so current/next blocks move on without the app running, and running clocks
// are native SwiftUI timers.
import { Button, Divider, HStack, Image, Link, ProgressView, Spacer, Text, VStack } from '@expo/ui/swift-ui';
import {
  accessibilityLabel, buttonStyle, font, foregroundStyle, frame, layoutPriority, lineLimit, minimumScaleFactor, monospacedDigit, opacity, padding, tint, widgetURL,
} from '@expo/ui/swift-ui/modifiers';
import { createWidget, type WidgetEnvironment } from 'expo-widgets';
import type { TodayWidgetProps } from '@/features/widgets/snapshot';

const TodayWidget = (props: TodayWidgetProps, environment: WidgetEnvironment) => {
  'widget';
  const dark = environment.colorScheme === 'dark';
  const pick = (color: [string, string]) => (dark ? color[1] : color[0]);
  const secondary = dark ? '#9BA3B4' : '#6B7385';
  const accent = dark ? '#8998FF' : '#4F63D9';
  const family = environment.widgetFamily ?? 'systemSmall';
  const nowValue = environment.date ? new Date(environment.date as unknown as string).getTime() : props.generatedAt;
  const now = Number.isFinite(nowValue) ? nowValue : props.generatedAt;
  const items = props.items ?? [];
  const current = items.find(item => !item.done && item.start <= now && item.end > now) ?? null;
  const upcoming = items.filter(item => !item.done && item.start > now);
  const far = (start: number) => new Date(start + 7 * 24 * 3_600_000);
  const clockText = (seconds: number) => {
    const value = Math.max(0, Math.round(seconds));
    const h = Math.floor(value / 3600);
    const m = Math.floor((value % 3600) / 60);
    const sec = String(value % 60).padStart(2, '0');
    return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
  };

  // Controls pressed on this widget are applied here at once (the app applies them for real on its next run).
  const commands = props.commands ?? [];
  let timer = props.timer ? { ...props.timer } : null;
  let todayStart: number | null = props.todayEffectiveStart ?? null;
  let frozenTotal: number | null = null;
  let frozenElapsed = timer ? timer.elapsedSeconds : 0;
  let frozenRemaining = timer ? timer.remainingSeconds : null;
  for (const command of commands) {
    if (!timer || command.target !== timer.id) continue;
    if (command.action === 'pause' && timer.running) {
      frozenElapsed = (command.at - timer.effectiveStart) / 1000;
      frozenRemaining = timer.endsAt ? (timer.endsAt - command.at) / 1000 : frozenRemaining;
      if (todayStart) { frozenTotal = (command.at - todayStart) / 1000; todayStart = null; }
      timer = { ...timer, running: false };
    } else if (command.action === 'resume' && !timer.running) {
      timer = {
        ...timer, running: true, effectiveStart: command.at - frozenElapsed * 1000,
        endsAt: frozenRemaining !== null && frozenRemaining !== undefined ? command.at + frozenRemaining * 1000 : null,
      };
      if (frozenTotal !== null && timer.kind === 'timer') { todayStart = command.at - frozenTotal * 1000; frozenTotal = null; }
    } else if (command.action === 'skip' && timer.kind === 'pomodoro' && timer.next) {
      const next = timer.next;
      frozenElapsed = 0;
      frozenRemaining = next.seconds;
      timer = {
        ...timer, detail: next.autoStart ? next.detail : `${next.detail} · ${props.labels.ready}`, running: next.autoStart, next: null,
        effectiveStart: command.at, endsAt: next.autoStart ? command.at + next.seconds * 1000 : null,
      };
    } else if (command.action === 'stop') {
      if (todayStart) { frozenTotal = (command.at - todayStart) / 1000; todayStart = null; }
      timer = null;
    }
  }
  if (timer && !timer.running) timer = { ...timer, staticLabel: clockText(frozenRemaining ?? frozenElapsed) };

  const total = (size: number) => todayStart
    ? <Text timerInterval={{ lower: new Date(todayStart), upper: far(todayStart) }} countsDown={false}
        modifiers={[font({ size, weight: 'bold', design: 'rounded' }), monospacedDigit()]} />
    : <Text modifiers={[font({ size, weight: 'bold', design: 'rounded' }), monospacedDigit(), lineLimit(1)]}>{frozenTotal !== null ? clockText(frozenTotal) : props.trackedLabel}</Text>;

  // Interactive controls (iOS 17+): run in the widget without opening the app.
  const press = (action: 'pause' | 'resume' | 'stop' | 'skip') => () => (timer
    ? { commands: [...commands, { action, at: Date.now(), target: timer.id }] }
    : {});
  const control = (target: string, symbol: string, label: string, action: 'pause' | 'resume' | 'stop' | 'skip', size: number, color: string) => (
    <Button key={target} target={target} onPress={press(action)} modifiers={[buttonStyle('plain')]}>
      <Image systemName={symbol as 'pause.circle.fill'} color={color} size={size} modifiers={[accessibilityLabel(label)]} />
    </Button>
  );
  const controls = (size: number) => timer ? (
    <HStack spacing={size * 0.6}>
      {timer.running
        ? control('toggle', 'pause.circle.fill', props.labels.pause, 'pause', size, accent)
        : control('toggle', 'play.circle.fill', props.labels.resume, 'resume', size, accent)}
      {timer.kind === 'pomodoro' && timer.next ? control('skip', 'forward.end.circle.fill', props.labels.skip, 'skip', size, secondary) : null}
      {control('stop', 'stop.circle.fill', props.labels.stop, 'stop', size, dark ? '#EB6263' : '#D64545')}
    </HStack>
  ) : null;

  // One line that shrinks before it wraps: next to the buttons a small widget is narrow (it broke as "14:0 / 4").
  const fit = [lineLimit(1), minimumScaleFactor(0.6), layoutPriority(1)];
  const clock = (size: number) => {
    if (!timer) return null;
    if (timer.running && timer.endsAt) {
      return <Text timerInterval={{ lower: new Date(Math.min(now, timer.endsAt)), upper: new Date(timer.endsAt) }} countsDown
        modifiers={[font({ size, weight: 'semibold', design: 'rounded' }), monospacedDigit(), ...fit]} />;
    }
    if (timer.running) {
      return <Text timerInterval={{ lower: new Date(timer.effectiveStart), upper: far(timer.effectiveStart) }} countsDown={false}
        modifiers={[font({ size, weight: 'semibold', design: 'rounded' }), monospacedDigit(), ...fit]} />;
    }
    return <Text modifiers={[font({ size, weight: 'semibold', design: 'rounded' }), monospacedDigit(), foregroundStyle(secondary), ...fit]}>{timer.staticLabel}</Text>;
  };

  const timerBlock = (titleSize: number, clockSize: number) => timer ? (
    <HStack spacing={8}>
      <Image systemName={timer.running ? (timer.kind === 'pomodoro' ? 'brain.head.profile' : 'timer') : 'pause.circle.fill'} color={pick(timer.color)} size={titleSize + 4} />
      <VStack alignment="leading" spacing={1}>
        <Text modifiers={[font({ size: titleSize, weight: 'semibold' }), lineLimit(1)]}>{timer.title}</Text>
        <Text modifiers={[font({ size: titleSize - 2 }), foregroundStyle(secondary), lineLimit(1)]}>{timer.running ? timer.detail : `${timer.detail} · ${props.labels.paused}`}</Text>
      </VStack>
      <Spacer />
      {clock(clockSize)}
      {controls(clockSize + 4)}
    </HStack>
  ) : null;

  const row = (item: (typeof items)[number], size: number) => {
    const live = item.start <= now && item.end > now && !item.done;
    return (
      <Link key={item.id} destination={`lifetracker://planner/edit?id=${encodeURIComponent(item.id)}`}>
        <HStack spacing={8} modifiers={[opacity(item.done || item.end <= now ? 0.5 : 1)]}>
          <Image systemName={item.done ? 'checkmark.circle.fill' : live ? 'circle.inset.filled' : 'circle.fill'} color={pick(item.color)} size={item.done || live ? size : size - 5} />
          <Text modifiers={[font({ size: size - 1, weight: 'medium' }), monospacedDigit(), foregroundStyle(secondary), frame({ width: size * 3.3, alignment: 'leading' })]}>{item.time}</Text>
          <Text modifiers={[font({ size, weight: live ? 'semibold' : 'regular' }), lineLimit(1)]}>{item.title}</Text>
          <Spacer />
        </HStack>
      </Link>
    );
  };

  const empty = (size: number) => (
    <Text modifiers={[font({ size }), foregroundStyle(secondary), lineLimit(2)]}>{items.length ? props.labels.allDone : props.labels.nothingPlanned}</Text>
  );

  const header = (
    <HStack spacing={5}>
      <Image systemName="clock.fill" color={accent} size={12} />
      <Text modifiers={[font({ size: 12, weight: 'semibold' }), foregroundStyle(secondary), lineLimit(1)]}>{family === 'systemSmall' ? props.labels.today : props.dayLabel}</Text>
      <Spacer />
    </HStack>
  );

  const nextLine = (size: number) => {
    const target = current ?? upcoming[0] ?? null;
    if (!target) return empty(size - 1);
    return (
      <VStack alignment="leading" spacing={1}>
        <Text modifiers={[font({ size: size - 2, weight: 'medium' }), foregroundStyle(current ? pick(target.color) : secondary)]}>
          {`${current ? props.labels.now : props.labels.next} · ${target.time}`}
        </Text>
        <Text modifiers={[font({ size, weight: 'semibold' }), lineLimit(2)]}>{target.title}</Text>
      </VStack>
    );
  };

  // The running timer's project / category with its color, and its state below (small and medium widgets).
  const timerTitle = (size: number) => timer ? (
    <VStack alignment="leading" spacing={1}>
      <HStack spacing={5}>
        <Image systemName="circle.fill" color={pick(timer.color)} size={size - 4} />
        <Text modifiers={[font({ size, weight: 'semibold' }), lineLimit(1)]}>{timer.title}</Text>
      </HStack>
      <Text modifiers={[font({ size: size - 1 }), foregroundStyle(secondary), lineLimit(1)]}>{timer.running ? timer.detail : `${timer.detail} · ${props.labels.paused}`}</Text>
    </VStack>
  ) : null;

  // Fill the whole widget, content anchored top-left (stacks otherwise shrink to their content and center).
  const fill = frame({ maxWidth: 10_000, maxHeight: 10_000, alignment: 'topLeading' });
  const openUrl = timer ? (timer.kind === 'pomodoro' ? 'lifetracker://focus' : 'lifetracker://timer') : 'lifetracker://planner?view=day';

  if (family === 'systemSmall') {
    return (
      // While a timer runs it takes the whole widget: one clock, not the timer and today's total side by side.
      timer ? (
        <VStack alignment="leading" spacing={4} modifiers={[fill, widgetURL(openUrl)]}>
          {timerTitle(13)}
          <Spacer />
          {clock(28)}
          <HStack spacing={8}>
            {controls(28)}
            <Spacer />
          </HStack>
        </VStack>
      ) : (
        <VStack alignment="leading" spacing={4} modifiers={[fill, widgetURL(openUrl)]}>
          {header}
          {total(26)}
          <Spacer />
          {nextLine(14)}
        </VStack>
      )
    );
  }

  if (family === 'systemMedium') {
    return (
      <HStack spacing={14} alignment="top" modifiers={[fill]}>
        <VStack alignment="leading" spacing={4} modifiers={[frame({ width: 132, alignment: 'topLeading' }), widgetURL(openUrl)]}>
          {header}
          {timer ? (
            <VStack alignment="leading" spacing={4}>
              {timerTitle(12)}
              <Spacer />
              {clock(24)}
              {controls(24)}
            </VStack>
          ) : total(26)}
          {timer ? null : <Text modifiers={[font({ size: 11 }), foregroundStyle(secondary)]}>{`${props.labels.planned} ${props.plannedLabel}`}</Text>}
          <Spacer />
          {timer ? null : (
            <Link destination="lifetracker://timer/start">
              <HStack spacing={4}>
                <Image systemName="play.circle.fill" color={accent} size={16} />
                <Text modifiers={[font({ size: 12, weight: 'semibold' }), foregroundStyle(accent), lineLimit(1)]}>{props.labels.startTimer}</Text>
              </HStack>
            </Link>
          )}
        </VStack>
        <VStack alignment="leading" spacing={7} modifiers={[fill]}>
          <Text modifiers={[font({ size: 12, weight: 'semibold' }), foregroundStyle(secondary)]}>{props.labels.next}</Text>
          {[...(current ? [current] : []), ...upcoming].slice(0, 3).map(item => row(item, 13))}
          {current || upcoming.length ? null : empty(13)}
          <Spacer />
        </VStack>
      </HStack>
    );
  }

  // Large: day overview, timer, today's blocks and the week.
  const visible = items.filter(item => item.end > now || item.done).slice(0, 6);
  return (
    <VStack alignment="leading" spacing={10} modifiers={[fill, padding({ vertical: 2 }), widgetURL(openUrl)]}>
      <HStack spacing={6}>
        <VStack alignment="leading" spacing={0}>
          <Text modifiers={[font({ size: 12, weight: 'semibold' }), foregroundStyle(secondary)]}>{props.dayLabel}</Text>
          {total(28)}
        </VStack>
        <Spacer />
        <VStack alignment="trailing" spacing={0}>
          <Text modifiers={[font({ size: 11 }), foregroundStyle(secondary)]}>{props.labels.planned}</Text>
          <Text modifiers={[font({ size: 17, weight: 'semibold', design: 'rounded' }), monospacedDigit()]}>{props.plannedLabel}</Text>
        </VStack>
      </HStack>
      {timer ? timerBlock(14, 22) : (
        <Link destination="lifetracker://timer/start">
          <HStack spacing={6}>
            <Image systemName="play.circle.fill" color={accent} size={18} />
            <Text modifiers={[font({ size: 14, weight: 'semibold' }), foregroundStyle(accent)]}>{props.labels.startTimer}</Text>
            <Spacer />
          </HStack>
        </Link>
      )}
      <Divider />
      <VStack alignment="leading" spacing={8}>
        {visible.length ? visible.map(item => row(item, 14)) : empty(14)}
      </VStack>
      <Spacer />
      <Divider />
      <VStack alignment="leading" spacing={5}>
        <HStack>
          <Text modifiers={[font({ size: 12, weight: 'semibold' }), foregroundStyle(secondary)]}>{props.labels.week}</Text>
          <Spacer />
          <Text modifiers={[font({ size: 12, weight: 'semibold' }), monospacedDigit()]}>{props.weekLabel}</Text>
        </HStack>
        {(props.top ?? []).map(project => (
          <HStack key={project.name} spacing={8}>
            <Text modifiers={[font({ size: 11 }), lineLimit(1), frame({ width: 90, alignment: 'leading' })]}>{project.name}</Text>
            <ProgressView value={Math.max(0.02, Math.min(1, project.fraction))} modifiers={[tint(pick(project.color))]} />
            <Text modifiers={[font({ size: 11 }), monospacedDigit(), foregroundStyle(secondary), lineLimit(1), frame({ width: 70, alignment: 'trailing' })]}>{project.label}</Text>
          </HStack>
        ))}
      </VStack>
    </VStack>
  );
};

export default createWidget('TodayWidget', TodayWidget);
