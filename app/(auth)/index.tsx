import { StatusBar } from 'expo-status-bar';
import { Stack, useRouter } from 'expo-router';
import { CalendarDays, Clock, Pause, TrendingUp } from 'lucide-react-native';
import { useId, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, ScrollView, View, type NativeScrollEvent, type NativeSyntheticEvent, type ScrollViewInstance } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Defs, LinearGradient, RadialGradient, Rect, Stop } from 'react-native-svg';
import { BrandButton } from '@/components/brand/BrandButton';
import { brand, Logo } from '@/components/brand/Logo';
import { AppBanner, AppText } from '@/components/ui';
import { useSession } from '@/services/api/session';
import { useNetwork } from '@/services/network';
import { formatDuration } from '@/utils/format';
import { haptics } from '@/utils/haptics';

/**
 * First screen for signed-out users. It continues the splash (same night background and mark), then shows what the
 * app does in three swipeable slides, each with a small live-looking illustration, above the sign-up and sign-in buttons.
 */
export default function Welcome() {
  const router = useRouter();
  const { t } = useTranslation();
  const online = useNetwork(state => state.online);
  const expired = useSession(state => state.expired);
  const [width, setWidth] = useState(0);
  const [page, setPage] = useState(0);
  const pager = useRef<ScrollViewInstance>(null);
  const slides = [
    { key: 'track', title: t('welcome.slides.track.title'), body: t('welcome.slides.track.body'), art: <TrackArt /> },
    { key: 'plan', title: t('welcome.slides.plan.title'), body: t('welcome.slides.plan.body'), art: <PlanArt /> },
    { key: 'understand', title: t('welcome.slides.understand.title'), body: t('welcome.slides.understand.body'), art: <UnderstandArt /> },
  ];
  const onScroll = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    if (!width) return;
    const next = Math.round(event.nativeEvent.contentOffset.x / width);
    if (next !== page) { setPage(next); haptics.selection(); }
  };
  const goTo = (index: number) => { pager.current?.scrollTo({ x: index * width, animated: true }); setPage(index); };

  return (
    <View style={{ flex: 1, backgroundColor: brand.night }}>
      {/* Status bar appearance is per screen on iOS (native stack); expo-status-bar covers Android. */}
      <Stack.Screen options={{ statusBarStyle: 'light' }} />
      <StatusBar style="light" />
      <Glow />
      <SafeAreaView style={{ flex: 1 }}>
        <View style={{ alignItems: 'center', gap: 10, paddingTop: 20, paddingHorizontal: 24 }}>
          <Logo size={72} />
          <AppText variant="largeTitle" weight="bold" color={brand.text} accessibilityRole="header">Timelance</AppText>
          <AppText variant="subhead" color={brand.textSecondary} align="center">{t('welcome.slogan')}</AppText>
        </View>

        <View style={{ flex: 1, justifyContent: 'center' }} onLayout={event => setWidth(event.nativeEvent.layout.width)}>
          {width ? (
            <ScrollView ref={pager} horizontal pagingEnabled showsHorizontalScrollIndicator={false} onScroll={onScroll} scrollEventThrottle={32}
              accessibilityRole="adjustable" accessibilityLabel={t('welcome.slidesA11y', { current: page + 1, total: slides.length })}
              accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
              onAccessibilityAction={event => goTo(Math.max(0, Math.min(slides.length - 1, page + (event.nativeEvent.actionName === 'increment' ? 1 : -1))))}>
              {slides.map(slide => (
                <View key={slide.key} style={{ width, paddingHorizontal: 28, gap: 22, justifyContent: 'center' }}>
                  <View importantForAccessibility="no-hide-descendants" accessibilityElementsHidden style={{ height: 290, justifyContent: 'center' }}>{slide.art}</View>
                  <View style={{ gap: 8 }}>
                    <AppText variant="title" weight="bold" color={brand.text} align="center">{slide.title}</AppText>
                    <AppText variant="body" color={brand.textSecondary} align="center">{slide.body}</AppText>
                  </View>
                </View>
              ))}
            </ScrollView>
          ) : null}
        </View>

        <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 8, paddingVertical: 14 }} importantForAccessibility="no-hide-descendants">
          {slides.map((slide, index) => (
            <Pressable key={slide.key} hitSlop={8} onPress={() => goTo(index)}
              style={{ width: index === page ? 22 : 7, height: 7, borderRadius: 4, backgroundColor: index === page ? brand.cyan : 'rgba(255,255,255,0.25)' }} />
          ))}
        </View>

        <View style={{ paddingHorizontal: 24, paddingBottom: 12, gap: 12 }}>
          {expired ? <AppBanner tone="warning" message={t('auth.sessionExpired')} /> : null}
          {online === false ? <AppBanner message={t('auth.firstSignInNeedsInternet')} /> : null}
          <BrandButton label={t('auth.createAccount')} onPress={() => router.push('/sign-up')} />
          <Pressable accessibilityRole="button" onPress={() => router.push('/sign-in')}
            style={({ pressed }) => ({ height: 52, borderRadius: 16, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: brand.border, backgroundColor: pressed ? brand.nightRaised : 'transparent' })}>
            <AppText variant="headline" color={brand.text}>{t('auth.signIn')}</AppText>
          </Pressable>
        </View>
      </SafeAreaView>
    </View>
  );
}

