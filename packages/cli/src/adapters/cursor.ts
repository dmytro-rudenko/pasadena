import { parseJsonObject, stringifyJson } from '../fsops.js';
import { hookCommand, isOurs } from '../hooks.js';
import { ParseError, type Adapter, type OutFile } from '../types.js';
import { renderMarkdownCommand } from './claude.js';

const CONFIG = '<hooks.json>';

// Cursor's stdin has no `source`, so sync.sh is dropped; `stop` is not mapped.
const MAPPED: { event: string; script: string; args: string }[] = [
  { event: 'sessionStart', script: 'journal.sh', args: 'session-start' },
  { event: 'sessionStart', script: 'reuse.sh', args: 'session-start' },
  { event: 'afterShellExecution', script: 'journal.sh', args: 'commit' },
];

type Hooks = Record<string, unknown[]>;

// The `hooks` object, every value of which is an array; anything else is a ParseError so no user data is overwritten.
function hooksOf(o: Record<string, unknown>): Hooks | undefined {
  const h = o.hooks;
  if (h === undefined) return undefined;
  if (h === null || typeof h !== 'object' || Array.isArray(h)) {
    throw new ParseError(`cannot parse ${CONFIG}: "hooks" is not an object`);
  }
  for (const [event, list] of Object.entries(h)) {
    if (!Array.isArray(list)) throw new ParseError(`cannot parse ${CONFIG}: "hooks.${event}" is not an array`);
  }
  return h as Hooks;
}

// Drops our entries from every event array; an array that our removal empties is dropped too. Returns how many were removed.
function withoutOurs(hooks: Hooks): number {
  let removed = 0;
  for (const [event, list] of Object.entries(hooks)) {
    const kept = list.filter((e) => !isOurs((e as { command?: unknown } | null)?.command));
    if (kept.length === list.length) continue;
    removed += list.length - kept.length;
    if (kept.length === 0) delete hooks[event];
    else hooks[event] = kept;
  }
  return removed;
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
      hooks[m.event] = [...(hooks[m.event] ?? []), { command: hookCommand('cursor', scripts, m) }];
    }
    return stringifyJson(o);
  },

  removeConfig(existing) {
    if (existing === null) return null;
    const o = parseJsonObject(existing, CONFIG);
    const hooks = hooksOf(o);
    if (!hooks || withoutOurs(hooks) === 0) return existing;
    if (Object.keys(hooks).length === 0) delete o.hooks;
    const keys = Object.keys(o);
    if (keys.length === 0 || (keys.length === 1 && keys[0] === 'version' && o.version === 1)) return null;
    return stringifyJson(o);
  },

  renderCommands(cmds): OutFile[] {
    return cmds.map((c) => ({ path: `${c.name}.md`, content: renderMarkdownCommand(c, { argumentHint: true }) }));
  },
};
