import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Download, RefreshCw } from 'lucide-react-native';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, View } from 'react-native';
import {
  AppBadge, AppBottomSheet, AppButton, AppChip, AppEmptyState, AppListGroup, AppListItem, AppProgressBar, AppScreen, AppSegmentedControl,
  AppText, ChipRow, confirmAction, InlineError, ScreenSection, showToast,
} from '@/components/ui';
import { ExportCancelled, exportData, type ExportFormat, type ExportScope } from '@/features/export/exporter';
import { ProBadge } from '@/features/premium/components';
import { usePremiumGate } from '@/features/premium/gate';
import { ImportSection } from '@/features/export/ImportSheet';
import { useSyncIndicator } from '@/features/synchronization/SyncIndicator';
import { useSession } from '@/services/api/session';
import { isDatabaseEncrypted } from '@/services/database/db';
import { countEntities } from '@/services/database/entities';
import { useNetwork } from '@/services/network';
import { entityLabel } from '@/services/sync/mapping';
import {
  fetchServerCopy, listSyncIssues, resolveWithLocal, resolveWithServer, synchronize, useSync, type SyncIssue,
} from '@/services/sync/engine';
import { rebuildLocalCache, storageInfo } from '@/services/sync/maintenance';
import { errorMessage, syncErrorMessage } from '@/utils/errors';
import type { TFunction } from 'i18next';
import { formatDate, formatDateTime, formatNumber } from '@/utils/format';

