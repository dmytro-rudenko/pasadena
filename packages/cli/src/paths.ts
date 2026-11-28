import { join } from 'node:path';
import type { Env, Paths, Platform, Scope } from './types.js';

export function resolvePaths(p: Platform, scope: Scope, env: Env, version: string): Paths {
  const data = join(env.xdgDataHome || join(env.home, '.local', 'share'), 'pasadena');
  const scripts = join(data, version);
  const manifest = join(data, 'manifest.json');
  const cfgHome = env.xdgConfigHome || join(env.home, '.config');
  // Global entries live under `~`, except opencode, which follows XDG config.
  // Project entries live under the project directory.
  const root = scope.kind === 'global' ? env.home : scope.dir;
  const project = scope.kind === 'project';

  switch (p) {
    case 'claude':
      return {
        data, scripts, manifest,
        config: join(root, '.claude', project ? 'settings.local.json' : 'settings.json'),
        commandsDir: join(root, '.claude', 'commands'),
      };
    case 'codex':
      return { data, scripts, manifest, config: join(root, '.codex', 'config.toml'), commandsDir: null };
    case 'gemini':
      return {
        data, scripts, manifest,
        config: join(root, '.gemini', 'settings.json'),
        commandsDir: join(root, '.gemini', 'commands'),
      };
    case 'opencode': {
      const base = project ? join(root, '.opencode') : join(cfgHome, 'opencode');
      return {
        data, scripts, manifest,
        config: join(base, 'plugin', 'pasadena.js'),
        commandsDir: join(base, 'command'),
      };
    }
    case 'cursor':
      return {
        data, scripts, manifest,
        config: join(root, '.cursor', 'hooks.json'),
        commandsDir: join(root, '.cursor', 'commands'),
      };
  }
}
