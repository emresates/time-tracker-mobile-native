import { useRouter } from 'expo-router';
import { Plus, Tags } from 'lucide-react-native';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { AppBadge, AppButton, AppEmptyState, AppIconButton, AppListGroup, AppListItem, AppScreen, EntityIcon, SkeletonList } from '@/components/ui';
import { useCategories } from '@/features/data/hooks';
import { useTheme } from '@/theme/ThemeProvider';

export default function CategoriesScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const theme = useTheme();
  const categories = useCategories();
  const active = (categories.data ?? []).filter(item => !item.data.isArchived);
  const archived = (categories.data ?? []).filter(item => item.data.isArchived);
  const row = (item: NonNullable<typeof categories.data>[number]) => (
    <AppListItem key={item.id} title={item.data.name} subtitle={item.data.description ?? undefined}
      leading={(
        <View style={{ width: 30, height: 30, borderRadius: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.entityColor(item.data.color) + '22' }}>
          <EntityIcon name={item.data.icon} size={17} color={theme.entityColor(item.data.color)} />
        </View>
      )}
      trailing={item.data.parentCategoryId ? <AppBadge label={categories.data?.find(parent => parent.id === item.data.parentCategoryId)?.data.name ?? ''} /> : undefined}
      onPress={() => router.push({ pathname: '/categories/edit', params: { id: item.id } })} />
  );
  return (
    <AppScreen back="back" title={t('categories.title')}
      headerRight={<AppIconButton icon={Plus} label={t('categories.new')} onPress={() => router.push('/categories/edit')} />}>
      {categories.isPending ? <SkeletonList /> : active.length === 0 && archived.length === 0 ? (
        <AppEmptyState icon={Tags} title={t('categories.emptyTitle')} message={t('categories.emptyBody')}
          action={<AppButton label={t('categories.new')} icon={Plus} onPress={() => router.push('/categories/edit')} />} />
      ) : (
        <>
          {active.length ? <AppListGroup>{active.map(row)}</AppListGroup> : null}
          {archived.length ? <AppListGroup header={t('categories.archived')}>{archived.map(row)}</AppListGroup> : null}
        </>
      )}
    </AppScreen>
  );
}
