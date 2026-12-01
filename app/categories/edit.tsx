import { useLocalSearchParams, useRouter } from 'expo-router';
import { Trash2 } from 'lucide-react-native';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import {
  AppButton, AppColorPicker, AppIconPicker, AppInput, AppScreen, AppSelect, AppSwitch, AppText, AppTextArea, confirmAction, InlineError, showToast, SkeletonList,
} from '@/components/ui';
import { useCategories, useEntity } from '@/features/data/hooks';
import { deleteCategory, saveCategory } from '@/features/data/service';
import type { Category, CategoryInput } from '@/services/api/contracts';
import { useTheme } from '@/theme/ThemeProvider';
import { errorMessage } from '@/utils/errors';
import { haptics } from '@/utils/haptics';

export default function EditCategory() {
  const { t } = useTranslation();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const existing = useEntity('Category', id);
  if (id && !existing.data) {
    return <AppScreen back="close" title={t('categories.edit')}>{existing.isPending ? <SkeletonList /> : <AppText tone="secondary">{t('errors.not_found')}</AppText>}</AppScreen>;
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
      {category ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <View style={{ flex: 1 }}>
            <AppText>{t('categories.archive')}</AppText>
            <AppText variant="footnote" tone="secondary">{t('categories.archiveHint')}</AppText>
          </View>
          <AppSwitch label={t('categories.archive')} value={!!form.isArchived} onValueChange={isArchived => set({ isArchived })} />
        </View>
      ) : null}
      <InlineError error={error} />
      {category ? (
        <AppButton label={t('categories.delete')} icon={Trash2} variant="destructive" onPress={() => confirmAction({
          title: t('categories.deleteTitle'), message: category.data.name, confirmLabel: t('common.delete'), cancelLabel: t('common.cancel'),
          onConfirm: () => { deleteCategory(category).then(() => router.back(), err => showToast(errorMessage(err, t), { tone: 'error' })); },
        })} />
      ) : null}
    </AppScreen>
  );
}
