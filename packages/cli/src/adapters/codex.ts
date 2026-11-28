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

// Scanner state carried from line to line: the delimiter of the open multi-line
// string, if any, and the nesting depth of arrays and inline tables.
interface Scan { open: string | null; depth: number }

// Inside a multi-line string: the index after the character or escape at i,
// closing the string at its delimiter.
function stepInString(line: string, i: number, s: Scan): number {
  if (s.open === '"""' && line[i] === '\\') return i + 2;
  if (!line.startsWith(s.open!, i)) return i + 1;
  s.open = null;
  return i + 3;
}

// The index after the single-line string that starts at i.
function skipString(line: string, i: number): number {
  const q = line[i];
  let k = i + 1;
  while (k < line.length && line[k] !== q) k += q === '"' && line[k] === '\\' ? 2 : 1;
  return k + 1;
}

function nest(ch: string, depth: number): number {
  if (ch === '[' || ch === '{') return depth + 1;
  if (ch === ']' || ch === '}') return Math.max(0, depth - 1);
  return depth;
}

// Outside any string: the index after the token at i; a comment ends the line.
function stepOutside(line: string, i: number, s: Scan): number {
  const ch = line[i];
  if (ch === '#') return line.length;
  const three = line.slice(i, i + 3);
  if (three === '"""' || three === "'''") {
    s.open = three;
    return i + 3;
  }
  if (ch === '"' || ch === "'") return skipString(line, i);
  s.depth = nest(ch, s.depth);
  return i + 1;
}

function scanLine(line: string, s: Scan): void {
  let i = 0;
  while (i < line.length) i = s.open === null ? stepOutside(line, i, s) : stepInString(line, i, s);
}

// The lines of `text` that start a statement: not inside a multi-line string
// ("""…""" or '''…''') and not inside a multi-line array or inline table.
function statementLines(text: string): string[] {
  const kept: string[] = [];
  const s: Scan = { open: null, depth: 0 };
  for (const line of text.split('\n')) {
    if (s.open === null && s.depth === 0) kept.push(line);
    scanLine(line, s);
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