/** The brand's blue-violet light behind the mark, as on the splash. */
function Glow() {
  const id = `glow-${useId().replace(/:/g, '')}`;
  return (
    <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 520 }}>
      <Svg width="100%" height="100%">
        <Defs>
          <RadialGradient id={id} cx="50%" cy="18%" rx="70%" ry="45%">
            <Stop offset="0" stopColor={brand.blue} stopOpacity={0.38} />
            <Stop offset="1" stopColor={brand.night} stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Rect x="0" y="0" width="100%" height="100%" fill={`url(#${id})`} />
      </Svg>
    </View>
  );
}

/** A dark glassy card the illustrations sit on. */
function Card({ children, style }: { children: ReactNode; style?: object }) {
  return (
    <View style={[{ borderRadius: 20, borderWidth: 1, borderColor: brand.border, backgroundColor: brand.nightRaised, padding: 16 }, style]}>{children}</View>
  );
}

/** Slide 1: a running timer with the activity and today's total. */
function TrackArt() {
  const { t } = useTranslation();
  return (
    <View style={{ gap: 10 }}>
      <Card style={{ gap: 14 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: brand.cyan }} />
          <AppText variant="footnote" weight="semibold" color={brand.textSecondary}>{t('welcome.art.project')}</AppText>
          <View style={{ flex: 1 }} />
          <AppText variant="caption" color={brand.cyan} weight="bold">{t('welcome.art.running')}</AppText>
        </View>
        <AppText style={{ fontSize: 44, lineHeight: 50 }} weight="bold" color={brand.text} tabular>01:24:36</AppText>
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <View style={{ flex: 1, height: 40, borderRadius: 12, backgroundColor: 'rgba(255,255,255,0.08)', alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 6 }}>
            <Pause size={15} color={brand.text} />
            <AppText variant="footnote" weight="semibold" color={brand.text}>{t('welcome.art.pause')}</AppText>
          </View>
          <View style={{ flex: 1, height: 40, borderRadius: 12, backgroundColor: brand.blue, alignItems: 'center', justifyContent: 'center' }}>
            <AppText variant="footnote" weight="semibold" color="#FFFFFF">{t('welcome.art.stop')}</AppText>
          </View>
        </View>
      </Card>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <MiniStat label={t('welcome.art.today')} value={formatDuration(6 * 3600 + 12 * 60, { compact: true })} />
        <MiniStat label={t('welcome.art.week')} value={formatDuration(31 * 3600, { compact: true })} />
      </View>
    </View>
  );
}

function MiniStat({ label, value }: { label: string; value: string }) {
  return (
    <Card style={{ flex: 1, paddingVertical: 12, gap: 2 }}>
      <AppText variant="caption" color={brand.textTertiary}>{label}</AppText>
      <AppText variant="headline" color={brand.text} tabular>{value}</AppText>
    </Card>
  );
}

