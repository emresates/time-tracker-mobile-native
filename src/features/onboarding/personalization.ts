import type { ParseKeys } from 'i18next';
import { entityColors } from '@/theme/tokens';

export const purposes = ['productivity', 'work', 'study', 'fitness', 'health', 'personal', 'finance', 'habits', 'everything'] as const;
export type Purpose = (typeof purposes)[number];

export type StarterCategory = { key: string; icon: string };

/** Rule-based suggestions: each purpose maps to a fixed set of starter categories. No inference, no AI. */
const rules: Record<Exclude<Purpose, 'everything'>, StarterCategory[]> = {
  productivity: [{ key: 'deepWork', icon: 'rocket' }, { key: 'admin', icon: 'folder' }],
  work: [{ key: 'work', icon: 'briefcase' }, { key: 'meetings', icon: 'users' }],
  study: [{ key: 'study', icon: 'graduation' }, { key: 'reading', icon: 'book' }],
  fitness: [{ key: 'workout', icon: 'dumbbell' }],
  health: [{ key: 'health', icon: 'heart' }],
  personal: [{ key: 'learning', icon: 'sprout' }, { key: 'hobbies', icon: 'music' }],
  finance: [{ key: 'finance', icon: 'wallet' }],
  habits: [{ key: 'routines', icon: 'home' }],
};

export function suggestCategories(selected: Purpose[]) {
  const keys = selected.includes('everything') ? (Object.keys(rules) as (keyof typeof rules)[]) : selected.filter((p): p is keyof typeof rules => p !== 'everything');
  const seen = new Set<string>();
  const result: (StarterCategory & { color: string; labelKey: ParseKeys })[] = [];
  for (const purpose of keys) {
    for (const category of rules[purpose]) {
      if (seen.has(category.key)) continue;
      seen.add(category.key);
      result.push({ ...category, color: entityColors[result.length % entityColors.length], labelKey: `onboarding.categories.${category.key}` as ParseKeys });
    }
  }
  return result;
}
