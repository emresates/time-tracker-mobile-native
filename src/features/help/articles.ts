// Help center content. Long texts live per language in ./content instead of the i18n resources: they are only read
// on the help screens and would make the typed translation keys much heavier.
import {
  BarChart3, Bell, CalendarDays, CalendarSync, CircleHelp, Clock, FolderKanban, LayoutDashboard, LayoutGrid, LayoutTemplate, Play, RefreshCw, Smartphone,
  ShieldCheck, Tags, Timer, type LucideIcon,
} from 'lucide-react-native';
import { helpEn } from './content/en';
import { helpTr } from './content/tr';
import type { HelpArticleId, HelpContent } from './helpModel';

export * from './helpModel';

export const helpIcons: Record<HelpArticleId, LucideIcon> = {
  overview: LayoutDashboard, today: LayoutGrid, timer: Play, manual: Clock, pomodoro: Timer, planner: CalendarDays,
  recurring: CalendarSync, dayTemplates: LayoutTemplate, projects: FolderKanban, categories: Tags, insights: BarChart3, notifications: Bell, widgets: Smartphone,
  sync: RefreshCw, account: ShieldCheck, faq: CircleHelp,
};

export const helpContent = (language: string): HelpContent => (language.startsWith('tr') ? helpTr : helpEn);
