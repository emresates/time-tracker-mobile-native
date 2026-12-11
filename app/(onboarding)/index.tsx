import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Circle, Line, Path, Rect } from 'react-native-svg';
import { AppButton, AppCheckbox, AppChip, AppLink, AppText, EntityIcon, showToast } from '@/components/ui';
import { listEntities } from '@/services/database/entities';
import { saveCategory } from '@/features/data/service';
import { completeOnboarding } from '@/features/onboarding/state';
import { purposes, suggestCategories, type Purpose } from '@/features/onboarding/personalization';
import { useSession } from '@/services/api/session';
import { useTheme } from '@/theme/ThemeProvider';
import { errorMessage } from '@/utils/errors';
import { haptics } from '@/utils/haptics';

function Illustration({ step }: { step: number }) {
  const { colors, chart } = useTheme();
  const w = 280;
  const h = 150;
  if (step === 0) {
    // Planned blocks on a day timeline.
    return (
      <Svg width={w} height={h}>
        {[0, 1, 2, 3].map(i => <Line key={i} x1={40} x2={w} y1={20 + i * 36} y2={20 + i * 36} stroke={colors.border} />)}
        <Rect x={52} y={24} width={150} height={28} rx={6} fill={chart[0]} />
        <Rect x={52} y={60} width={96} height={28} rx={6} fill={chart[2]} />
        <Rect x={156} y={60} width={108} height={52} rx={6} fill={chart[6]} />
        <Line x1={40} x2={w} y1={100} y2={100} stroke={colors.timelineNow} strokeWidth={2} />
        <Circle cx={40} cy={100} r={4} fill={colors.timelineNow} />
      </Svg>
    );
  }
  if (step === 1) {
    // Tracked sessions stacking up.
    return (
      <Svg width={w} height={h}>
        {[0.45, 0.7, 0.55, 0.9, 0.65, 0.8, 0.4].map((v, i) => (
          <Rect key={i} x={20 + i * 38} y={h - 10 - v * 120} width={26} height={v * 120} rx={4} fill={i === 3 ? chart[0] : colors.primarySoft} />
        ))}
      </Svg>
    );
  }
  return (
    <Svg width={w} height={h}>
      <Path d="M20 120 C 70 110, 90 60, 140 70 S 220 30, 260 24" stroke={chart[0]} strokeWidth={3} fill="none" strokeLinecap="round" />
      <Path d="M20 130 C 80 128, 120 100, 170 104 S 230 80, 260 76" stroke={chart[1]} strokeWidth={3} fill="none" strokeLinecap="round" />
      <Circle cx={140} cy={70} r={6} fill={chart[0]} stroke={colors.background} strokeWidth={2} />
    </Svg>
  );
}

