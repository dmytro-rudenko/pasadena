import { parseArgs } from 'node:util';
import { parseAlias } from './hooks.js';
import type { Platform } from './types.js';

export interface Info { info: 'help' | 'version' }

export interface Command {
  cmd: 'install' | 'uninstall' | 'status';
  platforms: Platform[] | null;
  project: boolean;
  dryRun: boolean;
  skills: boolean;
  force: boolean;
}

type Failure = { error: string };

const COMMANDS = ['install', 'uninstall', 'status'] as const;
export const USAGE = `usage: pasadena <${COMMANDS.join('|')}> [--platform <p>[,<p>...]] [--project] [--dry-run] [--no-skills] [--force] [--help] [--version]`;

function parseWith(argv: string[]) {
  return parseArgs({
    args: argv,
    allowPositionals: true,
    strict: true,
    options: {
      platform: { type: 'string', multiple: true },
      project: { type: 'boolean' },
      'dry-run': { type: 'boolean' },
      'no-skills': { type: 'boolean' },
      force: { type: 'boolean' },
      help: { type: 'boolean', short: 'h' },
      version: { type: 'boolean' },
    },
  });
}

type Parsed = ReturnType<typeof parseWith>;

function parseOptions(argv: string[]): Parsed | Failure {
  try {
    return parseWith(argv);
  } catch (e) {
    return { error: (e as Error).message };
  }
}

function isCommand(positionals: string[]): boolean {
  return positionals.length === 1 && (COMMANDS as readonly string[]).includes(positionals[0]);
}

// null when --platform is absent; repeated flags merge, aliases expand and repeats are dropped.
function parsePlatforms(values: string[] | undefined): Platform[] | null | Failure {
  if (values === undefined) return null;
  const list: Platform[] = [];
  for (const part of values.join(',').split(',').map((s) => s.trim())) {
    const ps = parseAlias(part);
    if (ps === null || part === '') return { error: `unknown platform ${part}` };
    for (const p of ps) if (!list.includes(p)) list.push(p);
  }
  return list;
}

function flags(values: Parsed['values']): Pick<Command, 'project' | 'dryRun' | 'skills' | 'force'> {
  return {
    project: values.project ?? false,
    dryRun: values['dry-run'] ?? false,
    skills: !(values['no-skills'] ?? false),
    force: values.force ?? false,
  };
}

export function parseCli(argv: string[]): Command | Info | Failure {
  const parsed = parseOptions(argv);
  if ('error' in parsed) return parsed;
  const { values, positionals } = parsed;
  if (values.help) return { info: 'help' };
  if (values.version) return { info: 'version' };
  if (!isCommand(positionals)) return { error: USAGE };
  const platforms = parsePlatforms(values.platform);
  if (platforms !== null && 'error' in platforms) return platforms;
  const cmd = positionals[0] as Command['cmd'];
  if (cmd !== 'install' && values['dry-run']) return { error: '--dry-run applies to install only' };
  return { cmd, platforms, ...flags(values) };
}
