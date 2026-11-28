import { isAbsolute, join } from 'node:path';
import type { Env, Paths, Platform, Scope } from './types.js';

type Place = Pick<Paths, 'config' | 'commandsDir'>;

// Each platform's own directory under the project or the home.
const DIRS: Record<Platform, string> = {
  claude: '.claude', codex: '.codex', gemini: '.gemini', opencode: '.opencode', cursor: '.cursor',
};

// Where each platform keeps its config and commands, given its directory.
const PLACES: Record<Platform, (dir: string, project: boolean) => Place> = {
  claude: (dir, project) => ({
    config: join(dir, project ? 'settings.local.json' : 'settings.json'),
    commandsDir: join(dir, 'commands'),
  }),
  codex: (dir) => ({ config: join(dir, 'config.toml'), commandsDir: null }),
  gemini: (dir) => ({ config: join(dir, 'settings.json'), commandsDir: join(dir, 'commands') }),
  opencode: (dir) => ({ config: join(dir, 'plugin', 'pasadena.js'), commandsDir: join(dir, 'command') }),
  cursor: (dir) => ({ config: join(dir, 'hooks.json'), commandsDir: join(dir, 'commands') }),
};

// An XDG base directory must be absolute; an empty or relative one is ignored.
function xdg(value: string | undefined, fallback: string): string {
  return value && isAbsolute(value) ? value : fallback;
}

// The platform's directory for global scope: CLAUDE_CONFIG_DIR, CODEX_HOME and
// the XDG config home (opencode) replace the defaults under the home.
function globalDir(p: Platform, env: Env): string {
  if (p === 'claude' && env.claudeConfigDir) return env.claudeConfigDir;
  if (p === 'codex' && env.codexHome) return env.codexHome;
  if (p === 'opencode') return join(xdg(env.xdgConfigHome, join(env.home, '.config')), 'opencode');
  return join(env.home, DIRS[p]);
}

export function resolvePaths(p: Platform, scope: Scope, env: Env, version: string): Paths {
  const data = join(xdg(env.xdgDataHome, join(env.home, '.local', 'share')), 'pasadena');
  const project = scope.kind === 'project';
  const dir = project ? join(scope.dir, DIRS[p]) : globalDir(p, env);
  return {
    data,
    scripts: join(data, version),
    manifest: join(data, 'manifest.json'),
    ...PLACES[p](dir, project),
  };
}