export default function SyncSettings() {
  const { t } = useTranslation();
  const client = useQueryClient();
  const owner = useSession(state => state.ownerId)!;
  const sync = useSync();
  const online = useNetwork(state => state.online);
  const indicator = useSyncIndicator();
  const issues = useQuery({ queryKey: ['syncIssues', owner, sync.conflicts, sync.failed, sync.pending], queryFn: () => listSyncIssues(owner) });
  const counts = useQuery({ queryKey: ['local', 'counts', owner, sync.lastSyncedAt], queryFn: () => countEntities(owner) });
  const storage = useQuery({ queryKey: ['storage', owner, sync.lastSyncedAt], queryFn: () => storageInfo(owner) });
  const [selected, setSelected] = useState<SyncIssue | null>(null);
  const [scope, setScope] = useState<ExportScope>('all');
  const [format, setFormat] = useState<ExportFormat>('json');
  const gate = usePremiumGate();
  const [progress, setProgress] = useState<number | null>(null);
  const exportSignal = useRef<{ cancelled: boolean } | null>(null);
  const [exportError, setExportError] = useState<unknown>(null);

  const runExport = async () => {
    const signal = { cancelled: false };
    exportSignal.current = signal;
    setExportError(null);
    setProgress(0);
    try {
      const shared = await exportData({ scope, format, signal, onProgress: setProgress });
      if (shared === 0) showToast(t('settings.sync.nothingToExport'));
    } catch (error) {
      if (!(error instanceof ExportCancelled)) setExportError(error);
    } finally {
      setProgress(null);
      exportSignal.current = null;
    }
  };

  const clearCache = () => Alert.alert(t('settings.sync.clearTitle'), t('settings.sync.clearBody', { count: sync.pending + sync.conflicts + sync.failed }), [
    { text: t('common.cancel'), style: 'cancel' },
    { text: t('settings.sync.clear'), style: 'destructive', onPress: () => {
      rebuildLocalCache(owner).then(() => { void client.invalidateQueries(); showToast(t('settings.sync.rebuilt'), { tone: 'success' }); },
        error => showToast(errorMessage(error, t), { tone: 'error' }));
    } },
  ]);

  return (
    <AppScreen back="back" title={t('settings.sync.title')}>
      <AppListGroup>
        <AppListItem title={t('settings.sync.status')} value={indicator === 'pending' ? t('sync.status.pendingCount', { count: sync.pending }) : t(`sync.status.${indicator}`)} />
        <AppListItem title={t('settings.sync.lastSync')} value={sync.lastSyncedAt ? formatDateTime(sync.lastSyncedAt) : t('settings.sync.never')} />
        <AppListItem title={t('settings.sync.pending')} value={formatNumber(sync.pending)} />
        {sync.lastError ? <AppListItem title={t('settings.sync.lastError')} subtitle={syncErrorMessage(sync.lastError, t)} /> : null}
      </AppListGroup>
      {/* Technical detail of the failure (status, code, message), selectable so it can be copied for support. */}
      {sync.lastError && sync.lastErrorDetail ? <AppText variant="caption" tone="tertiary" selectable>{sync.lastErrorDetail}</AppText> : null}
      <AppButton label={t('settings.sync.syncNow')} icon={RefreshCw} loading={sync.running} disabled={online === false}
        onPress={() => void synchronize({ force: true })} fullWidth />

      <ScreenSection title={t('settings.sync.issues')}>
        {(issues.data ?? []).length === 0 ? (
          <AppEmptyState compact icon={CheckCircle2} title={t('settings.sync.noIssues')} />
        ) : (
          <AppListGroup footer={t('settings.sync.issuesHint')}>
            {(issues.data ?? []).map(issue => (
              <AppListItem key={issue.seq}
                title={entityLabel(issue.entityType, issue.local) || t(`settings.sync.types.${issue.entityType}`)}
                subtitle={`${t(`settings.sync.types.${issue.entityType}`)} · ${t(`settings.sync.operations.${issue.operation}`)} · ${syncErrorMessage(issue.errorCode, t)}`}
                trailing={<AppBadge label={issue.state === 'conflict' ? t('settings.sync.conflict') : t('settings.sync.failed')} tone={issue.state === 'conflict' ? 'warning' : 'error'} />}
                onPress={() => setSelected(issue)} />
            ))}
          </AppListGroup>
        )}
      </ScreenSection>

      <ScreenSection title={t('settings.sync.export')}>
        <AppText variant="footnote" tone="secondary">{t('settings.sync.exportHint')}</AppText>
        <ChipRow>
          {(['all', 'projects', 'tasks', 'timeEntries', 'categories', 'planner'] as ExportScope[]).map(value => (
            <AppChip key={value} label={t(`settings.sync.scopes.${value}`)} selected={scope === value} onPress={() => setScope(value)} />
          ))}
        </ChipRow>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <View style={{ flex: 1 }}>
            {/* JSON backup is always free; CSV export is Premium. */}
            <AppSegmentedControl value={format} onChange={value => { if (value === 'json' || gate('export')) setFormat(value); }}
              options={[{ value: 'json', label: 'JSON' }, { value: 'csv', label: 'CSV' }]} />
          </View>
          <ProBadge />
        </View>
        {format === 'csv' && scope === 'all' ? <AppText variant="footnote" tone="secondary">{t('settings.sync.csvAllHint')}</AppText> : null}
        {progress !== null ? (
          <View style={{ gap: 8 }}>
            <AppProgressBar progress={progress} label={t('settings.sync.exporting')} />
            <AppButton label={t('common.cancel')} variant="secondary" onPress={() => { if (exportSignal.current) exportSignal.current.cancelled = true; }} />
          </View>
        ) : <AppButton label={t('settings.sync.exportAction')} icon={Download} variant="secondary" onPress={() => void runExport()} />}
        <InlineError error={exportError} />
      </ScreenSection>

      <ScreenSection title={t('settings.sync.import')}>
        <ImportSection />
      </ScreenSection>

      <AppListGroup header={t('settings.sync.storage')} footer={t('settings.sync.storageHint')}>
        <AppListItem title={t('settings.sync.types.Project')} value={formatNumber(counts.data?.Project ?? 0)} />
        <AppListItem title={t('settings.sync.types.ProjectTask')} value={formatNumber(counts.data?.ProjectTask ?? 0)} />
        <AppListItem title={t('settings.sync.types.TimeEntry')} value={formatNumber(counts.data?.TimeEntry ?? 0)} />
        <AppListItem title={t('settings.sync.types.Category')} value={formatNumber(counts.data?.Category ?? 0)} />
        <AppListItem title={t('settings.sync.plannerItems')} value={formatNumber(storage.data?.plannerItems ?? 0)} />
        <AppListItem title={t('settings.sync.encryption')} value={isDatabaseEncrypted() ? t('settings.sync.encrypted') : t('settings.sync.notEncrypted')} />
        <AppListItem title={t('settings.sync.databaseSize')} value={storage.data ? `${formatNumber(storage.data.bytes / 1024 / 1024, { maximumFractionDigits: 1 })} MB` : '—'} />
      </AppListGroup>
      <AppButton label={t('settings.sync.clear')} variant="ghost" onPress={clearCache} disabled={online === false} />

      {selected ? <IssueSheet issue={selected} ownerId={owner} onClose={() => { setSelected(null); void issues.refetch(); }} /> : null}
    </AppScreen>
  );
}

