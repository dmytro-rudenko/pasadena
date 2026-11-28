import { PLATFORMS, type Platform } from './types.js';

export type OurEvent = 'SessionStart' | 'UserPromptSubmit' | 'SubagentStart' | 'PostToolUse' | 'SessionEnd' | 'StopFailure';

export interface HookSpec { event: OurEvent; matcher?: string; script: string; args: string; timeout: number; async?: boolean }

// Mirrors hooks/claude-hooks.json, in its order.
export const HOOKS: HookSpec[] = [
  { event: 'SessionStart', matcher: 'startup|resume|clear|compact|fork', script: 'journal.sh', args: 'session-start', timeout: 10 },
  { event: 'SessionStart', matcher: 'startup|resume|clear|compact|fork', script: 'reuse.sh', args: 'session-start', timeout: 10 },
  { event: 'SessionStart', matcher: 'startup', script: 'sync.sh', args: 'session-start', timeout: 30 },
  { event: 'SubagentStart', script: 'reuse.sh', args: 'subagent-start', timeout: 10 },
  { event: 'UserPromptSubmit', script: 'nudge.sh', args: '', timeout: 5 },
  { event: 'PostToolUse', matcher: 'Bash|mcp__.*git', script: 'journal.sh', args: 'commit', timeout: 10, async: true },
  { event: 'SessionEnd', matcher: 'clear', script: 'journal.sh', args: 'session-end clear', timeout: 5 },
  { event: 'SessionEnd', matcher: 'logout|prompt_input_exit|other', script: 'journal.sh', args: 'session-end exit', timeout: 5 },
  { event: 'StopFailure', matcher: 'rate_limit|max_output_tokens|server_error|overloaded', script: 'journal.sh', args: 'stop-failure', timeout: 5, async: true },
];

const MARKER = 'PASADENA_PLATFORM=';

export function hookCommand(p: Platform, scripts: string, h: Pick<HookSpec, 'script' | 'args'>): string {
  return `${MARKER}${p} bash "${scripts}/hooks/${h.script}"` + (h.args ? ` ${h.args}` : '');
}

export function isOurs(command: unknown): boolean {
  return typeof command === 'string' && command.startsWith(MARKER);
}

const ALIASES: Record<string, Platform> = { 'claude-code': 'claude', 'gemini-cli': 'gemini' };

export function parseAlias(s: string): Platform[] | null {
  const out: Platform[] = [];
  for (const raw of s.split(',')) {
    const name = raw.trim();
    const found: Platform[] | null =
      name === 'all' ? PLATFORMS
      : (PLATFORMS as string[]).includes(name) ? [name as Platform]
      : Object.hasOwn(ALIASES, name) ? [ALIASES[name]]
      : null;
    if (!found) return null;
    for (const p of found) if (!out.includes(p)) out.push(p);
  }
  return out;
}
