import { join } from 'node:path';
import type { Env, Paths, Platform, Scope } from './types.js';

type Place = Pick<Paths, 'config' | 'commandsDir'>;

// Where each platform keeps its config and commands. `root` is `~` for global
// entries and the project directory for project ones; opencode's global
// entries follow XDG config instead.
const PLACES: Record<Platform, (root: string, project: boolean, cfgHome: string) => Place> = {
  claude: (root, project) => ({
    config: join(root, '.claude', project ? 'settings.local.json' : 'settings.json'),
    commandsDir: join(root, '.claude', 'commands'),
  }),
  codex: (root) => ({ config: join(root, '.codex', 'config.toml'), commandsDir: null }),
  gemini: (root) => ({
    config: join(root, '.gemini', 'settings.json'),
    commandsDir: join(root, '.gemini', 'commands'),
  }),
  opencode: (root, project, cfgHome) => {
    const base = project ? join(root, '.opencode') : join(cfgHome, 'opencode');
    return { config: join(base, 'plugin', 'pasadena.js'), commandsDir: join(base, 'command') };
  },
  cursor: (root) => ({
    config: join(root, '.cursor', 'hooks.json'),
    commandsDir: join(root, '.cursor', 'commands'),
  }),
};

export function resolvePaths(p: Platform, scope: Scope, env: Env, version: string): Paths {
  const data = join(env.xdgDataHome || join(env.home, '.local', 'share'), 'pasadena');
  const cfgHome = env.xdgConfigHome || join(env.home, '.config');
  const root = scope.kind === 'global' ? env.home : scope.dir;
  return {
    data,
    scripts: join(data, version),
    manifest: join(data, 'manifest.json'),
    ...PLACES[p](root, scope.kind === 'project', cfgHome),
  };
}
