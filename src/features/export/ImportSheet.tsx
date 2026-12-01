import { useQueryClient } from '@tanstack/react-query';
import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import { FileUp } from 'lucide-react-native';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Platform, View } from 'react-native';
import { AppBottomSheet, AppButton, AppListGroup, AppListItem, AppProgressBar, AppText, InlineError } from '@/components/ui';
import { errorMessage } from '@/utils/errors';
import { formatDateTime, formatNumber } from '@/utils/format';
import { haptics } from '@/utils/haptics';
import {
  ImportFileError, importBackup, importKinds, parseBackup, summarizeBackup, type Backup, type ImportFileErrorCode, type ImportResult,
} from './importer';
import { csvToBackup, type CsvBackup, type CsvFile } from './csvImport';
import { deletePickedCopy } from './files';

/** Files are read whole into memory and parsed on the JS thread; exports of years of data stay well below this. */
const maxBytes = 20 * 1024 * 1024;

/** Where the backup came from: one JSON export, or CSV files (with the collection each was recognised as). */
type Source = { kind: 'json' } | { kind: 'csv'; files: CsvBackup['files']; ignored: string[] };

type State =
  | { step: 'idle' }
  | { step: 'preview'; backup: Backup; source: Source }
  | { step: 'running'; backup: Backup; source: Source; progress: number }
  | { step: 'done'; result: ImportResult };

const isJson = (name: string, text: string) => /\.json$/i.test(name) || text.trimStart().startsWith('{');

/**
 * "Import" in Data & sync: pick a JSON export or one or more CSV files, preview what is in them, import with progress,
 * show the outcome.
 */
export function ImportSection() {
  const { t } = useTranslation();
  const client = useQueryClient();
  const [state, setState] = useState<State>({ step: 'idle' });
  const [error, setError] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const signal = useRef<{ cancelled: boolean } | null>(null);

  const fileError = (code: ImportFileErrorCode | 'too_large' | 'unreadable' | 'mixed') => t(`settings.sync.importErrors.${code}`);

  const pick = async () => {
    setError(null);
    setPicking(true);
    try {
      const picked = await DocumentPicker.getDocumentAsync({
        // Android labels .json/.csv files inconsistently (octet-stream, vnd.ms-excel…); the content is checked after reading.
        type: Platform.OS === 'ios'
          ? ['public.json', 'public.comma-separated-values-text', 'public.plain-text']
          : ['application/json', 'text/*', 'application/vnd.ms-excel', 'application/octet-stream'],
        copyToCacheDirectory: true, multiple: true,
      });
      if (picked.canceled || !picked.assets.length) return;
      const files: CsvFile[] = [];
      try {
        // The picker does not always report a size, so it is read from the copied file; an unknown size is refused.
        const sizes = picked.assets.map(asset => asset.size ?? new File(asset.uri).size);
        if (sizes.some(size => typeof size !== 'number' || !Number.isFinite(size))) { setError(fileError('unreadable')); return; }
        if (sizes.reduce((sum, size) => sum + size, 0) > maxBytes) { setError(fileError('too_large')); return; }
        for (const asset of picked.assets) files.push({ name: asset.name, text: await new File(asset.uri).text() });
      } catch { setError(fileError('unreadable')); return; } finally {
        // The cache copies are plain text outside the encrypted database: drop them once read.
        for (const asset of picked.assets) deletePickedCopy(asset.uri);
      }
      const json = files.filter(file => isJson(file.name, file.text));
      if (json.length && files.length > 1) { setError(fileError('mixed')); return; }
      if (json.length) setState({ step: 'preview', backup: parseBackup(json[0].text), source: { kind: 'json' } });
      else {
        const { backup, files: recognized, ignored } = csvToBackup(files);
        setState({ step: 'preview', backup, source: { kind: 'csv', files: recognized, ignored } });
      }
    } catch (err) {
      setError(err instanceof ImportFileError ? fileError(err.code) : errorMessage(err, t));
    } finally {
      setPicking(false);
    }
  };

  const run = async (backup: Backup, source: Source) => {
    const current = { cancelled: false };
    signal.current = current;
    setState({ step: 'running', backup, source, progress: 0 });
    try {
      const result = await importBackup(backup, {
        signal: current, onProgress: progress => setState(prev => prev.step === 'running' ? { ...prev, progress } : prev),
      });
      if (!result.cancelled) haptics.success();
      setState({ step: 'done', result });
    } catch (err) {
      setState({ step: 'preview', backup, source });
      setError(errorMessage(err, t));
    } finally {
      signal.current = null;
      void client.invalidateQueries();
    }
  };

  const close = () => {
    if (state.step === 'running') return; // Cancel first; closing mid-import would hide its progress.
    setState({ step: 'idle' });
    setError(null);
  };

  return (
    <>
      <AppText variant="footnote" tone="secondary">{t('settings.sync.importHint')}</AppText>
      <AppButton label={t('settings.sync.importAction')} icon={FileUp} variant="secondary" loading={picking} onPress={() => void pick()} />
      {state.step === 'idle' ? <InlineError error={error} /> : null}

      <AppBottomSheet visible={state.step !== 'idle'} onClose={close}
        title={state.step === 'done' && !state.result.cancelled ? t('settings.sync.importDone') : t('settings.sync.importTitle')}
        footer={<Footer state={state} onStart={(backup, source) => void run(backup, source)} onCancel={() => { if (signal.current) signal.current.cancelled = true; }} onClose={close} />}>
        {state.step === 'preview' || state.step === 'running' ? (
          <>
            {state.backup.exportedAt ? (
              <AppText variant="subhead" tone="secondary">{t('settings.sync.importFrom', { date: formatDateTime(state.backup.exportedAt) })}</AppText>
            ) : null}
            {state.source.kind === 'csv' ? (
              <AppListGroup header={t('settings.sync.importFiles')}>
                {state.source.files.map(file => (
                  <AppListItem key={file.name} title={file.name} titleLines={2} subtitle={t(`settings.sync.importKinds.${file.kind}`)} value={formatNumber(file.rows)} />
                ))}
                {state.source.ignored.map(name => (
                  <AppListItem key={name} title={name} titleLines={2} subtitle={t('settings.sync.importIgnored')} />
                ))}
              </AppListGroup>
            ) : (
              <AppListGroup header={t('settings.sync.importContents')}>
                {importKinds.filter(kind => summarizeBackup(state.backup)[kind] > 0).map(kind => (
                  <AppListItem key={kind} title={t(`settings.sync.importKinds.${kind}`)} value={formatNumber(summarizeBackup(state.backup)[kind])} />
                ))}
              </AppListGroup>
            )}
            <AppText variant="footnote" tone="secondary">{t('settings.sync.importNotes')}</AppText>
            {state.source.kind === 'csv' ? <AppText variant="footnote" tone="secondary">{t('settings.sync.importCsvNote')}</AppText> : null}
            {state.step === 'running' ? <AppProgressBar progress={state.progress} label={t('settings.sync.importing')} /> : null}
            {error ? <AppText variant="footnote" tone="error">{error}</AppText> : null}
          </>
        ) : null}
        {state.step === 'done' ? <ResultView result={state.result} /> : null}
      </AppBottomSheet>
    </>
  );
}

