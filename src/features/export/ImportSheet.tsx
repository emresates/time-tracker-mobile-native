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

const maxBytes = 50 * 1024 * 1024;

type State =
  | { step: 'idle' }
  | { step: 'preview'; backup: Backup }
  | { step: 'running'; backup: Backup; progress: number }
  | { step: 'done'; result: ImportResult };

/** "Import" in Data & sync: pick a JSON export, preview what is in it, import it with progress, show the outcome. */
export function ImportSection() {
  const { t } = useTranslation();
  const client = useQueryClient();
  const [state, setState] = useState<State>({ step: 'idle' });
  const [error, setError] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const signal = useRef<{ cancelled: boolean } | null>(null);

  const fileError = (code: ImportFileErrorCode | 'too_large' | 'unreadable') => t(`settings.sync.importErrors.${code}`);

  const pick = async () => {
    setError(null);
    setPicking(true);
    try {
      const picked = await DocumentPicker.getDocumentAsync({
        // Android often labels .json files as octet-stream; the content is checked after reading either way.
        type: Platform.OS === 'ios' ? ['public.json', 'public.plain-text'] : ['application/json', 'text/plain', 'application/octet-stream'],
        copyToCacheDirectory: true, multiple: false,
      });
      if (picked.canceled || !picked.assets[0]) return;
      const asset = picked.assets[0];
      if ((asset.size ?? 0) > maxBytes) { setError(fileError('too_large')); return; }
      let text: string;
      try { text = await new File(asset.uri).text(); } catch { setError(fileError('unreadable')); return; }
      setState({ step: 'preview', backup: parseBackup(text) });
    } catch (err) {
      setError(err instanceof ImportFileError ? fileError(err.code) : errorMessage(err, t));
    } finally {
      setPicking(false);
    }
  };

  const run = async (backup: Backup) => {
    const current = { cancelled: false };
    signal.current = current;
    setState({ step: 'running', backup, progress: 0 });
    try {
      const result = await importBackup(backup, {
        signal: current, onProgress: progress => setState(prev => prev.step === 'running' ? { ...prev, progress } : prev),
      });
      if (!result.cancelled) haptics.success();
      setState({ step: 'done', result });
    } catch (err) {
      setState({ step: 'preview', backup });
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
        footer={<Footer state={state} onStart={backup => void run(backup)} onCancel={() => { if (signal.current) signal.current.cancelled = true; }} onClose={close} />}>
        {state.step === 'preview' || state.step === 'running' ? (
          <>
            {state.backup.exportedAt ? (
              <AppText variant="subhead" tone="secondary">{t('settings.sync.importFrom', { date: formatDateTime(state.backup.exportedAt) })}</AppText>
            ) : null}
            <AppListGroup header={t('settings.sync.importContents')}>
              {importKinds.filter(kind => summarizeBackup(state.backup)[kind] > 0).map(kind => (
                <AppListItem key={kind} title={t(`settings.sync.importKinds.${kind}`)} value={formatNumber(summarizeBackup(state.backup)[kind])} />
              ))}
            </AppListGroup>
            <AppText variant="footnote" tone="secondary">{t('settings.sync.importNotes')}</AppText>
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
  state: State; onStart: (backup: Backup) => void; onCancel: () => void; onClose: () => void;
}) {
  const { t } = useTranslation();
  if (state.step === 'preview') {
    return (
      <View style={{ flexDirection: 'row', gap: 12 }}>
        <AppButton label={t('common.cancel')} variant="secondary" style={{ flex: 1 }} onPress={onClose} />
        <AppButton label={t('settings.sync.importStart')} style={{ flex: 1 }} onPress={() => onStart(state.backup)} />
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
