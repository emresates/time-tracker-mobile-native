import { createElement } from 'react';
import { entityIcons } from './icons';

/** Renders a stored icon identifier; unknown names fall back to the folder icon. */
export function EntityIcon({ name, size = 18, color }: { name: string | null | undefined; size?: number; color: string }) {
  return createElement(entityIcons[name ?? ''] ?? entityIcons.folder, { size, color });
}
