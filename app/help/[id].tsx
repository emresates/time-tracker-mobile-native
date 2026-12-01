import { useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { ArrowRight, SearchX } from 'lucide-react-native';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { AppButton, AppEmptyState, AppListGroup, AppListItem, AppScreen, AppText } from '@/components/ui';
import { helpContent, helpIcons, type HelpSection } from '@/features/help/articles';
import { useTheme } from '@/theme/ThemeProvider';

function Section({ section }: { section: HelpSection }) {
  const { colors } = useTheme();
  return (
    <View style={{ gap: 10 }}>
      {section.title ? <AppText variant="headline" accessibilityRole="header">{section.title}</AppText> : null}
      {section.body ? <AppText tone="secondary">{section.body}</AppText> : null}
      {section.steps?.map((step, index) => (
        <View key={index} style={{ flexDirection: 'row', gap: 12, alignItems: 'flex-start' }}>
          <View style={{ width: 24, height: 24, borderRadius: 12, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center' }}>
            <AppText variant="caption" weight="bold" tone="accent">{index + 1}</AppText>
          </View>
          <AppText style={{ flex: 1, paddingTop: 1 }}>{step}</AppText>
        </View>
      ))}
      {section.tips?.map((tip, index) => (
        <View key={index} style={{ flexDirection: 'row', gap: 10, alignItems: 'flex-start', paddingLeft: 4 }}>
          <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: colors.primary, marginTop: 8 }} />
          <AppText style={{ flex: 1 }} tone="secondary">{tip}</AppText>
        </View>
      ))}
    </View>
  );
}

export default function HelpArticleScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t, i18n } = useTranslation();
  const router = useRouter();
  const { colors } = useTheme();
  const content = helpContent(i18n.language);
  const article = content.articles.find(item => item.id === id);
  if (!article) {
    return <AppScreen back="back" title={t('help.title')}><AppEmptyState icon={SearchX} title={t('errors.not_found')} /></AppScreen>;
  }
  const related = (article.related ?? []).map(other => content.articles.find(item => item.id === other)).filter(item => !!item);
  return (
    <AppScreen back="back" title={content.groups[article.group]}
      footer={article.action ? (
        <AppButton label={article.action.label} icon={ArrowRight} fullWidth onPress={() => router.push(article.action!.href as Href)} />
      ) : undefined}>
      <View style={{ gap: 6 }}>
        <AppText variant="title" accessibilityRole="header">{article.title}</AppText>
        <AppText variant="subhead" tone="secondary">{article.summary}</AppText>
      </View>
      {article.sections.map((section, index) => <Section key={index} section={section} />)}
      {related.length ? (
        <AppListGroup header={t('help.related')}>
          {related.map(item => (
            <AppListItem key={item.id} icon={helpIcons[item.id]} iconColor={colors.primary} title={item.title}
              onPress={() => router.push({ pathname: '/help/[id]', params: { id: item.id } })} />
          ))}
        </AppListGroup>
      ) : null}
    </AppScreen>
  );
}
