import { useLocalSearchParams, useRouter } from 'expo-router';
import { Archive, ArchiveRestore, Trash2 } from 'lucide-react-native';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import {
  AppButton, AppColorPicker, AppIconPicker, AppInput, AppScreen, AppSelect, AppText, AppTextArea, confirmAction, InlineError, showToast, SkeletonList,
} from '@/components/ui';
import { useCategories, useEntity } from '@/features/data/hooks';
import { LimitReachedScreen } from '@/features/premium/components';
import { FREE_LIMITS } from '@/features/premium/plan';
import { usePremium } from '@/features/premium/state';
import { deleteCategory, saveCategory } from '@/features/data/service';
import { NotFoundState } from '@/features/forms/NotFound';
import { useDiscardGuard } from '@/features/forms/useDiscardGuard';
import type { Category, CategoryInput } from '@/services/api/contracts';
import { useTheme } from '@/theme/ThemeProvider';
import { errorMessage } from '@/utils/errors';
import { haptics } from '@/utils/haptics';

export default function EditCategory() {
  const { t } = useTranslation();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const existing = useEntity('Category', id);
  const categories = useCategories();
  const premium = usePremium();
  if (!id && !premium && categories.data && categories.data.filter(item => !item.data.isArchived).length >= FREE_LIMITS.categories) {
    return <LimitReachedScreen title={t('categories.new')} resource="categories" />;
  }
  if (id && !existing.data) {
    return <AppScreen back="close" title={t('categories.edit')}>{existing.isPending ? <SkeletonList /> : <NotFoundState />}</AppScreen>;
  }
  return <CategoryForm key={existing.data?.id ?? 'new'} category={existing.data ?? undefined} />;
}

function CategoryForm({ category }: { category?: Category }) {
  const { t } = useTranslation();
  const router = useRouter();
  const theme = useTheme();
  const categories = useCategories();
  const [form, setForm] = useState<CategoryInput>(() => category?.data ?? { name: '', color: 'green', icon: 'folder', isArchived: false });
  const [error, setError] = useState<unknown>(null);
  const [nameError, setNameError] = useState<string>();
  const [saving, setSaving] = useState(false);
  const set = (patch: Partial<CategoryInput>) => setForm(current => ({ ...current, ...patch }));
  const [initial] = useState(() => JSON.stringify(form));
  const { allowLeave } = useDiscardGuard(JSON.stringify(form) !== initial);

  // Prevent cycles: a category cannot be nested under itself or its descendants (backend rule).
  const parentOptions = useMemo(() => {
    const all = categories.data ?? [];
    const blocked = new Set<string>(category ? [category.id] : []);
    let grew = true;
    while (grew) {
      grew = false;
      for (const item of all) if (item.data.parentCategoryId && blocked.has(item.data.parentCategoryId) && !blocked.has(item.id)) { blocked.add(item.id); grew = true; }
    }
    return all.filter(item => !blocked.has(item.id) && !item.data.isArchived).map(item => ({ value: item.id, label: item.data.name, color: theme.entityColor(item.data.color) }));
  }, [categories.data, category, theme]);

  const save = async () => {
    if (!form.name.trim()) { setNameError(t('validation.required')); return; }
    setSaving(true);
    try {
      await saveCategory(category ? form : { ...form, sortOrder: categories.data?.length ?? 0 }, category);
      haptics.success();
      allowLeave();
      router.back();
    } catch (err) { setError(err); } finally { setSaving(false); }
  };

  return (
    <AppScreen back="close" title={category ? t('categories.edit') : t('categories.new')}
      footer={<AppButton label={t('common.save')} size="lg" loading={saving} onPress={save} fullWidth />}>
      <AppInput label={t('fields.name')} value={form.name} onChangeText={name => { set({ name }); setNameError(undefined); }} maxLength={120} error={nameError} autoFocus={!category} />
      <AppTextArea label={t('fields.description')} value={form.description ?? ''} onChangeText={description => set({ description })} maxLength={4000} />
      <AppSelect label={t('fields.parentCategory')} value={form.parentCategoryId ?? null} noneLabel={t('fields.noParent')} options={parentOptions}
        onChange={parentCategoryId => set({ parentCategoryId })} />
      <AppColorPicker label={t('fields.color')} value={form.color ?? null} onChange={color => set({ color })} />
      <AppIconPicker label={t('fields.icon')} value={form.icon ?? null} onChange={icon => set({ icon })} color={theme.entityColor(form.color)} />
      <InlineError error={error} />
      {category ? (
        <View style={{ gap: 10 }}>
          {/* Archiving acts at once, like projects. */}
          <AppText variant="footnote" tone="secondary">{t('categories.archiveHint')}</AppText>
          <AppButton label={category.data.isArchived ? t('categories.unarchive') : t('categories.archive')}
            icon={category.data.isArchived ? ArchiveRestore : Archive} variant="secondary" onPress={async () => {
              try {
                await saveCategory({ ...category.data, isArchived: !category.data.isArchived }, category);
                allowLeave();
                router.back();
              } catch (err) { setError(err); }
            }} />
        <AppButton label={t('categories.delete')} icon={Trash2} variant="destructive" onPress={() => confirmAction({
          title: t('categories.deleteTitle'), message: category.data.name, confirmLabel: t('common.delete'), cancelLabel: t('common.cancel'),
          onConfirm: () => { deleteCategory(category).then(() => { allowLeave(); router.back(); }, err => showToast(errorMessage(err, t), { tone: 'error' })); },
        })} />
        </View>
      ) : null}
    </AppScreen>
  );
}
