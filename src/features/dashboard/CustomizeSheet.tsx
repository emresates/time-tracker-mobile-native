import { ArrowDown, ArrowUp } from 'lucide-react-native';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { AppBottomSheet, AppButton, AppIconButton, AppSwitch, AppText } from '@/components/ui';
import { useTheme } from '@/theme/ThemeProvider';
import type { WidgetConfig } from './layout';

export function CustomizeSheet({ visible, onClose, widgets, onChange, onReset }: {
  visible: boolean; onClose: () => void; widgets: WidgetConfig[]; onChange: (next: WidgetConfig[]) => void; onReset: () => void;
}) {
  const { t } = useTranslation();
  const { colors, radius } = useTheme();
  const move = (index: number, delta: number) => {
    const next = [...widgets];
    const [item] = next.splice(index, 1);
    next.splice(index + delta, 0, item);
    onChange(next);
  };
  return (
    <AppBottomSheet visible={visible} onClose={onClose} title={t('today.customize')}
      footer={<View style={{ gap: 8 }}>
        <AppButton label={t('common.done')} onPress={onClose} fullWidth />
        <AppButton label={t('today.resetLayout')} variant="ghost" onPress={onReset} />
      </View>}>
      <AppText variant="footnote" tone="secondary">{t('today.customizeHint')}</AppText>
      <View style={{ borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, overflow: 'hidden' }}>
        {widgets.map((widget, index) => (
          <View key={widget.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingLeft: 14, paddingRight: 4, minHeight: 52, borderTopWidth: index ? 1 : 0, borderColor: colors.border, backgroundColor: colors.surface }}>
            <AppText style={{ flex: 1 }} tone={widget.visible ? 'primary' : 'tertiary'}>{t(`today.widgets.${widget.id}`)}</AppText>
            <AppIconButton icon={ArrowUp} label={t('today.moveUp', { name: t(`today.widgets.${widget.id}`) })} size={18} disabled={index === 0} onPress={() => move(index, -1)} />
            <AppIconButton icon={ArrowDown} label={t('today.moveDown', { name: t(`today.widgets.${widget.id}`) })} size={18} disabled={index === widgets.length - 1} onPress={() => move(index, 1)} />
            <AppSwitch label={t(`today.widgets.${widget.id}`)} value={widget.visible}
              onValueChange={visible => onChange(widgets.map(item => item.id === widget.id ? { ...item, visible } : item))} />
          </View>
        ))}
      </View>
    </AppBottomSheet>
  );
}
