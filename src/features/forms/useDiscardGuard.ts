import { usePreventRemove } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { confirmAction } from '@/components/ui';

/**
 * Asks "Discard changes?" when a form with unsaved changes is closed: back button, close button, or swiping the
 * modal down. Call `allowLeave()` right before navigating away after a successful save or delete.
 */
export function useDiscardGuard(dirty: boolean) {
  const { t } = useTranslation();
  const [leaving, setLeaving] = useState(false);
  const leavingRef = useRef(false);
  const disable = usePreventRemove(dirty && !leaving, ({ repeat }) => {
    if (leavingRef.current) { repeat(); return; }
    confirmAction({
      title: t('forms.discardTitle'), message: t('forms.discardBody'),
      confirmLabel: t('forms.discard'), cancelLabel: t('forms.keepEditing'),
      onConfirm: () => { leavingRef.current = true; setLeaving(true); repeat(); },
    });
  });
  const allowLeave = useCallback(() => {
    leavingRef.current = true;
    setLeaving(true);
    disable();
  }, [disable]);
  return { allowLeave };
}
