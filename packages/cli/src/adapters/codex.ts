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

// The lines of `text` that start a statement: not inside a multi-line string
// ("""…""" or '''…''') and not inside a multi-line array or inline table.
function statementLines(text: string): string[] {
  const kept: string[] = [];
  let open: string | null = null;
  let depth = 0;
  for (const line of text.split('\n')) {
    if (open === null && depth === 0) kept.push(line);
    let i = 0;
    while (i < line.length) {
      const ch = line[i];
      if (open !== null) {
        if (open === '"""' && ch === '\\') i += 2;
        else if (line.startsWith(open, i)) {
          open = null;
          i += 3;
        } else i++;
      } else if (ch === '#') {
        break;
      } else if (line.startsWith('"""', i) || line.startsWith("'''", i)) {
        open = line.slice(i, i + 3);
        i += 3;
      } else if (ch === '"' || ch === "'") {
        // single-line string: skip to its closing quote
        i++;
        while (i < line.length && line[i] !== ch) i += ch === '"' && line[i] === '\\' ? 2 : 1;
        i++;
      } else {
        if (ch === '[' || ch === '{') depth++;
        else if (ch === ']' || ch === '}') depth = Math.max(0, depth - 1);
        i++;
      }
    }
  }
  return kept;
}

const KEY = `(?:hooks|"hooks"|'hooks')`;
// A single-bracket table [hooks] or [hooks.<x>], a trailing comment allowed ([[hooks.<Event>]] does not match).
const HOOKS_TABLE = new RegExp(`^\\s*\\[\\s*${KEY}\\s*(?:\\.[^\\]]*)?\\]\\s*(?:#.*)?$`);
// A key line whose key is hooks or starts with hooks. (bare or quoted).
const HOOKS_KEY = new RegExp(`^\\s*${KEY}\\s*(?:\\.[^=]*)?=`);
const ANY_TABLE = /^\s*\[/;

// Does the foreign text already define `hooks`: as a [hooks] / [hooks.<x>] table, or as a
// root-level key (before any table header)? A `hooks` key under another table, such as
// [features], is a different setting and is left alone.
function definesHooks(foreign: string): boolean {
  let inTable = false;
  for (const line of statementLines(foreign)) {
    if (HOOKS_TABLE.test(line)) return true;
    if (ANY_TABLE.test(line)) inTable = true;
    else if (!inTable && HOOKS_KEY.test(line)) return true;
  }
  return false;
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
    if (definesHooks(foreign)) {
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
