import { parseJsonObject, stringifyJson } from '../fsops.js';
import { hookCommand, isOurs } from '../hooks.js';
import { ParseError, type Adapter, type CommandSrc, type OutFile } from '../types.js';

const CONFIG = '<hooks.json>';

// Cursor's stdin has no `source`, so sync.sh is dropped; `stop` is not mapped.
const MAPPED: { event: string; script: string; args: string }[] = [
  { event: 'sessionStart', script: 'journal.sh', args: 'session-start' },
  { event: 'sessionStart', script: 'reuse.sh', args: 'session-start' },
  { event: 'afterShellExecution', script: 'journal.sh', args: 'commit' },
];

type Hooks = Record<string, unknown>;

function hooksOf(o: Record<string, unknown>): Hooks | undefined {
  const h = o.hooks;
  if (h === undefined) return undefined;
  if (h === null || typeof h !== 'object' || Array.isArray(h)) {
    throw new ParseError(`cannot parse ${CONFIG}: "hooks" is not an object`);
  }
  return h as Hooks;
}

// Drops our entries from every event array; an array that our removal empties is dropped too.
function withoutOurs(hooks: Hooks): void {
  for (const [event, list] of Object.entries(hooks)) {
    if (!Array.isArray(list)) continue;
    const kept = list.filter((e) => !isOurs((e as { command?: unknown } | null)?.command));
    if (kept.length === list.length) continue;
    if (kept.length === 0) delete hooks[event];
    else hooks[event] = kept;
  }
}

function frontmatter(c: CommandSrc): string {
  const lines = [`description: ${c.description}`];
  if (c.argumentHint !== undefined) lines.push(`argument-hint: "${c.argumentHint}"`);
  return `---\n${lines.join('\n')}\n---\n`;
}

export const cursor: Adapter = {
  platform: 'cursor',

  renderConfig(existing, scripts) {
    const o = parseJsonObject(existing, CONFIG);
    if (!('version' in o)) o.version = 1;
    const hooks = hooksOf(o) ?? {};
    o.hooks = hooks;
    withoutOurs(hooks);
    for (const m of MAPPED) {
      const list = Array.isArray(hooks[m.event]) ? (hooks[m.event] as unknown[]) : [];
      hooks[m.event] = [...list, { command: hookCommand('cursor', scripts, m) }];
    }
    return stringifyJson(o);
  },

  removeConfig(existing) {
    const o = parseJsonObject(existing, CONFIG);
    const hooks = hooksOf(o);
    if (hooks) {
      withoutOurs(hooks);
      if (Object.keys(hooks).length === 0) delete o.hooks;
    }
    const keys = Object.keys(o);
    if (keys.length === 0 || (keys.length === 1 && keys[0] === 'version' && o.version === 1)) return null;
    return stringifyJson(o);
  },

  renderCommands(cmds): OutFile[] {
    return cmds.map((c) => ({ path: `${c.name}.md`, content: frontmatter(c) + c.body }));
  },
};
