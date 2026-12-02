import { useRouter } from 'expo-router';
import { Plus, Tag, X } from 'lucide-react-native';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';
import { AppChip, AppIconButton, AppInput, AppSelect, AppText, ColorDot } from '@/components/ui';
import { useCategories, useProjects, useTasks, useTimeEntries } from '@/features/data/hooks';
import type { Activity } from '@/services/api/contracts';
import { useTheme } from '@/theme/ThemeProvider';
import { ProBadge } from '@/features/premium/components';
import { usePremiumGate } from '@/features/premium/gate';
import { usePremium } from '@/features/premium/state';

/** Categories shown as chips before "More": the most used first. */
const VISIBLE_CATEGORIES = 8;

/** Recent entries (newest first), shared with the "recent" list on the start screens through the query cache. */
const useRecentEntries = () => useTimeEntries({ limit: 200 });

/**
 * Activity state for the quick start screens. With nothing given up front, the last used (non-archived) category is
 * suggested until the user changes anything, so most timers start with a single tap.
 */
export function useQuickActivity(initial: Partial<Activity> = {}) {
  const [activity, setActivity] = useState<Activity>({
    projectId: initial.projectId ?? null, projectTaskId: initial.projectTaskId ?? null, categoryId: initial.categoryId ?? null,
    description: initial.description ?? '',
  });
  const [edited, setEdited] = useState(false);
  const suggest = !initial.projectId && !initial.projectTaskId && !initial.categoryId;
  const entries = useRecentEntries();
  const categories = useCategories();
  const suggested = useMemo(() => {
    if (!suggest) return null;
    const usable = new Set((categories.data ?? []).filter(category => !category.data.isArchived).map(category => category.id));
    return (entries.data ?? []).find(entry => entry.activity.categoryId && usable.has(entry.activity.categoryId))?.activity.categoryId ?? null;
  }, [suggest, entries.data, categories.data]);
  const value = edited ? activity : { ...activity, categoryId: activity.categoryId ?? suggested };
  const set = (next: Activity) => { setActivity(next); setEdited(true); };
  return [value, set] as const;
}

/**
 * Light version of ActivityFields for starting a timer or pomodoro: categories are always visible as chips, project
 * (and its task) and tags are optional rows. Editing an entry keeps the full form.
 */