export default function Onboarding() {
  const { t } = useTranslation();
  const { colors, spacing, radius, entityColor } = useTheme();
  const ownerId = useSession(state => state.ownerId);
  const [step, setStep] = useState(0);
  const [selected, setSelected] = useState<Purpose[]>([]);
  const [chosen, setChosen] = useState<Set<string> | null>(null);
  const [saving, setSaving] = useState(false);
  const suggestions = suggestCategories(selected);
  const picked = chosen ?? new Set(suggestions.map(item => item.key));
  const total = 5;

  const intro = [
    { title: t('onboarding.planTitle'), body: t('onboarding.planBody') },
    { title: t('onboarding.trackTitle'), body: t('onboarding.trackBody') },
    { title: t('onboarding.understandTitle'), body: t('onboarding.understandBody') },
  ];

  const togglePurpose = (purpose: Purpose) => {
    haptics.selection();
    setChosen(null);
    setSelected(current => current.includes(purpose) ? current.filter(item => item !== purpose) : [...current, purpose]);
  };

  const finish = async (createCategories: boolean) => {
    if (saving) return;
    if (!ownerId) { showToast(t('errors.unauthorized'), { tone: 'error' }); return; }
    setSaving(true);
    try {
      if (createCategories) {
        const existing = new Set((await listEntities(ownerId, 'Category')).map(item => item.data.name.toLocaleLowerCase()));
        let order = existing.size;
        for (const suggestion of suggestions) {
          const name = t(suggestion.labelKey);
          if (!picked.has(suggestion.key) || existing.has(name.toLocaleLowerCase())) continue;
          await saveCategory({ name, color: suggestion.color, icon: suggestion.icon, sortOrder: order++ });
        }
      }
      await completeOnboarding(ownerId, selected);
      haptics.success();
    } catch (error) {
      showToast(errorMessage(error, t), { tone: 'error' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.background }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: spacing.xxl, paddingTop: spacing.sm }}>
        <View style={{ flex: 1, flexDirection: 'row', gap: 6 }} accessible accessibilityLabel={t('onboarding.progress', { current: step + 1, total })}>
          {Array.from({ length: total }, (_, index) => (
            <View key={index} style={{ flex: 1, height: 4, borderRadius: 2, backgroundColor: index <= step ? colors.primary : colors.surfaceSecondary }} />
          ))}
        </View>
        {step < total - 1 ? <AppLink label={t('onboarding.skip')} tone="secondary" role="button" onPress={() => step < 3 ? setStep(3) : void finish(false)} /> : null}
      </View>
      <ScrollView contentContainerStyle={{ flexGrow: 1, padding: spacing.xxl, gap: spacing.xl }}>
        {step < 3 ? (
          <View style={{ flex: 1, justifyContent: 'center', gap: spacing.xxl }}>
            <View style={{ alignItems: 'center', paddingVertical: spacing.xl, borderRadius: radius.xl, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border }}>
              <Illustration step={step} />
            </View>
            <View style={{ gap: spacing.sm }}>
              <AppText variant="largeTitle" accessibilityRole="header">{intro[step].title}</AppText>
              <AppText variant="body" tone="secondary">{intro[step].body}</AppText>
            </View>
          </View>
        ) : step === 3 ? (
          <View style={{ gap: spacing.lg }}>
            <AppText variant="largeTitle" accessibilityRole="header">{t('onboarding.personalizeTitle')}</AppText>
            <AppText tone="secondary">{t('onboarding.personalizeBody')}</AppText>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {purposes.map(purpose => (
                <AppChip key={purpose} label={t(`onboarding.purposes.${purpose}`)} selected={selected.includes(purpose)} onPress={() => togglePurpose(purpose)} />
              ))}
            </View>
          </View>
        ) : (
          <View style={{ gap: spacing.lg }}>
            <AppText variant="largeTitle" accessibilityRole="header">{t('onboarding.categoriesTitle')}</AppText>
            <AppText tone="secondary">{suggestions.length ? t('onboarding.categoriesBody') : t('onboarding.categoriesEmpty')}</AppText>
            {suggestions.length ? <View style={{ borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, overflow: 'hidden' }}>
              {suggestions.map((suggestion, index) => {
                const color = entityColor(suggestion.color);
                const checked = picked.has(suggestion.key);
                const toggle = () => {
                  const next = new Set(picked);
                  if (checked) next.delete(suggestion.key); else next.add(suggestion.key);
                  setChosen(next);
                };
                return (
                  <Pressable key={suggestion.key} onPress={toggle} accessibilityRole="checkbox" accessibilityState={{ checked }}
                    accessibilityLabel={t(suggestion.labelKey)}
                    style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderTopWidth: index ? 1 : 0, borderColor: colors.border }}>
                    <View style={{ width: 32, height: 32, borderRadius: 9, alignItems: 'center', justifyContent: 'center', backgroundColor: color + '22' }}>
                      <EntityIcon name={suggestion.icon} size={17} color={color} />
                    </View>
                    <AppText style={{ flex: 1 }}>{t(suggestion.labelKey)}</AppText>
                    <AppCheckbox checked={checked} onPress={toggle} label={t(suggestion.labelKey)} />
                  </Pressable>
                );
              })}
            </View> : null}
          </View>
        )}
      </ScrollView>
      <View style={{ flexDirection: 'row', gap: spacing.md, paddingHorizontal: spacing.xxl, paddingBottom: spacing.lg }}>
        {step > 0 ? <AppButton label={t('common.back')} variant="secondary" disabled={saving} onPress={() => setStep(step - 1)} style={{ flex: 1 }} /> : null}
        {step < total - 1 ? (
          <AppButton label={t('common.continue')} onPress={() => setStep(step + 1)} style={{ flex: 2 }} />
        ) : (
          <AppButton label={picked.size && suggestions.length ? t('onboarding.finishWithCategories', { count: [...picked].filter(key => suggestions.some(item => item.key === key)).length }) : t('onboarding.finish')}
            loading={saving} onPress={() => void finish(picked.size > 0)} style={{ flex: 2 }} />
        )}
      </View>
    </SafeAreaView>
  );
}
