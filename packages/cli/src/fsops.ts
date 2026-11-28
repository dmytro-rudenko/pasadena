import { chmodSync, lstatSync, mkdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { ParseError } from './types.js';

export function readOptional(path: string): string | null {
  try {
    return readFileSync(path, 'utf8');
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw e;
  }
}

// Writes through a symlinked target to the file it points at, keeps an existing
// file's mode, and creates the temp file exclusively so a symlink planted at
// <path>.pasadena.tmp is removed rather than followed.
export function writeAtomic(path: string, content: string): void {
  const target = realTarget(path);
  mkdirSync(dirname(target), { recursive: true });
  const tmp = `${target}.pasadena.tmp`;
  rmSync(tmp, { force: true });
  writeFileSync(tmp, content, { flag: 'wx' });
  const mode = existingMode(target);
  if (mode !== null) chmodSync(tmp, mode);
  renameSync(tmp, target);
}

function realTarget(path: string): string {
  try {
    return lstatSync(path).isSymbolicLink() ? realpathSync(path) : path;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return path;
    throw e;
  }
}

function existingMode(path: string): number | null {
  try {
    return statSync(path).mode & 0o7777;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw e;
  }
}

export function removeIfExists(path: string): void {
  rmSync(path, { force: true });
}

export function parseJsonObject(text: string | null, path: string): Record<string, unknown> {
  const body = text === null ? '' : text.replace(/^\uFEFF/, '');
  if (body.trim() === '') return {};
  let value: unknown;
  try {
    value = JSON.parse(body);
  } catch (e) {
    throw new ParseError(`cannot parse ${path}: ${(e as Error).message}`);
  }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new ParseError(`cannot parse ${path}: expected a JSON object`);
  }
  return value as Record<string, unknown>;
}

export function stringifyJson(obj: unknown): string {
  return JSON.stringify(obj, null, 2) + '\n';
}

const EOL = /\r?\n?$/;

// Lines keep their own terminators, so joining them gives the text back.
function splitLines(text: string): string[] {
  return text === '' ? [] : text.split(/(?<=\n)/);
}

function bare(line: string): string {
  return line.replace(EOL, '');
}

// Removes every begin…end block (whole lines, inclusive; markers match with or
// without a trailing CR). A block at the end of the text also takes the blank
// separator line before it, and, when the block has no final line terminator,
// the terminator of the line before that, so that insert followed by remove
// restores the original text byte for byte.
function withoutBlocks(text: string, begin: string, end: string): string {
  let lines = splitLines(text);
  for (let b = findBlock(lines, begin, end); b !== null; b = findBlock(lines, begin, end)) {
    const [i, j] = b;
    const head = lines.slice(0, i);
    const tail = lines.slice(j + 1);
    lines = (tail.length === 0 ? headBeforeLastBlock(head, lines[j]) : head).concat(tail);
  }
  return lines.join('');
}

// The line indexes of the first complete begin…end block, or null.
function findBlock(lines: string[], begin: string, end: string): [number, number] | null {
  const i = lines.findIndex((l) => bare(l) === begin);
  if (i === -1) return null;
  const j = lines.findIndex((l, k) => k > i && bare(l) === end);
  return j === -1 ? null : [i, j];
}

// The lines before a block that ends the text, without the blank separator line,
// and without the last line's terminator when the block's end line has none.
function headBeforeLastBlock(head: string[], endLine: string): string[] {
  let out = head;
  if (out.length > 0 && bare(out[out.length - 1]) === '') out = out.slice(0, -1);
  if (!endLine.endsWith('\n') && out.length > 0) {
    out = out.slice(0, -1).concat(out[out.length - 1].replace(/\r?\n$/, ''));
  }
  return out;
}

export function replaceBlock(text: string | null, begin: string, end: string, block: string | null): string {
  const rest = withoutBlocks(text ?? '', begin, end);
  if (block === null) return rest;
  const nl = /\r?\n/.exec(rest)?.[0] ?? '\n';
  const body = [begin, ...block.split(/\r?\n/), end].join(nl);
  if (rest === '') return body + nl;
  // The block ends with a line terminator only when the text before it does.
  return rest.endsWith('\n') ? `${rest}${nl}${body}${nl}` : `${rest}${nl}${nl}${body}`;
}
