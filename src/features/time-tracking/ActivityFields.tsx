import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';
import { Tag } from 'lucide-react-native';
import { AppInput, AppSelect, AppText } from '@/components/ui';
import { ProBadge } from '@/features/premium/components';
import { usePremiumGate } from '@/features/premium/gate';
import { usePremium } from '@/features/premium/state';
import { useCategories, useProjects, useTasks } from '@/features/data/hooks';
import type { Activity } from '@/services/api/contracts';
import { useTheme } from '@/theme/ThemeProvider';

export const parseTags = (text: string) =>
  [...new Set(text.split(',').map(tag => tag.trim()).filter(Boolean))].slice(0, 30).map(tag => tag.slice(0, 60));

/**
 * Project → task → category selection used by the timer and time entries. Choosing a task implies its project
 * (the backend derives the project from the task); archived projects and categories are not offered for new work.
 */
export function ActivityFields({ value, onChange, tagsText, onTagsText, allowArchived }: {
  value: Activity; onChange: (value: Activity) => void; tagsText: string; onTagsText: (value: string) => void; allowArchived?: boolean;
}) {
  const { t } = useTranslation();
  const theme = useTheme();
  const projects = useProjects();
  const tasks = useTasks();
  const categories = useCategories();
  const premium = usePremium();
  const gate = usePremiumGate();
  const projectOptions = (projects.data ?? [])
    .filter(project => allowArchived || !project.isArchived || project.id === value.projectId)
    .map(project => ({ value: project.id, label: project.data.name, color: theme.entityColor(project.data.color) }));
  const taskOptions = (tasks.data ?? [])
    .filter(task => task.data.projectId === value.projectId && (task.data.status !== 'Completed' || task.id === value.projectTaskId))
    .map(task => ({ value: task.id, label: task.data.title }));
  const categoryOptions = (categories.data ?? [])
    .filter(category => !category.data.isArchived || category.id === value.categoryId)
    .map(category => ({ value: category.id, label: category.data.name, color: theme.entityColor(category.data.color) }));

  return (
    <View style={{ gap: 14 }}>
      <AppInput label={t('fields.description')} placeholder={t('timer.descriptionPlaceholder')} value={value.description ?? ''}
        onChangeText={description => onChange({ ...value, description })} maxLength={4000} />
      <AppSelect label={t('fields.project')} value={value.projectId ?? null} options={projectOptions} noneLabel={t('fields.noProject')} searchable
        onChange={projectId => onChange({ ...value, projectId, projectTaskId: projectId === value.projectId ? value.projectTaskId : null })} />
      {value.projectId ? (
        <AppSelect label={t('fields.task')} value={value.projectTaskId ?? null} options={taskOptions} noneLabel={t('fields.noTask')} searchable
          onChange={projectTaskId => onChange({ ...value, projectTaskId })} />
      ) : null}
      <AppSelect label={t('fields.category')} value={value.categoryId ?? null} options={categoryOptions} noneLabel={t('fields.noCategory')} searchable
        onChange={categoryId => onChange({ ...value, categoryId })} />
      {/* Tags are Premium; tags already on an entry stay editable (and removable) on the free plan. */}
      {premium || tagsText ? (
        <AppInput label={t('fields.tags')} hint={t('fields.tagsHint')} value={tagsText} onChangeText={onTagsText} autoCapitalize="none" />
      ) : (
        <Pressable accessibilityRole="button" onPress={() => gate('tags')}
          style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 10, padding: 14, borderRadius: theme.radius.md, borderWidth: 1,
            borderColor: theme.colors.border, backgroundColor: pressed ? theme.colors.surfacePressed : theme.colors.surface })}>
          <Tag size={17} color={theme.colors.textSecondary} />
          <AppText tone="secondary" style={{ flex: 1 }}>{t('fields.addTags')}</AppText>
          <ProBadge />
        </Pressable>
      )}
    </View>
  );
}
