import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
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

export function writeAtomic(path: string, content: string): void {
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.pasadena.tmp`;
  writeFileSync(tmp, content);
  renameSync(tmp, path);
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
  for (;;) {
    const i = lines.findIndex((l) => bare(l) === begin);
    if (i === -1) return lines.join('');
    const j = lines.findIndex((l, k) => k > i && bare(l) === end);
    if (j === -1) return lines.join('');
    const tail = lines.slice(j + 1);
    let head = lines.slice(0, i);
    if (tail.length === 0) {
      if (head.length > 0 && bare(head[head.length - 1]) === '') head = head.slice(0, -1);
      if (!lines[j].endsWith('\n') && head.length > 0) {
        head = head.slice(0, -1).concat(head[head.length - 1].replace(/\r?\n$/, ''));
      }
    }
    lines = head.concat(tail);
  }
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