export function QuickActivityFields({ value, onChange, tagsText, onTagsText }: {
  value: Activity; onChange: (value: Activity) => void; tagsText: string; onTagsText: (value: string) => void;
}) {
  const { t } = useTranslation();
  const theme = useTheme();
  const router = useRouter();
  const projects = useProjects();
  const tasks = useTasks();
  const categories = useCategories();
  const entries = useRecentEntries();
  const [allCategories, setAllCategories] = useState(false);
  const [showTags, setShowTags] = useState(!!tagsText);
  const gate = usePremiumGate();
  const premium = usePremium();
  // "Add category": the category created on the edit screen is selected once it shows up here.
  const knownBeforeAdd = useRef<Set<string> | null>(null);
  const addCategory = () => {
    knownBeforeAdd.current = new Set((categories.data ?? []).map(category => category.id));
    router.push('/categories/edit');
  };
  useEffect(() => {
    const known = knownBeforeAdd.current;
    if (!known || !categories.data) return;
    const created = categories.data.find(category => !known.has(category.id) && !category.data.isArchived);
    if (!created) return;
    knownBeforeAdd.current = null;
    onChange({ ...value, categoryId: created.id });
  }, [categories.data, onChange, value]);

  const categoryList = useMemo(() => {
    const uses = new Map<string, number>();
    for (const entry of entries.data ?? []) {
      const id = entry.activity.categoryId;
      if (id) uses.set(id, (uses.get(id) ?? 0) + 1);
    }
    return (categories.data ?? [])
      .filter(category => !category.data.isArchived || category.id === value.categoryId)
      .map(category => ({ id: category.id, name: category.data.name, color: theme.entityColor(category.data.color), uses: uses.get(category.id) ?? 0 }))
      .sort((a, b) => b.uses - a.uses || a.name.localeCompare(b.name));
  }, [categories.data, entries.data, value.categoryId, theme]);
  const collapsed = !allCategories && categoryList.length > VISIBLE_CATEGORIES + 1;
  // A selected category stays visible even when it is not among the most used.
  const shownCategories = collapsed
    ? categoryList.filter((category, index) => index < VISIBLE_CATEGORIES || category.id === value.categoryId)
    : categoryList;

  const projectOptions = (projects.data ?? [])
    .filter(project => !project.isArchived || project.id === value.projectId)
    .map(project => ({ value: project.id, label: project.data.name, color: theme.entityColor(project.data.color) }));
  const taskOptions = (tasks.data ?? [])
    .filter(task => task.data.projectId === value.projectId && (task.data.status !== 'Completed' || task.id === value.projectTaskId))
    .map(task => ({ value: task.id, label: task.data.title }));
  const project = projectOptions.find(option => option.value === value.projectId);
  const task = taskOptions.find(option => option.value === value.projectTaskId);

  return (
    <View style={{ gap: 18 }}>
      <AppInput label={t('fields.description')} placeholder={t('timer.descriptionPlaceholder')} value={value.description ?? ''}
        onChangeText={description => onChange({ ...value, description })} maxLength={4000} />

      <View style={{ gap: 8 }}>
        <AppText variant="footnote" weight="semibold" tone="secondary">{t('fields.category')}</AppText>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {shownCategories.map(category => (
            <AppChip key={category.id} label={category.name} color={category.color} selected={value.categoryId === category.id}
              onPress={() => onChange({ ...value, categoryId: value.categoryId === category.id ? null : category.id })} />
          ))}
          {collapsed ? (
            <AppChip label={t('fields.moreCategories', { count: categoryList.length - shownCategories.length })} onPress={() => setAllCategories(true)} />
          ) : allCategories && categoryList.length > VISIBLE_CATEGORIES + 1 ? (
            <AppChip label={t('fields.fewerCategories')} onPress={() => setAllCategories(false)} />
          ) : null}
          {!categories.isPending ? (
            <AppChip label={t('fields.createCategory')} icon={<Plus size={14} color={theme.colors.primary} />} onPress={addCategory} />
          ) : null}
        </View>
      </View>

      <View style={{ borderRadius: theme.radius.md, borderWidth: 1, borderColor: theme.colors.border, backgroundColor: theme.colors.surface, overflow: 'hidden' }}>
        <AppSelect label={t('fields.project')} value={value.projectId ?? null} options={projectOptions} searchable
          onChange={projectId => onChange({ ...value, projectId, projectTaskId: projectId === value.projectId ? value.projectTaskId : null })}
          renderTrigger={open => (
            <OptionalRow onPress={open} addLabel={t('fields.addProject')} hint={t('fields.optional')} selected={project?.label} color={project?.color}
              removeLabel={t('fields.removeProject')} onRemove={() => onChange({ ...value, projectId: null, projectTaskId: null })} />
          )} />
        {value.projectId && taskOptions.length ? (
          <AppSelect label={t('fields.task')} value={value.projectTaskId ?? null} options={taskOptions} searchable
            onChange={projectTaskId => onChange({ ...value, projectTaskId })}
            renderTrigger={open => (
              <OptionalRow onPress={open} addLabel={t('fields.addTask')} hint={t('fields.optional')} selected={task?.label} divider
                removeLabel={t('fields.removeTask')} onRemove={() => onChange({ ...value, projectTaskId: null })} />
            )} />
        ) : null}
        {showTags ? (
          <View style={{ padding: 12, borderTopWidth: 1, borderColor: theme.colors.border }}>
            <AppInput label={t('fields.tags')} hint={t('fields.tagsHint')} value={tagsText} onChangeText={onTagsText} autoCapitalize="none" autoFocus={!tagsText} />
          </View>
        ) : (
          <OptionalRow onPress={() => { if (gate('tags')) setShowTags(true); }} addLabel={t('fields.addTags')} hint={t('fields.optional')} icon="tag" divider pro={!premium} />
        )}
      </View>
    </View>
  );
}

function OptionalRow({ onPress, addLabel, hint, selected, color, removeLabel, onRemove, divider, icon, pro }: {
  onPress: () => void; addLabel: string; hint: string; selected?: string; color?: string; removeLabel?: string; onRemove?: () => void;
  divider?: boolean; icon?: 'tag'; pro?: boolean;
}) {
  const { colors } = useTheme();
  const Icon = icon === 'tag' ? Tag : Plus;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: 50, borderTopWidth: divider ? 1 : 0, borderColor: colors.border }}>
      <Pressable accessibilityRole="button" accessibilityLabel={selected ? `${addLabel}: ${selected}` : addLabel} onPress={onPress}
        style={({ pressed }) => ({ flex: 1, alignSelf: 'stretch', flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14,
          backgroundColor: pressed ? colors.surfacePressed : 'transparent' })}>
        {selected ? (
          <>
            {color ? <ColorDot color={color} /> : null}
            <AppText style={{ flex: 1 }} numberOfLines={1}>{selected}</AppText>
          </>
        ) : (
          <>
            <Icon size={17} color={colors.primary} />
            <AppText style={{ flex: 1 }} tone="accent" weight="semibold" numberOfLines={1}>{addLabel}</AppText>
            {pro ? <ProBadge /> : <AppText variant="footnote" tone="tertiary">{hint}</AppText>}
          </>
        )}
      </Pressable>
      {selected && onRemove ? <AppIconButton icon={X} label={removeLabel ?? ''} size={17} onPress={onRemove} style={{ marginRight: 4 }} /> : null}
    </View>
  );
}
