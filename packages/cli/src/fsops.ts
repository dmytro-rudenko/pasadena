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
  if (text === null || text === '') return {};
  let value: unknown;
  try {
    value = JSON.parse(text);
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

// Removes every begin…end block (whole lines, inclusive). A block that sits at
// the end of the text also takes the blank separator line before it, so that
// insert followed by remove restores the original text.
function withoutBlocks(text: string, begin: string, end: string): string {
  let lines = text.split('\n');
  for (;;) {
    const i = lines.indexOf(begin);
    if (i === -1) return lines.join('\n');
    const j = lines.indexOf(end, i + 1);
    if (j === -1) return lines.join('\n');
    const tail = lines.slice(j + 1);
    const atEnd = tail.length === 0 || (tail.length === 1 && tail[0] === '');
    let head = lines.slice(0, i);
    if (atEnd && head.length > 0 && head[head.length - 1] === '') head = head.slice(0, -1);
    lines = head.concat(tail);
  }
}

export function replaceBlock(text: string | null, begin: string, end: string, block: string | null): string {
  const rest = withoutBlocks(text ?? '', begin, end);
  if (block === null) return rest;
  const ours = `${begin}\n${block}\n${end}\n`;
  if (rest === '') return ours;
  const base = rest.endsWith('\n') ? rest : `${rest}\n`;
  const separator = base === '\n' || base.endsWith('\n\n') ? '' : '\n';
  return base + separator + ours;
}
