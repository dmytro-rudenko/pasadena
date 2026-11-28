import { readOptional, writeAtomic } from './fsops.js';
import { ParseError, PLATFORMS } from './types.js';
import type { Platform } from './types.js';

/** A command file we wrote; sha256 is null for entries from before checksums were recorded. */
export interface FileRecord {
  path: string;
  sha256: string | null;
}

export interface Entry {
  platform: Platform;
  scope: 'global' | 'project';
  projectDir: string | null;
  version: string;
  files: FileRecord[];
  configs: string[];
}

const VERSION = /^\d+\.\d+\.\d+([-.+][0-9A-Za-z.-]+)?$/;

/** The recorded entries; throws ParseError `cannot parse <path>: <reason>` on a corrupt manifest. */
export function readManifest(path: string): Entry[] {
  const text = readOptional(path);
  if (text === null || text.trim() === '') return [];
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch (e) {
    throw new ParseError(`cannot parse ${path}: ${(e as Error).message}`);
  }
  if (!Array.isArray(value)) throw new ParseError(`cannot parse ${path}: expected a JSON array`);
  return value.map((v, i) => {
    const entry = toEntry(v);
    if (typeof entry === 'string') throw new ParseError(`cannot parse ${path}: entry ${i}: ${entry}`);
    return entry;
  });
}

function isObject(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function isStringArray(v: unknown): v is string[] {
  return Array.isArray(v) && v.every((s) => typeof s === 'string');
}

// A file record, reading the old plain-string form too; null when malformed.
function toFile(v: unknown): FileRecord | null {
  if (typeof v === 'string') return { path: v, sha256: null };
  if (!isObject(v) || typeof v.path !== 'string') return null;
  if (v.sha256 !== null && typeof v.sha256 !== 'string') return null;
  return { path: v.path, sha256: v.sha256 };
}

// The entry, or the reason it is malformed.
function toEntry(v: unknown): Entry | string {
  if (!isObject(v)) return 'expected an object';
  if (!(PLATFORMS as unknown[]).includes(v.platform)) return `unknown platform ${String(v.platform)}`;
  if (v.scope === 'global' ? v.projectDir !== null : v.scope !== 'project' || typeof v.projectDir !== 'string') {
    return 'bad scope or projectDir';
  }
  if (typeof v.version !== 'string' || !VERSION.test(v.version)) return `bad version ${String(v.version)}`;
  if (!Array.isArray(v.files)) return 'files is not an array';
  const files = v.files.map(toFile);
  if (files.some((f) => f === null)) return 'bad file record';
  if (!isStringArray(v.configs)) return 'configs is not an array of paths';
  return {
    platform: v.platform as Platform,
    scope: v.scope as Entry['scope'],
    projectDir: v.projectDir as string | null,
    version: v.version,
    files: files as FileRecord[],
    configs: v.configs,
  };
}

export function writeManifest(path: string, entries: Entry[]): void {
  writeAtomic(path, JSON.stringify(entries, null, 2) + '\n');
}

function sameSlot(a: Entry, b: Pick<Entry, 'platform' | 'scope' | 'projectDir'>): boolean {
  return a.platform === b.platform && a.scope === b.scope && a.projectDir === b.projectDir;
}

/** Replaces the entry for the same platform and scope, or appends it. */
export function upsert(entries: Entry[], entry: Entry): Entry[] {
  const i = entries.findIndex((e) => sameSlot(e, entry));
  if (i === -1) return [...entries, entry];
  const out = [...entries];
  out[i] = entry;
  return out;
}

export function removeWhere(entries: Entry[], pred: (e: Entry) => boolean): Entry[] {
  return entries.filter((e) => !pred(e));
}
