import { useRouter } from 'expo-router';
import { CalendarClock, Check, Flag, Pencil, Play, Trash2 } from 'lucide-react-native';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';
import { AppCheckbox, AppText, confirmAction, showToast, SwipeableRow } from '@/components/ui';
import { deleteTask, toggleTask } from '@/features/data/service';
import { useStartTimer } from '@/features/timer/components';
import type { Task } from '@/services/api/contracts';
import { useTheme } from '@/theme/ThemeProvider';
import { errorMessage } from '@/utils/errors';
import { formatDate, formatDuration } from '@/utils/format';
import { fromDayKey, dayKey } from '@/utils/dates';
import { haptics } from '@/utils/haptics';

export function TaskRow({ task, color, depth = 0, projectName, trackedSeconds }: {
  task: Task; color: string; depth?: number; projectName?: string; trackedSeconds?: number;
}) {
  const { t } = useTranslation();
  const router = useRouter();
  const { colors } = useTheme();
  const start = useStartTimer();
  const done = task.data.status === 'Completed';
  const overdue = !done && !!task.data.dueDate && task.data.dueDate < dayKey(new Date());
  const toggle = () => {
    toggleTask(task).then(status => { if (status === 'Completed') haptics.success(); }, error => showToast(errorMessage(error, t), { tone: 'error' }));
  };
  const remove = () => confirmAction({
    title: t('tasks.deleteTitle'), message: task.data.title, confirmLabel: t('common.delete'), cancelLabel: t('common.cancel'),
    onConfirm: () => { deleteTask(task).catch(error => showToast(errorMessage(error, t), { tone: 'error' })); },
  });
  const meta = [
    projectName,
    task.data.dueDate ? t('tasks.dueOn', { date: formatDate(fromDayKey(task.data.dueDate), 'dayMonth') }) : null,
    task.data.estimatedDurationSeconds ? `${formatDuration(trackedSeconds ?? 0, { compact: true })} / ${formatDuration(task.data.estimatedDurationSeconds, { compact: true })}` : null,
  ].filter(Boolean).join(' · ');
  const highPriority = task.data.priority === 'High' || task.data.priority === 'Urgent';
  const startTimer = () => { void start({ projectId: task.data.projectId, projectTaskId: task.id }); };
  const edit = () => router.push({ pathname: '/tasks/edit', params: { id: task.id } });
  return (
    <SwipeableRow
      leading={[{ label: done ? t('tasks.reopen') : t('tasks.complete'), icon: Check, tone: 'success', onPress: toggle }]}
      trailing={[
        { label: t('timer.start'), icon: Play, tone: 'accent', onPress: startTimer },
        { label: t('common.edit'), icon: Pencil, tone: 'warning', onPress: edit },
        { label: t('common.delete'), icon: Trash2, tone: 'error', onPress: remove },
      ]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${task.data.title}${done ? ', ' + t('tasks.statuses.Completed') : ''}${meta ? ', ' + meta : ''}`}
        // The nested checkbox and the swipe actions are not reachable with a screen reader: offer them as actions.
        accessibilityActions={[
          { name: 'toggle', label: done ? t('tasks.reopen') : t('tasks.complete') }, { name: 'start', label: t('timer.start') },
          { name: 'edit', label: t('common.edit') }, { name: 'delete', label: t('common.delete') },
        ]}
        onAccessibilityAction={event => {
          const action = event.nativeEvent.actionName;
          if (action === 'toggle') toggle(); else if (action === 'start') startTimer(); else if (action === 'edit') edit(); else if (action === 'delete') remove();
        }}
        onPress={() => router.push({ pathname: '/tasks/[id]', params: { id: task.id } })}
        style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, paddingLeft: 16 + depth * 22, paddingRight: 16, paddingVertical: 10, minHeight: 52, backgroundColor: pressed ? colors.surfacePressed : colors.surface })}>
        <AppCheckbox checked={done} onPress={toggle} label={done ? t('tasks.reopen') : t('tasks.complete')} color={color} />
        <View style={{ flex: 1, gap: 2 }}>
          <AppText numberOfLines={2} tone={done ? 'secondary' : 'primary'} strike={done}>{task.data.title}</AppText>
          {meta ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
              {overdue ? <CalendarClock size={12} color={colors.error} /> : null}
              <AppText variant="footnote" tone={overdue ? 'error' : 'secondary'} numberOfLines={1}>{meta}</AppText>
            </View>
          ) : null}
        </View>
        {highPriority && !done ? (
          <View accessible accessibilityLabel={t(`priorities.${task.data.priority ?? 'Normal'}`)}>
            <Flag size={15} color={task.data.priority === 'Urgent' ? colors.error : colors.warning} />
          </View>
        ) : null}
      </Pressable>
    </SwipeableRow>
  );
}
