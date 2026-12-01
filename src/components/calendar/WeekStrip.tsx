import { addDays, isSameDay, startOfWeek } from 'date-fns';
import { ChevronLeft, ChevronRight } from 'lucide-react-native';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';
import { AppIconButton, AppText } from '@/components/ui';
import { useTheme } from '@/theme/ThemeProvider';
import type { WeekStart } from '@/utils/dates';
import { formatDate } from '@/utils/format';
import { haptics } from '@/utils/haptics';

/** Seven-day selector with week paging. Dots mark days that have data. */
export function WeekStrip({ date, onChange, weekStartsOn, marked }: {
  date: Date; onChange: (date: Date) => void; weekStartsOn: WeekStart; marked?: Set<string>;
}) {
  const { colors, radius } = useTheme();
  const { t } = useTranslation();
  const start = startOfWeek(date, { weekStartsOn });
  const days = Array.from({ length: 7 }, (_, index) => addDays(start, index));
  const today = new Date();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', marginHorizontal: -10 }}>
      <AppIconButton icon={ChevronLeft} label={t('calendar.previousWeek')} size={20} onPress={() => onChange(addDays(date, -7))} />
      <View style={{ flex: 1, flexDirection: 'row', justifyContent: 'space-between' }}>
        {days.map(day => {
          const selected = isSameDay(day, date);
          const isToday = isSameDay(day, today);
          const key = `${day.getFullYear()}-${day.getMonth()}-${day.getDate()}`;
          return (
            <Pressable key={key} accessibilityRole="button" accessibilityState={{ selected }}
              accessibilityLabel={formatDate(day, 'long') + (isToday ? `, ${t('calendar.today')}` : '')}
              onPress={() => { haptics.selection(); onChange(day); }}
              style={{ width: 40, alignItems: 'center', gap: 4, paddingVertical: 6, borderRadius: radius.md, backgroundColor: selected ? colors.primary : 'transparent' }}>
              <AppText variant="caption" color={selected ? colors.onPrimary : colors.textSecondary} numberOfLines={1}>
                {formatDate(day, 'weekdayShort').slice(0, 3)}
              </AppText>
              <AppText variant="headline" tabular color={selected ? colors.onPrimary : isToday ? colors.primary : colors.text}>{day.getDate()}</AppText>
              <View style={{ width: 4, height: 4, borderRadius: 2, backgroundColor: marked?.has(key) ? (selected ? colors.onPrimary : colors.textTertiary) : 'transparent' }} />
            </Pressable>
          );
        })}
      </View>
      <AppIconButton icon={ChevronRight} label={t('calendar.nextWeek')} size={20} onPress={() => onChange(addDays(date, 7))} />
    </View>
  );
}

export const markKey = (day: Date) => `${day.getFullYear()}-${day.getMonth()}-${day.getDate()}`;
