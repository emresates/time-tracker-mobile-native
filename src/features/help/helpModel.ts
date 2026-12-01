// Help center content model and search. Pure, so Node tests cover it.

export const helpGroups = ['start', 'track', 'plan', 'organize', 'insights', 'alerts', 'account'] as const;
export type HelpGroup = (typeof helpGroups)[number];

export type HelpSection = {
  title?: string;
  body?: string;
  /** Numbered steps. */
  steps?: string[];
  /** Short hints shown as a bulleted list. */
  tips?: string[];
};

export type HelpArticle = {
  id: HelpArticleId;
  group: HelpGroup;
  title: string;
  summary: string;
  sections: HelpSection[];
  /** "Try it" button: an in-app route. */
  action?: { label: string; href: string };
  related?: HelpArticleId[];
};

export type HelpContent = { groups: Record<HelpGroup, string>; articles: HelpArticle[] };

export const helpArticleIds = [
  'overview', 'today', 'timer', 'manual', 'pomodoro', 'planner', 'recurring', 'dayTemplates', 'projects', 'categories', 'insights',
  'notifications', 'widgets', 'sync', 'account', 'faq',
] as const;
export type HelpArticleId = (typeof helpArticleIds)[number];

/** Case and accent tolerant search over titles, summaries and texts. */
export function searchArticles(articles: HelpArticle[], query: string, locale: string) {
  const normalize = (text: string) => text.toLocaleLowerCase(locale).normalize('NFD').replace(/[̀-ͯ]/g, '');
  const words = normalize(query).split(/\s+/).filter(Boolean);
  if (!words.length) return articles;
  const scored = articles.map(article => {
    const head = normalize(`${article.title} ${article.summary}`);
    const body = normalize(article.sections.flatMap(section => [section.title, section.body, ...(section.steps ?? []), ...(section.tips ?? [])]).filter(Boolean).join(' '));
    if (!words.every(word => head.includes(word) || body.includes(word))) return null;
    return { article, score: words.filter(word => head.includes(word)).length };
  }).filter(item => item !== null);
  return scored.sort((a, b) => b.score - a.score).map(item => item.article);
}
