import { useQueryClient } from '@tanstack/react-query';
import type { TFunction } from 'i18next';
import { ClipboardPaste, Copy, LayoutTemplate, Trash2 } from 'lucide-react-native';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import {
  AppBottomSheet, AppButton, AppIconButton, AppInput, AppListGroup, AppListItem, AppText, confirmAction, showToast,
} from '@/components/ui';
import { useSession } from '@/services/api/session';
import { useTheme } from '@/theme/ThemeProvider';
import { dayKey, fromDayKey } from '@/utils/dates';
import { errorMessage } from '@/utils/errors';
import { formatDate, formatMinuteOfDay } from '@/utils/format';
import { haptics } from '@/utils/haptics';
import {
  blocksOfDay, blocksToAdd, maxTemplateBlocks, maxTemplateName, maxTemplates, useCopiedDay, useDayClipboard, useDayTemplateActions, useDayTemplates,
  type DayBlock, type DayTemplate,
} from './dayTemplates';
import { usePremiumGate } from '@/features/premium/gate';
import { addPlannerBlocks, deletePlannerBlocks, type PlannerItem } from './repository';

/**
 * Day actions in the planner's day view: copy this day, paste a copied day here, save this day as a template and
 * apply a saved template here. `items` must include every block shown on `day` (recurring occurrences too).
 */
