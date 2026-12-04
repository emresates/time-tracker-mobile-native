// Home screen widget "Today" in three sizes (small, medium, large).
// Runs inside the widget extension's JS runtime ('widget' directive): no hooks, no module-scope values, only
// @expo/ui/swift-ui components. Everything arrives as props from the app (see features/widgets/snapshot.ts);
// "now" is the timeline entry's date, so current/next blocks move on without the app running, and running clocks
// are native SwiftUI timers.
//
// Look: a calm card while idle; while a timer runs it becomes the brand gradient (blue → violet) with one big clock,
// so the state reads at a glance. Plan rows carry their color as a bar, like the planner. A clock is never shown
// twice: today's total only appears next to a timer when it differs from the timer's own time.
import { Button, Capsule, Circle, HStack, Image, Link, ProgressView, Spacer, Text, VStack, ZStack } from '@expo/ui/swift-ui';
import {
  accessibilityLabel, background, buttonStyle, containerBackground, font, foregroundStyle, frame, kerning, layoutPriority, lineLimit,
  minimumScaleFactor, monospacedDigit, opacity, padding, shapes, textCase, tint, widgetURL,
} from '@expo/ui/swift-ui/modifiers';
import { createWidget, type WidgetEnvironment } from 'expo-widgets';
import type { TodayWidgetProps } from '@/features/widgets/snapshot';

