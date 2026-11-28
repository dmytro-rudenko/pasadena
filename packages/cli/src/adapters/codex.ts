import { ParseError, type Adapter } from '../types.js';
import { HOOKS, hookCommand, type HookSpec } from '../hooks.js';
import { replaceBlock } from '../fsops.js';

const BEGIN = '# >>> pasadena >>>';
const END = '# <<< pasadena <<<';

// Codex has no StopFailure event; SessionEnd keeps only the exit item, without a matcher.
function toCodex(h: HookSpec): HookSpec | null {
  if (h.event === 'StopFailure') return null;
  if (h.event === 'SessionEnd') return h.args === 'session-end exit' ? { ...h, matcher: undefined } : null;
  if (h.event === 'PostToolUse') return { ...h, matcher: undefined };
  return h;
}

function tomlString(s: string): string {
  return `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

function table(h: HookSpec, scripts: string): string {
  return [
    `[[hooks.${h.event}]]`,
    ...(h.matcher ? [`matcher = ${tomlString(h.matcher)}`] : []),
    `[[hooks.${h.event}.hooks]]`,
    'type = "command"',
    `command = ${tomlString(hookCommand('codex', scripts, h))}`,
    `timeout = ${h.timeout}`,
  ].join('\n');
}

export const codex: Adapter = {
  platform: 'codex',

  renderConfig(existing, scripts) {
    const foreign = replaceBlock(existing, BEGIN, END, null);
    if (/^\s*hooks\s*=/m.test(foreign) || /^\s*\[hooks\]\s*$/m.test(foreign)) {
      throw new ParseError(
        'cannot parse <config.toml>: hooks is defined inline; move it to [[hooks.<Event>]] tables',
      );
    }
    const tables = HOOKS.map(toCodex)
      .filter((h): h is HookSpec => h !== null)
      .map((h) => table(h, scripts));
    return replaceBlock(existing, BEGIN, END, tables.join('\n\n'));
  },

  removeConfig(existing) {
    const rest = replaceBlock(existing, BEGIN, END, null);
    return rest.trim() === '' ? null : rest;
  },

  renderCommands() {
    return [];
  },
};