function Footer({ state, onStart, onCancel, onClose }: {
  state: State; onStart: (backup: Backup, source: Source) => void; onCancel: () => void; onClose: () => void;
}) {
  const { t } = useTranslation();
  if (state.step === 'preview') {
    return (
      <View style={{ flexDirection: 'row', gap: 12 }}>
        <AppButton label={t('common.cancel')} variant="secondary" style={{ flex: 1 }} onPress={onClose} />
        <AppButton label={t('settings.sync.importStart')} style={{ flex: 1 }} onPress={() => onStart(state.backup, state.source)} />
      </View>
    );
  }
  if (state.step === 'running') return <AppButton label={t('common.cancel')} variant="secondary" fullWidth onPress={onCancel} />;
  return <AppButton label={t('common.done')} fullWidth onPress={onClose} />;
}

function ResultView({ result }: { result: ImportResult }) {
  const { t } = useTranslation();
  const shown = importKinds.filter(kind => result.added[kind] || result.existing[kind] || result.invalid[kind]);
  const anyInvalid = shown.some(kind => result.invalid[kind] > 0);
  return (
    <>
      {result.cancelled ? <AppText variant="subhead" tone="secondary">{t('settings.sync.importCancelled')}</AppText> : null}
      <AppListGroup footer={anyInvalid ? t('settings.sync.importInvalidHint') : undefined}>
        {shown.map(kind => (
          <AppListItem key={kind} title={t(`settings.sync.importKinds.${kind}`)} titleLines={2}
            subtitle={[
              result.added[kind] ? t('settings.sync.importAdded', { count: result.added[kind] }) : null,
              result.existing[kind] ? t('settings.sync.importExisting', { count: result.existing[kind] }) : null,
              result.invalid[kind] ? t('settings.sync.importInvalid', { count: result.invalid[kind] }) : null,
            ].filter(Boolean).join(' · ')} />
        ))}
      </AppListGroup>
    </>
  );
}