const TodayWidget = (props: TodayWidgetProps, environment: WidgetEnvironment) => {
  'widget';
  const dark = environment.colorScheme === 'dark';
  // Tinted / clear home screens drop backgrounds and recolor everything: keep the layout, skip the gradients.
  const vivid = !environment.widgetRenderingMode || environment.widgetRenderingMode === 'fullColor';
  const pick = (color: [string, string]) => (dark ? color[1] : color[0]);
  const ink = dark ? '#F4F6FF' : '#0E1330';
  const secondary = dark ? '#A3AACB' : '#6B7385';
  const surface = dark ? '#1C2350' : '#EEF1FF';
  const accent = dark ? '#8FA2FF' : '#3F5BD9';
  const danger = dark ? '#FF7A7A' : '#E5484D';
  // Running timer: the app icon's night navy in both modes; the controls carry the brand blue.
  const brandButton = '#4F6EFF';
  const idleBackground = { type: 'linearGradient' as const, colors: dark ? ['#151B40', '#0B1030'] : ['#FFFFFF', '#F2F4FF'], startPoint: { x: 0, y: 0 }, endPoint: { x: 1, y: 1 } };
  const brandBackground = { type: 'linearGradient' as const, colors: ['#151B40', '#0B1030'], startPoint: { x: 0, y: 0 }, endPoint: { x: 1, y: 1 } };
  const onBrand = '#FFFFFF';
  const onBrandSecondary = '#A9B3DC';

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
  const branded = !!timer && vivid;
  // Today's total equals the timer when the timer is today's only time: then it is not shown a second time.
  const totalDiffers = !timer || timer.kind !== 'timer' || (todayStart !== null ? Math.abs(todayStart - timer.effectiveStart) > 60_000
    : frozenTotal !== null && Math.abs(frozenTotal - frozenElapsed) > 60);

  // One line that shrinks before it wraps (a narrow widget broke a clock into "14:0 / 4").
  const fit = [lineLimit(1), minimumScaleFactor(0.55), layoutPriority(1)];
  const number = (size: number, color: string) => [font({ size, weight: 'bold', design: 'rounded' }), monospacedDigit(), foregroundStyle(color), ...fit];

  const total = (size: number, color = ink) => todayStart
    ? <Text timerInterval={{ lower: new Date(todayStart), upper: far(todayStart) }} countsDown={false} modifiers={number(size, color)} />
    : <Text modifiers={number(size, color)}>{frozenTotal !== null ? clockText(frozenTotal) : props.trackedLabel}</Text>;

  const clock = (size: number, color: string) => {
    if (!timer) return null;
    if (timer.running && timer.endsAt) {
      return <Text timerInterval={{ lower: new Date(Math.min(now, timer.endsAt)), upper: new Date(timer.endsAt) }} countsDown modifiers={number(size, color)} />;
    }
    if (timer.running) {
      return <Text timerInterval={{ lower: new Date(timer.effectiveStart), upper: far(timer.effectiveStart) }} countsDown={false} modifiers={number(size, color)} />;
    }
    return <Text modifiers={[...number(size, color), opacity(0.75)]}>{timer.staticLabel}</Text>;
  };

  const label = (text: string, color = secondary) => (
    <Text modifiers={[font({ size: 11, weight: 'semibold' }), kerning(0.6), textCase('uppercase'), foregroundStyle(color), lineLimit(1)]}>{text}</Text>
  );

  // Interactive controls (iOS 17+): run in the widget without opening the app.
  const press = (action: 'pause' | 'resume' | 'stop' | 'skip') => () => (timer
    ? { commands: [...commands, { action, at: Date.now(), target: timer.id }] }
    : {});
  const round = (target: string, action: 'pause' | 'resume' | 'stop' | 'skip', symbol: string, text: string, size: number, fill: string, glyph: string) => (
    <Button key={target} target={target} onPress={press(action)} modifiers={[buttonStyle('plain')]}>
      <ZStack modifiers={[frame({ width: size, height: size }), accessibilityLabel(text)]}>
        <Circle modifiers={[foregroundStyle(fill)]} />
        <Image systemName={symbol as 'pause.fill'} color={glyph} size={size * 0.38} />
      </ZStack>
    </Button>
  );
  // On the gradient: a white play/pause and a red stop; on a plain card: accent and red.
  const controls = (size: number, onGradient: boolean) => timer ? (
    <HStack spacing={size * 0.35}>
      {timer.running
        ? round('toggle', 'pause', 'pause.fill', props.labels.pause, size, onGradient ? brandButton : accent, onBrand)
        : round('toggle', 'resume', 'play.fill', props.labels.resume, size, onGradient ? brandButton : accent, onBrand)}
      {timer.kind === 'pomodoro' && timer.next
        ? round('skip', 'skip', 'forward.end.fill', props.labels.skip, size, onGradient ? '#FFFFFF26' : surface, onGradient ? onBrand : ink)
        : null}
      {round('stop', 'stop', 'stop.fill', props.labels.stop, size, danger, onBrand)}
    </HStack>
  ) : null;

  // What the timer tracks (project / category, with its color) and its state.
  const timerHeading = (size: number, onGradient: boolean) => timer ? (
    <VStack alignment="leading" spacing={2}>
      <HStack spacing={6}>
        <Circle modifiers={[foregroundStyle(pick(timer.color)), frame({ width: size - 4, height: size - 4 })]} />
        <Text modifiers={[font({ size, weight: 'semibold' }), foregroundStyle(onGradient ? onBrand : ink), lineLimit(1)]}>{timer.title}</Text>
      </HStack>
      <Text modifiers={[font({ size: size - 2, weight: 'medium' }), foregroundStyle(onGradient ? onBrandSecondary : secondary), lineLimit(1)]}>
        {timer.running ? (timer.detail || props.labels.running) : (timer.detail ? `${timer.detail} · ${props.labels.paused}` : props.labels.paused)}
      </Text>
    </VStack>
  ) : null;

  // A planned block: color bar, title, time; the current one is bold, past and done ones fade.
  const planRow = (item: (typeof items)[number], size: number) => {
    const live = item.start <= now && item.end > now && !item.done;
    return (
      <Link key={item.id} destination={`lifetracker://planner/edit?id=${encodeURIComponent(item.id)}`}>
        <HStack spacing={8} modifiers={[opacity(item.done || item.end <= now ? 0.45 : 1)]}>
          <Capsule modifiers={[foregroundStyle(pick(item.color)), frame({ width: 4, height: size * 2.3 })]} />
          <VStack alignment="leading" spacing={1}>
            <Text modifiers={[font({ size, weight: live ? 'bold' : 'semibold' }), foregroundStyle(ink), lineLimit(1)]}>{item.title}</Text>
            <Text modifiers={[font({ size: size - 2, weight: 'medium' }), monospacedDigit(), foregroundStyle(live ? pick(item.color) : secondary), lineLimit(1)]}>
              {live ? `${props.labels.now} · ${item.time}` : item.time}
            </Text>
          </VStack>
          <Spacer />
          {item.done ? <Image systemName="checkmark.circle.fill" color={pick(item.color)} size={size + 1} /> : null}
        </HStack>
      </Link>
    );
  };

  const empty = (size: number) => (
    <Text modifiers={[font({ size, weight: 'medium' }), foregroundStyle(secondary), lineLimit(2)]}>{items.length ? props.labels.allDone : props.labels.nothingPlanned}</Text>
  );

  // Small widget's "next" card: what is on now, or the next block.
  const nextCard = () => {
    const target = current ?? upcoming[0] ?? null;
    if (!target) return empty(13);
    return (
      <HStack spacing={7} modifiers={[padding({ horizontal: 8, vertical: 7 }), frame({ maxWidth: 10_000, alignment: 'leading' }), background(surface, shapes.roundedRectangle({ cornerRadius: 12 }))]}>
        <Capsule modifiers={[foregroundStyle(pick(target.color)), frame({ width: 3, height: 26 })]} />
        <VStack alignment="leading" spacing={1}>
          <Text modifiers={[font({ size: 10, weight: 'semibold' }), foregroundStyle(current ? pick(target.color) : secondary), lineLimit(1)]}>
            {`${current ? props.labels.now : props.labels.next} · ${target.time}`}
          </Text>
          <Text modifiers={[font({ size: 13, weight: 'semibold' }), foregroundStyle(ink), lineLimit(1)]}>{target.title}</Text>
        </VStack>
      </HStack>
    );
  };

  const startButton = (size: number) => (
    <Link destination="lifetracker://timer/start">
      <HStack spacing={5} modifiers={[padding({ horizontal: size * 0.85, vertical: size * 0.5 }), background(accent, shapes.capsule())]}>
        <Image systemName="play.fill" color={onBrand} size={size - 2} />
        <Text modifiers={[font({ size, weight: 'semibold' }), foregroundStyle(onBrand), lineLimit(1)]}>{props.labels.startTimer}</Text>
      </HStack>
    </Link>
  );

  // Fill the whole widget, content anchored top-left (stacks otherwise shrink to their content and center).
  const fill = frame({ maxWidth: 10_000, maxHeight: 10_000, alignment: 'topLeading' });
  const openUrl = timer ? (timer.kind === 'pomodoro' ? 'lifetracker://focus' : 'lifetracker://timer') : 'lifetracker://planner?view=day';
  const root = (onGradient: boolean) => [fill, widgetURL(openUrl), containerBackground(onGradient ? brandBackground : idleBackground, 'widget')];

  if (family === 'systemSmall') {
    if (timer) {
      return (
        <VStack alignment="leading" spacing={0} modifiers={root(branded)}>
          {timerHeading(13, branded)}
          <Spacer />
          {clock(34, branded ? onBrand : ink)}
          <HStack spacing={0} modifiers={[padding({ top: 6 })]}>
            {controls(34, branded)}
            <Spacer />
          </HStack>
        </VStack>
      );
    }
    return (
      <VStack alignment="leading" spacing={0} modifiers={root(false)}>
        <HStack spacing={0}>
          {label(props.labels.today)}
          <Spacer />
          <Link destination="lifetracker://timer/start">
            <ZStack modifiers={[frame({ width: 26, height: 26 }), accessibilityLabel(props.labels.startTimer)]}>
              <Circle modifiers={[foregroundStyle(accent)]} />
              <Image systemName="play.fill" color={onBrand} size={10} />
            </ZStack>
          </Link>
        </HStack>
        {total(32)}
        <Spacer />
        {nextCard()}
      </VStack>
    );
  }

  const list = (count: number, size: number) => {
    const rows = [...(current ? [current] : []), ...upcoming].slice(0, count);
    return rows.length ? rows.map(item => planRow(item, size)) : [empty(size)];
  };

  if (family === 'systemMedium') {
    const left = timer ? (
      <VStack alignment="leading" spacing={0} modifiers={[
        padding({ all: 12 }), frame({ minWidth: 148, maxWidth: 148, maxHeight: 10_000, alignment: 'topLeading' }),
        ...(vivid ? [background(brandBackground, shapes.roundedRectangle({ cornerRadius: 18 }))] : []),
      ]}>
        {timerHeading(12, vivid)}
        <Spacer />
        {clock(28, vivid ? onBrand : ink)}
        <HStack spacing={0} modifiers={[padding({ top: 6 })]}>
          {controls(28, vivid)}
          <Spacer />
        </HStack>
      </VStack>
    ) : (
      <VStack alignment="leading" spacing={2} modifiers={[frame({ minWidth: 132, maxWidth: 132, maxHeight: 10_000, alignment: 'topLeading' })]}>
        {label(props.dayLabel)}
        {total(32)}
        <Text modifiers={[font({ size: 12, weight: 'medium' }), foregroundStyle(secondary), lineLimit(1)]}>{`${props.labels.planned} ${props.plannedLabel}`}</Text>
        <Spacer />
        {startButton(12)}
      </VStack>
    );
    return (
      <HStack spacing={14} alignment="top" modifiers={root(false)}>
        {left}
        <VStack alignment="leading" spacing={9} modifiers={[fill, padding({ vertical: timer && vivid ? 4 : 0 })]}>
          {label(timer ? props.dayLabel : props.labels.next)}
          {list(3, 13)}
          <Spacer />
        </VStack>
      </HStack>
    );
  }

  // Large: the day, the timer (or a start button), today's blocks and the week.
  const visible = items.filter(item => item.end > now || item.done).slice(0, 5);
  return (
    <VStack alignment="leading" spacing={12} modifiers={root(false)}>
      <HStack alignment="bottom" spacing={8}>
        <VStack alignment="leading" spacing={2}>
          {label(props.dayLabel)}
          {totalDiffers ? total(32) : <Text modifiers={number(32, ink)}>{props.plannedLabel}</Text>}
          {totalDiffers ? null : <Text modifiers={[font({ size: 12, weight: 'medium' }), foregroundStyle(secondary)]}>{props.labels.planned}</Text>}
        </VStack>
        <Spacer />
        {totalDiffers ? (
          <VStack alignment="trailing" spacing={2}>
            {label(props.labels.planned)}
            <Text modifiers={[font({ size: 17, weight: 'semibold', design: 'rounded' }), monospacedDigit(), foregroundStyle(ink)]}>{props.plannedLabel}</Text>
          </VStack>
        ) : null}
      </HStack>
      {timer ? (
        <HStack spacing={10} modifiers={[
          padding({ all: 14 }), frame({ maxWidth: 10_000 }),
          background(vivid ? brandBackground : surface, shapes.roundedRectangle({ cornerRadius: 20 })),
        ]}>
          <VStack alignment="leading" spacing={6}>
            {timerHeading(14, vivid)}
            {clock(30, vivid ? onBrand : ink)}
          </VStack>
          <Spacer />
          {controls(38, vivid)}
        </HStack>
      ) : startButton(14)}
      <VStack alignment="leading" spacing={9}>
        {label(props.labels.today)}
        {visible.length ? visible.map(item => planRow(item, 14)) : empty(14)}
      </VStack>
      <Spacer />
      <VStack alignment="leading" spacing={7}>
        <HStack>
          {label(props.labels.week)}
          <Spacer />
          <Text modifiers={[font({ size: 13, weight: 'bold', design: 'rounded' }), monospacedDigit(), foregroundStyle(ink)]}>{props.weekLabel}</Text>
        </HStack>
        {(props.top ?? []).map(project => (
          <VStack key={project.name} alignment="leading" spacing={3}>
            <HStack spacing={6}>
              <Circle modifiers={[foregroundStyle(pick(project.color)), frame({ width: 7, height: 7 })]} />
              <Text modifiers={[font({ size: 12, weight: 'medium' }), foregroundStyle(ink), lineLimit(1)]}>{project.name}</Text>
              <Spacer />
              <Text modifiers={[font({ size: 12, weight: 'medium' }), monospacedDigit(), foregroundStyle(secondary), lineLimit(1)]}>{project.label}</Text>
            </HStack>
            <ProgressView value={Math.max(0.02, Math.min(1, project.fraction))} modifiers={[tint(pick(project.color))]} />
          </VStack>
        ))}
      </VStack>
    </VStack>
  );
};

export default createWidget('TodayWidget', TodayWidget);