export function DayActionsSheet({ visible, onClose, day, items }: {
  visible: boolean; onClose: () => void; day: Date; items: PlannerItem[];
}) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const client = useQueryClient();
  const ownerId = useSession(state => state.ownerId);
  const copied = useCopiedDay();
  const copy = useDayClipboard(state => state.copy);
  const templates = useDayTemplates();
  const { save, remove } = useDayTemplateActions();
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);

  const date = dayKey(day);
  const blocks = blocksOfDay(items, date);
  const saved = templates.data ?? [];
  const close = () => { setNaming(false); onClose(); };
  const gate = usePremiumGate();

  const copyDay = () => {
    if (!ownerId) return;
    copy({ ownerId, sourceDate: date, blocks });
    haptics.success();
    showToast(t('dayPlan.copied', { count: blocks.length, day: formatDate(day, 'long') }), { tone: 'success' });
    close();
  };

  /** Adds `source` to this day, skipping blocks already there; the toast offers undo. */
  const apply = async (source: DayBlock[]) => {
    const add = blocksToAdd(source, items, date);
    if (!add.length) { showToast(t('dayPlan.nothingToAdd')); close(); return; }
    setBusy(true);
    try {
      const ids = await addPlannerBlocks(date, add);
      haptics.success();
      const skipped = source.length - add.length;
      close();
      showToast(skipped ? t('dayPlan.addedSkipped', { count: add.length, skipped }) : t('dayPlan.added', { count: add.length }), {
        tone: 'success', durationMs: 6000,
        action: {
          label: t('dayPlan.undo'),
          onPress: () => {
            deletePlannerBlocks(ids)
              .catch(error => showToast(errorMessage(error, t), { tone: 'error' }))
              .finally(() => { void client.invalidateQueries({ queryKey: ['planner'] }); });
          },
        },
      });
    } catch (error) {
      showToast(errorMessage(error, t), { tone: 'error' });
    } finally {
      setBusy(false);
      void client.invalidateQueries({ queryKey: ['planner'] });
    }
  };

  const startNaming = () => {
    // Free plan: one template. The sheet closes first so the paywall isn't opened underneath it.
    if (!gate({ resource: 'dayTemplates', count: saved.length })) { onClose(); return; }
    setName(t('dayPlan.defaultName', { day: formatDate(day, 'weekday') }));
    setNaming(true);
  };

  const saveTemplate = () => {
    save.mutate({ name, blocks }, {
      onSuccess: template => {
        haptics.success();
        showToast(t('dayPlan.templateSaved', { name: template.name }), { tone: 'success' });
        close();
      },
      onError: error => showToast(error instanceof Error && error.message === 'template_limit'
        ? t('dayPlan.templateLimit', { count: maxTemplates }) : errorMessage(error, t), { tone: 'error' }),
    });
  };

  const deleteTemplate = (template: DayTemplate) => confirmAction({
    title: t('dayPlan.deleteTemplateTitle', { name: template.name }),
    message: t('dayPlan.deleteTemplateBody'),
    confirmLabel: t('common.delete'), cancelLabel: t('common.cancel'),
    onConfirm: () => remove.mutate(template.id, { onError: error => showToast(errorMessage(error, t), { tone: 'error' }) }),
  });

  if (naming) {
    return (
      <AppBottomSheet visible={visible} onClose={close} title={t('dayPlan.saveTemplate')}
        footer={(
          <View style={{ flexDirection: 'row', gap: 12 }}>
            <AppButton label={t('common.cancel')} variant="secondary" style={{ flex: 1 }} onPress={() => setNaming(false)} />
            <AppButton label={t('common.save')} style={{ flex: 1 }} loading={save.isPending} disabled={!name.trim()} onPress={saveTemplate} />
          </View>
        )}>
        <AppInput label={t('dayPlan.templateName')} value={name} onChangeText={setName} maxLength={maxTemplateName}
          autoFocus selectTextOnFocus returnKeyType="done" onSubmitEditing={() => { if (name.trim()) saveTemplate(); }} />
        <AppText variant="footnote" tone="secondary">{t('dayPlan.templateContents', { count: blocks.length })}</AppText>
        <BlockSummary blocks={blocks} />
      </AppBottomSheet>
    );
  }

  return (
    <AppBottomSheet visible={visible} onClose={close} title={formatDate(day, 'long')}>
      <AppListGroup>
        <AppListItem icon={Copy} iconColor={colors.primary} title={t('dayPlan.copy')} chevron={false} disabled={!blocks.length || busy}
          subtitle={blocks.length ? t('dayPlan.blockCount', { count: blocks.length }) : t('dayPlan.emptyDay')} onPress={copyDay} />
        <AppListItem icon={ClipboardPaste} iconColor={colors.primary} title={t('dayPlan.paste')} chevron={false}
          disabled={!copied || copied.sourceDate === date || busy}
          subtitle={copied
            ? t('dayPlan.pasteFrom', { count: copied.blocks.length, day: formatDate(fromDayKey(copied.sourceDate), 'long') })
            : t('dayPlan.nothingCopied')}
          onPress={() => { if (copied) void apply(copied.blocks); }} />
        <AppListItem icon={LayoutTemplate} iconColor={colors.primary} title={t('dayPlan.saveTemplate')} chevron={false}
          disabled={!blocks.length || busy || saved.length >= maxTemplates || blocks.length > maxTemplateBlocks}
          subtitle={saved.length >= maxTemplates ? t('dayPlan.templateLimit', { count: maxTemplates })
            : blocks.length > maxTemplateBlocks ? t('dayPlan.templateTooLarge', { count: maxTemplateBlocks }) : t('dayPlan.saveTemplateHint')}
          onPress={startNaming} />
      </AppListGroup>

      <AppListGroup header={t('dayPlan.templates')} footer={saved.length ? t('dayPlan.templatesFooter') : undefined}>
        {saved.length ? saved.map(template => (
          <AppListItem key={template.id} title={template.name} chevron={false} disabled={busy}
            subtitle={templateSubtitle(template, t)}
            accessibilityHint={t('dayPlan.applyHint', { day: formatDate(day, 'long') })}
            onPress={() => void apply(template.blocks)}
            trailing={<AppIconButton icon={Trash2} label={t('dayPlan.deleteTemplate', { name: template.name })} color={colors.textTertiary} size={18}
              onPress={() => deleteTemplate(template)} />} />
        )) : (
          <AppListItem title={t('dayPlan.noTemplates')} subtitle={t('dayPlan.noTemplatesHint')} />
        )}
      </AppListGroup>
    </AppBottomSheet>
  );
}

function templateSubtitle(template: DayTemplate, t: TFunction) {
  const count = t('dayPlan.blockCount', { count: template.blocks.length });
  const first = template.blocks[0];
  const last = template.blocks.reduce((end, block) => Math.max(end, block.startMinute + block.durationMinutes), 0);
  return first ? `${count} · ${formatMinuteOfDay(first.startMinute)} – ${formatMinuteOfDay(last % 1440)}` : count;
}

function BlockSummary({ blocks }: { blocks: DayBlock[] }) {
  const { colors, radius } = useTheme();
  return (
    <View style={{ gap: 6, padding: 12, borderRadius: radius.md, backgroundColor: colors.surfaceSecondary }}>
      {blocks.slice(0, 8).map((block, index) => (
        <View key={index} style={{ flexDirection: 'row', gap: 10 }}>
          <AppText variant="footnote" tone="secondary" style={{ minWidth: 48 }}>{formatMinuteOfDay(block.startMinute)}</AppText>
          <AppText variant="footnote" numberOfLines={1} style={{ flex: 1 }}>{block.title}</AppText>
        </View>
      ))}
      {blocks.length > 8 ? <AppText variant="footnote" tone="secondary">+{blocks.length - 8}</AppText> : null}
    </View>
  );
}
