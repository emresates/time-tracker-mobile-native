// Siri / Shortcuts / Control Center commands (queued by the iOS intents, see plugins/shortcuts). Pure: Node tests.
import type { Activity } from '@/services/api/contracts';

export type ShortcutAction = 'start' | 'stop' | 'toggle';
export type ShortcutCommand = { id: string; action: ShortcutAction; at: number; projectId: string | null };

/** Commands older than this are dropped (e.g. queued while signed out): acting on them later would surprise. */
export const COMMAND_MAX_AGE_MS = 5 * 60_000;

export function parseCommands(json: string, now: number): ShortcutCommand[] {
  let raw: unknown;
  try { raw = JSON.parse(json); } catch { return []; }
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const commands: ShortcutCommand[] = [];
  for (const item of raw as Record<string, unknown>[]) {
    if (!item || typeof item.id !== 'string' || seen.has(item.id)) continue;
    if (item.action !== 'start' && item.action !== 'stop' && item.action !== 'toggle') continue;
    if (typeof item.at !== 'number' || now - item.at > COMMAND_MAX_AGE_MS || item.at - now > 60_000) continue;
    seen.add(item.id);
    commands.push({ id: item.id, action: item.action, at: item.at, projectId: typeof item.projectId === 'string' ? item.projectId : null });
  }
  return commands.sort((a, b) => a.at - b.at);
}

export type CommandContext = {
  running: boolean;
  runningProjectId: string | null;
  /** Projects that can be started, with their category. */
  projects: Map<string, { categoryId: string | null }>;
  /** Activity of the latest entry: what "start" continues when no project is named. */
  lastActivity: Activity | null;
};

export type CommandPlan =
  | { kind: 'stop' }
  /** `replace`: a timer runs and is stopped first (an explicit "start X" switches to X). */
  | { kind: 'start'; activity: Activity; replace: boolean }
  /** Nothing to start with (no history, unknown project): open the timer screen to choose. */
  | { kind: 'choose' }
  | { kind: 'alreadyRunning' }
  | { kind: 'notRunning' };

export function planCommand(command: ShortcutCommand, context: CommandContext): CommandPlan {
  const continueLast = (): CommandPlan => context.lastActivity
    ? { kind: 'start', activity: { ...context.lastActivity }, replace: false } : { kind: 'choose' };
  if (command.action === 'stop') return context.running ? { kind: 'stop' } : { kind: 'notRunning' };
  if (command.action === 'toggle') return context.running ? { kind: 'stop' } : continueLast();
  if (!command.projectId) return context.running ? { kind: 'alreadyRunning' } : continueLast();
  const project = context.projects.get(command.projectId);
  if (!project) return { kind: 'choose' };
  if (context.running && context.runningProjectId === command.projectId) return { kind: 'alreadyRunning' };
  return { kind: 'start', activity: { projectId: command.projectId, categoryId: project.categoryId }, replace: context.running };
}