/** Side-by-side comparison of the local and server versions with the two possible resolutions. */
function IssueSheet({ issue, ownerId, onClose }: { issue: SyncIssue; ownerId: string; onClose: () => void }) {
  const { t } = useTranslation();
  const server = useQuery({ queryKey: ['serverCopy', issue.entityId], queryFn: () => fetchServerCopy(issue.entityType, issue.entityId) });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try { await action(); onClose(); } catch (err) { setError(err); } finally { setBusy(false); }
  };
  const fields = describe(issue.entityType, issue.local, t);
  const remote = server.data ? describe(issue.entityType, server.data, t) : null;
  const keys = [...new Set([...Object.keys(fields), ...Object.keys(remote ?? {})])];
  return (
    <AppBottomSheet visible onClose={onClose} title={issue.state === 'conflict' ? t('settings.sync.conflictTitle') : t('settings.sync.failedTitle')}
      footer={(
        <View style={{ gap: 8 }}>
          {issue.state === 'conflict' ? (
            <AppButton label={t('settings.sync.keepMine')} loading={busy} fullWidth onPress={() => confirmAction({
              title: t('settings.sync.keepMineTitle'), message: t('settings.sync.keepMineBody'),
              confirmLabel: t('settings.sync.keepMine'), cancelLabel: t('common.cancel'), destructive: false,
              onConfirm: () => void run(async () => {
                const result = await resolveWithLocal(ownerId, issue);
                if (result === 'server_deleted') showToast(t('settings.sync.serverDeleted'), { tone: 'error' });
              }),
            })} />
          ) : (
            <AppButton label={t('common.retry')} loading={busy} fullWidth onPress={() => void run(() => resolveWithLocal(ownerId, issue))} />
          )}
          <AppButton label={t('settings.sync.useServer')} variant="secondary" disabled={busy} fullWidth onPress={() => confirmAction({
            title: t('settings.sync.useServerTitle'), message: t('settings.sync.useServerBody'),
            confirmLabel: t('settings.sync.useServer'), cancelLabel: t('common.cancel'),
            onConfirm: () => void run(() => resolveWithServer(ownerId, issue)),
          })} />
        </View>
      )}>
      <AppText variant="subhead" tone="secondary">{syncErrorMessage(issue.errorCode, t)}</AppText>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <AppText variant="overline" tone="secondary" style={{ flex: 1 }}>{t('settings.sync.field')}</AppText>
        <AppText variant="overline" tone="secondary" style={{ flex: 1 }}>{t('settings.sync.thisDevice')}</AppText>
        <AppText variant="overline" tone="secondary" style={{ flex: 1 }}>{t('settings.sync.server')}</AppText>
      </View>
      {issue.localDeleted ? <AppText variant="footnote" tone="warning">{t('settings.sync.deletedHere')}</AppText> : null}
      {server.isSuccess && !server.data ? <AppText variant="footnote" tone="warning">{t('settings.sync.deletedOnServer')}</AppText> : null}
      {keys.map(key => {
        const mine = fields[key] ?? '—';
        const theirs = remote ? remote[key] ?? '—' : server.isPending ? '…' : '—';
        return (
          <View key={key} style={{ flexDirection: 'row', gap: 8 }}>
            <AppText variant="footnote" tone="secondary" style={{ flex: 1 }}>{t(`settings.sync.fields.${key}` as 'settings.sync.fields.name')}</AppText>
            <AppText variant="footnote" weight={mine !== theirs ? 'semibold' : 'regular'} style={{ flex: 1 }}>{mine}</AppText>
            <AppText variant="footnote" weight={mine !== theirs ? 'semibold' : 'regular'} style={{ flex: 1 }}>{theirs}</AppText>
          </View>
        );
      })}
      {server.isError ? <InlineError error={server.error} /> : null}
      <InlineError error={error} />
    </AppBottomSheet>
  );
}

/** Readable field values for the comparison: translated statuses and priorities, formatted dates. */
function describe(type: SyncIssue['entityType'], view: unknown, t: TFunction): Record<string, string> {
  if (!view || typeof view !== 'object') return {};
  const record = view as Record<string, unknown>;
  if (type === 'TimeEntry') {
    const activity = (record.activity ?? {}) as Record<string, unknown>;
    return {
      description: String(activity.description ?? ''), startedAt: formatDateTime(String(record.startedAt)), endedAt: formatDateTime(String(record.endedAt)),
      version: String(record.version ?? ''),
    };
  }
  const data = (record.data ?? {}) as Record<string, unknown>;
  const result: Record<string, string> = {};
  for (const key of ['name', 'title', 'date', 'startDate', 'status', 'priority', 'dueDate', 'description']) {
    const value = data[key];
    if (value === undefined || value === null || value === '') continue;
    if (key === 'status') result[key] = type === 'Project' ? t(`projects.statuses.${String(value)}` as 'projects.statuses.Active') : t(`tasks.statuses.${String(value)}` as 'tasks.statuses.Pending');
    else if (key === 'priority') result[key] = t(`priorities.${String(value)}` as 'priorities.Normal');
    else if ((key === 'date' || key === 'startDate' || key === 'dueDate') && /^\d{4}-\d{2}-\d{2}/.test(String(value))) result[key] = formatDate(`${String(value).slice(0, 10)}T00:00:00`, 'medium');
    else result[key] = String(value);
  }
  result.version = String(record.version ?? '');
  return result;
}
