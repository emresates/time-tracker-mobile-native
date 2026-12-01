import { useRouter } from 'expo-router';
import { Play } from 'lucide-react-native';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';
import { AppBadge, AppIconButton, AppProgressBar, AppText, EntityIcon } from '@/components/ui';
import { useStartTimer } from '@/features/timer/components';
import type { Project } from '@/services/api/contracts';
import { useTheme } from '@/theme/ThemeProvider';
import { formatDuration, formatPercent } from '@/utils/format';

export type ProjectStats = { tracked: number; total: number; done: number };

export function ProjectRow({ project, stats }: { project: Project; stats: ProjectStats }) {
  const { t } = useTranslation();
  const router = useRouter();
  const theme = useTheme();
  const start = useStartTimer();
  const color = theme.entityColor(project.data.color);
  const progress = stats.total ? stats.done / stats.total : 0;
  const status = project.data.status ?? 'Active';
  return (
    <Pressable accessibilityRole="button"
      accessibilityLabel={`${project.data.name}, ${t(`projects.statuses.${status}`)}, ${formatDuration(stats.tracked)}, ${t('projects.tasksProgress', { done: stats.done, total: stats.total })}`}
      onPress={() => router.push({ pathname: '/projects/[id]', params: { id: project.id } })}
      style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, paddingLeft: 16, paddingRight: 6, paddingVertical: 12, backgroundColor: pressed ? theme.colors.surfacePressed : theme.colors.surface })}>
      <View style={{ width: 36, height: 36, borderRadius: 10, backgroundColor: color + '22', alignItems: 'center', justifyContent: 'center' }}>
        <EntityIcon name={project.data.icon} size={18} color={color} />
      </View>
      <View style={{ flex: 1, gap: 5 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <AppText variant="headline" numberOfLines={1} style={{ flexShrink: 1 }}>{project.data.name}</AppText>
          {status !== 'Active' ? <AppBadge label={t(`projects.statuses.${status}`)} tone={status === 'Completed' ? 'success' : 'neutral'} /> : null}
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <View style={{ flex: 1 }}><AppProgressBar progress={progress} color={color} height={4} label={formatPercent(progress)} /></View>
          <AppText variant="caption" tone="secondary" tabular>
            {stats.total ? t('projects.remaining', { count: stats.total - stats.done }) : t('projects.noTasks')} · {formatDuration(stats.tracked, { compact: true })}
          </AppText>
        </View>
      </View>
      {!project.isArchived ? (
        <AppIconButton icon={Play} label={t('projects.startTimer', { name: project.data.name })} size={17} variant="tinted"
          onPress={() => { void start({ projectId: project.id }); }} />
      ) : null}
    </Pressable>
  );
}
