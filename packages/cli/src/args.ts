import { parseArgs } from 'node:util';
import { parseAlias } from './hooks.js';
import type { Platform } from './types.js';

export interface Command {
  cmd: 'install' | 'uninstall' | 'status';
  platforms: Platform[] | null;
  project: boolean;
  dryRun: boolean;
  skills: boolean;
  force: boolean;
}

const COMMANDS = ['install', 'uninstall', 'status'] as const;

export function parseCli(argv: string[]): Command | { error: string } {
  let parsed;
  try {
    parsed = parseArgs({
      args: argv,
      allowPositionals: true,
      strict: true,
      options: {
        platform: { type: 'string' },
        project: { type: 'boolean' },
        'dry-run': { type: 'boolean' },
        'no-skills': { type: 'boolean' },
        force: { type: 'boolean' },
      },
    });
  } catch (e) {
    return { error: (e as Error).message };
  }
  const { values, positionals } = parsed;
  if (positionals.length !== 1 || !(COMMANDS as readonly string[]).includes(positionals[0])) {
    return { error: `usage: pasadena <${COMMANDS.join('|')}> [--platform <p>[,<p>...]] [--project] [--dry-run] [--no-skills] [--force]` };
  }
  let platforms: Platform[] | null = null;
  if (values.platform !== undefined) {
    const list: Platform[] = [];
    for (const part of values.platform.split(',').map((s) => s.trim())) {
      const ps = parseAlias(part);
      if (ps === null || part === '') return { error: `unknown platform ${part}` };
      for (const p of ps) if (!list.includes(p)) list.push(p);
    }
    platforms = list;
  }
  return {
    cmd: positionals[0] as Command['cmd'],
    platforms,
    project: values.project ?? false,
    dryRun: values['dry-run'] ?? false,
    skills: !(values['no-skills'] ?? false),
    force: values.force ?? false,
  };
}
