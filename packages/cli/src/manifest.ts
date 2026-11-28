import { readOptional, writeAtomic } from './fsops.js';
import type { Platform } from './types.js';

export interface Entry {
  platform: Platform;
  scope: 'global' | 'project';
  projectDir: string | null;
  version: string;
  files: string[];
  configs: string[];
}

export function readManifest(path: string): Entry[] {
  const text = readOptional(path);
  if (text === null || text.trim() === '') return [];
  const value: unknown = JSON.parse(text);
  return Array.isArray(value) ? (value as Entry[]) : [];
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
