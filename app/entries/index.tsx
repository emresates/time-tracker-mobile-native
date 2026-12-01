import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { ChevronLeft, ChevronRight, Clock, Plus } from 'lucide-react-native';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { SectionList, View } from 'react-native';
import {
  AppButton, AppChip, AppEmptyState, AppErrorState, AppIconButton, AppScreen, AppSearchBar, AppSegmentedControl, AppSelect, AppText,
  ChipRow, SkeletonList,
} from '@/components/ui';
import { localKey } from '@/features/data/hooks';
import { useLookups, useWeekStart } from '@/features/data/lookups';
import { OfflineBanner } from '@/features/synchronization/SyncIndicator';
import { EntryRow } from '@/features/time-tracking/EntryRow';
import type { TimeEntrySource } from '@/services/api/contracts';
import { useSession } from '@/services/api/session';
import { listTimeEntries } from '@/services/database/entities';
import { useTheme } from '@/theme/ThemeProvider';
import { periodRange, shiftPeriod, type Period } from '@/utils/dates';
import { formatDate, formatDuration } from '@/utils/format';

type Range = Period | 'all';
const pageSize = 200;

export default function EntriesScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const { colors, radius, entityColor } = useTheme();
  const owner = useSession(state => state.ownerId);
  const weekStartsOn = useWeekStart();
  const lookups = useLookups();
  const [range, setRange] = useState<Range>('week');
  const [anchor, setAnchor] = useState(() => new Date());
  const [projectId, setProjectId] = useState<string | null>(null);
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [source, setSource] = useState<TimeEntrySource | null>(null);
  const [search, setSearch] = useState('');
  const [limit, setLimit] = useState(pageSize);
  const bounds = range === 'all' ? null : periodRange(range === 'year' ? 'month' : range, anchor, weekStartsOn);

  const query = useQuery({
    queryKey: localKey('TimeEntry', 'history', bounds?.start.getTime() ?? null, range === 'all' ? limit : null),
    enabled: !!owner,
    queryFn: () => listTimeEntries(owner!, bounds ? { from: bounds.start, until: bounds.end } : { limit }),
  });

  const filtered = useMemo(() => {
    const needle = search.trim().toLocaleLowerCase();
    return (query.data ?? []).filter(entry =>
      (!projectId || entry.activity.projectId === projectId)
      && (!categoryId || entry.activity.categoryId === categoryId)
      && (!source || entry.source === source)
      && (!needle || [entry.activity.description, lookups.contextOf(entry.activity), ...(entry.activity.tags ?? [])].join(' ').toLocaleLowerCase().includes(needle)));
  }, [query.data, projectId, categoryId, source, search, lookups]);

  const sections = useMemo(() => {
    const groups = new Map<string, typeof filtered>();
    for (const entry of filtered) {
      const day = new Date(entry.startedAt);
      const key = `${day.getFullYear()}-${day.getMonth()}-${day.getDate()}`;
      groups.set(key, [...(groups.get(key) ?? []), entry]);
    }
    return [...groups.values()].map(items => ({
      title: formatDate(items[0].startedAt, 'long'),
      total: items.reduce((sum, item) => sum + item.durationSeconds, 0),
      data: items,
    }));
  }, [filtered]);

  const total = filtered.reduce((sum, entry) => sum + entry.durationSeconds, 0);
  const periodLabel = !bounds ? t('entries.allTime')
    : range === 'day' ? formatDate(bounds.start, 'long')
      : range === 'month' ? formatDate(bounds.start, 'monthYear')
        : `${formatDate(bounds.start, 'dayMonth')} – ${formatDate(new Date(bounds.end.getTime() - 1), 'dayMonth')}`;

  const header = (
    <View style={{ gap: 12, paddingBottom: 12 }}>
      <OfflineBanner />
      <AppSegmentedControl value={range} onChange={value => { setRange(value); setAnchor(new Date()); setLimit(pageSize); }} options={[
        { value: 'day', label: t('periods.day') }, { value: 'week', label: t('periods.week') },
        { value: 'month', label: t('periods.month') }, { value: 'all', label: t('periods.all') },
      ]} />
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        {bounds ? <AppIconButton icon={ChevronLeft} label={t('calendar.previous')} onPress={() => setAnchor(shiftPeriod(range as Period, anchor, -1))} /> : null}
        <View style={{ flex: 1, alignItems: 'center' }}>
          <AppText variant="headline">{periodLabel}</AppText>
          <AppText variant="footnote" tone="secondary">{t('entries.summary', { count: filtered.length, duration: formatDuration(total) })}</AppText>
        </View>
        {bounds ? <AppIconButton icon={ChevronRight} label={t('calendar.next')} onPress={() => setAnchor(shiftPeriod(range as Period, anchor, 1))} /> : null}
      </View>
      <AppSearchBar value={search} onChangeText={setSearch} placeholder={t('entries.search')} />
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <View style={{ flex: 1 }}>
          <AppSelect label={t('fields.project')} value={projectId} onChange={setProjectId} noneLabel={t('entries.anyProject')} searchable
            options={[...lookups.projects.values()].map(project => ({ value: project.id, label: project.data.name, color: entityColor(project.data.color) }))} />
        </View>
        <View style={{ flex: 1 }}>
          <AppSelect label={t('fields.category')} value={categoryId} onChange={setCategoryId} noneLabel={t('entries.anyCategory')} searchable
            options={[...lookups.categories.values()].map(category => ({ value: category.id, label: category.data.name, color: entityColor(category.data.color) }))} />
        </View>
      </View>
      <ChipRow>
        <AppChip label={t('entries.anySource')} selected={!source} onPress={() => setSource(null)} />
        {(['Timer', 'Manual', 'Imported'] as const).map(value => (
          <AppChip key={value} label={t(`entries.sources.${value}`)} selected={source === value} onPress={() => setSource(source === value ? null : value)} />
        ))}
      </ChipRow>
    </View>
  );

  return (
    <AppScreen back="back" title={t('entries.title')} scroll={false}
      headerRight={<AppIconButton icon={Plus} label={t('entries.add')} onPress={() => router.push('/entries/edit')} />}>
      <SectionList
        sections={sections}
        keyExtractor={item => item.id}
        stickySectionHeadersEnabled={false}
        contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 48 }}
        ListHeaderComponent={header}
        initialNumToRender={20}
        windowSize={9}
        renderSectionHeader={({ section }) => (
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', paddingTop: 16, paddingBottom: 6 }}>
            <AppText variant="footnote" weight="semibold" tone="secondary">{section.title}</AppText>
            <AppText variant="footnote" weight="semibold" tabular>{formatDuration(section.total, { compact: true })}</AppText>
          </View>
        )}
        renderItem={({ item, index, section }) => (
          <View style={{
            borderLeftWidth: 1, borderRightWidth: 1, borderColor: colors.border, overflow: 'hidden', backgroundColor: colors.surface,
            borderTopWidth: index === 0 ? 1 : 0, borderBottomWidth: 1,
            borderTopLeftRadius: index === 0 ? radius.md : 0, borderTopRightRadius: index === 0 ? radius.md : 0,
            borderBottomLeftRadius: index === section.data.length - 1 ? radius.md : 0, borderBottomRightRadius: index === section.data.length - 1 ? radius.md : 0,
          }}>
            <EntryRow entry={item} lookups={lookups} />
          </View>
        )}
        ListEmptyComponent={query.isPending ? <SkeletonList rows={5} /> : query.isError ? <AppErrorState error={query.error} onRetry={() => void query.refetch()} /> : (
          projectId || categoryId || source || search.trim() ? (
            <AppEmptyState icon={Clock} title={t('common.noMatches')} message={t('common.noMatchesBody')}
              action={<AppButton label={t('common.clearFilters')} variant="secondary" onPress={() => { setProjectId(null); setCategoryId(null); setSource(null); setSearch(''); }} />} />
          ) : (
            <AppEmptyState icon={Clock} title={t('entries.emptyTitle')} message={t('entries.emptyBody')}
              action={<AppButton label={t('entries.add')} icon={Plus} onPress={() => router.push('/entries/edit')} />} />
          )
        )}
        ListFooterComponent={range === 'all' && (query.data?.length ?? 0) >= limit ? (
          <AppButton label={t('common.loadMore')} variant="secondary" onPress={() => setLimit(limit + pageSize)} style={{ marginTop: 16 }} />
        ) : undefined}
      />
    </AppScreen>
  );
}
