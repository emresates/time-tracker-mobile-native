import { useRouter } from 'expo-router';
import { Compass, MousePointerClick, SearchX } from 'lucide-react-native';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AppEmptyState, AppListGroup, AppListItem, AppScreen, AppSearchBar } from '@/components/ui';
import { helpContent, helpGroups, helpIcons, searchArticles } from '@/features/help/articles';
import { useTourProgress } from '@/features/help/tour';
import { startTodayWalkthrough } from '@/features/help/walkthrough';
import { useTheme } from '@/theme/ThemeProvider';

/** Help center: the getting started tour, then how-to articles grouped by topic, searchable. */
export default function HelpCenter() {
  const { t, i18n } = useTranslation();
  const router = useRouter();
  const { colors } = useTheme();
  const [query, setQuery] = useState('');
  const content = helpContent(i18n.language);
  const results = useMemo(() => searchArticles(content.articles, query, i18n.language), [content, query, i18n.language]);
  const tour = useTourProgress();
  const open = (id: string) => router.push({ pathname: '/help/[id]', params: { id } });

  return (
    <AppScreen back="back" title={t('help.title')}>
      <AppSearchBar value={query} onChangeText={setQuery} placeholder={t('help.search')} />
      {query.trim() ? (
        results.length ? (
          <AppListGroup>
            {results.map(article => (
              <AppListItem key={article.id} icon={helpIcons[article.id]} iconColor={colors.primary} title={article.title} titleLines={2} subtitle={article.summary}
                onPress={() => open(article.id)} />
            ))}
          </AppListGroup>
        ) : <AppEmptyState compact icon={SearchX} title={t('help.noResults')} message={t('help.noResultsBody')} />
      ) : (
        <>
          <AppListGroup>
            <AppListItem icon={Compass} iconColor={colors.primary} title={t('help.tour.title')}
              subtitle={tour.complete ? t('help.tour.complete') : t('help.tour.progress', { done: tour.done, total: tour.total })}
              onPress={() => router.push('/help/tour')} />
            <AppListItem icon={MousePointerClick} iconColor={colors.primary} title={t('help.walkthrough.start')} subtitle={t('help.walkthrough.startHint')}
              onPress={() => { router.navigate('/'); startTodayWalkthrough(t); }} />
          </AppListGroup>
          {helpGroups.map(group => {
            const articles = content.articles.filter(article => article.group === group);
            if (!articles.length) return null;
            return (
              <AppListGroup key={group} header={content.groups[group]}>
                {articles.map(article => (
                  <AppListItem key={article.id} icon={helpIcons[article.id]} iconColor={colors.primary} title={article.title} titleLines={2} subtitle={article.summary}
                    onPress={() => open(article.id)} />
                ))}
              </AppListGroup>
            );
          })}
        </>
      )}
    </AppScreen>
  );
}