/** Slide 2: a slice of the day timeline with a plan, a calendar event and tracked time. */
function PlanArt() {
  const { t } = useTranslation();
  const hour = 46;
  const rows = ['09:00', '10:00', '11:00', '12:00'];
  return (
    <Card style={{ height: hour * 4 + 24, paddingVertical: 12 }}>
      {rows.map((label, index) => (
        <View key={label} style={{ position: 'absolute', top: 12 + index * hour, left: 12, right: 12, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <AppText variant="caption" color={brand.textTertiary} style={{ width: 38 }} tabular>{label}</AppText>
          <View style={{ flex: 1, height: 1, backgroundColor: 'rgba(255,255,255,0.08)' }} />
        </View>
      ))}
      {/* Tracked time: a full-width band. */}
      <View style={{ position: 'absolute', top: 12 + hour * 0.5, height: hour * 1.4, left: 58, right: 12, borderRadius: 8, backgroundColor: 'rgba(56,199,245,0.22)', borderLeftWidth: 4, borderLeftColor: brand.cyan, padding: 8, flexDirection: 'row', gap: 6 }}>
        <Clock size={12} color={brand.text} />
        <AppText variant="caption" weight="semibold" color={brand.text}>{t('welcome.art.tracked')}</AppText>
      </View>
      {/* A planned block and a calendar event side by side. */}
      <View style={{ position: 'absolute', top: 12 + hour * 2.1, height: hour * 1.2, left: 58, width: '40%', borderRadius: 8, backgroundColor: 'rgba(139,92,246,0.28)', borderLeftWidth: 3, borderLeftColor: brand.violet, padding: 8 }}>
        <AppText variant="caption" weight="semibold" color={brand.text} numberOfLines={1}>{t('welcome.art.planned')}</AppText>
        <AppText variant="caption" color={brand.textSecondary} tabular>11:05 – 12:15</AppText>
      </View>
      <View style={{ position: 'absolute', top: 12 + hour * 2.5, height: hour * 1, right: 12, width: '36%', borderRadius: 8, borderWidth: 1.5, borderStyle: 'dashed', borderColor: '#F5A524', padding: 8 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
          <CalendarDays size={11} color="#F5A524" />
          <AppText variant="caption" weight="semibold" color={brand.text} numberOfLines={1}>{t('welcome.art.meeting')}</AppText>
        </View>
      </View>
    </Card>
  );
}

/** Slide 3: the week's bars and the headline of the weekly recap. */
function UnderstandArt() {
  const { t } = useTranslation();
  const bars = [0.45, 0.7, 0.55, 0.9, 0.65, 0.3, 0.2];
  const days = t('welcome.art.days').split(',');
  return (
    <Card style={{ gap: 16 }}>
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between' }}>
        <View style={{ gap: 2 }}>
          <AppText variant="caption" color={brand.textTertiary}>{t('welcome.art.thisWeek')}</AppText>
          <AppText style={{ fontSize: 32, lineHeight: 38 }} weight="bold" color={brand.text} tabular>{formatDuration(32 * 3600, { compact: true })}</AppText>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999, backgroundColor: 'rgba(56,199,245,0.16)' }}>
          <TrendingUp size={14} color={brand.cyan} />
          <AppText variant="footnote" weight="bold" color={brand.cyan}>%12</AppText>
        </View>
      </View>
      <View style={{ height: 110, flexDirection: 'row', alignItems: 'flex-end', gap: 10 }}>
        {bars.map((value, index) => (
          <View key={index} style={{ flex: 1, alignItems: 'center', gap: 6 }}>
            <View style={{ width: '100%', height: 88 * value, borderTopLeftRadius: 4, borderTopRightRadius: 4, overflow: 'hidden' }}>
              <BarFill highlight={index === 3} />
            </View>
            <AppText variant="caption" color={brand.textTertiary}>{days[index] ?? ''}</AppText>
          </View>
        ))}
      </View>
    </Card>
  );
}

function BarFill({ highlight }: { highlight: boolean }) {
  const id = `bar-${useId().replace(/:/g, '')}`;
  return (
    <Svg width="100%" height="100%">
      <Defs>
        <LinearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor={highlight ? brand.cyan : brand.blue} />
          <Stop offset="1" stopColor={highlight ? brand.blue : brand.violet} stopOpacity={highlight ? 1 : 0.55} />
        </LinearGradient>
      </Defs>
      <Rect x="0" y="0" width="100%" height="100%" fill={`url(#${id})`} />
    </Svg>
  );
}
