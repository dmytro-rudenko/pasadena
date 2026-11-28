import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolvePaths } from '../src/paths.ts';
import { PLATFORMS } from '../src/types.ts';
import type { Env, Paths, Platform, Scope } from '../src/types.ts';

const VERSION = '0.32.0';
const PROJECT_DIR = '/p/proj';

// Expected config and commandsDir per platform, written out literally so the
// test does not re-derive them with the same join logic as the code under test.
// `cfg` is the XDG config home that opencode's global scope resolves against.
type Place = { config: string; commandsDir: string | null };

function expectedPlace(p: Platform, scope: Scope, cfg: string): Place {
  if (scope.kind === 'global') {
    switch (p) {
      case 'claude': return { config: '/h/.claude/settings.json', commandsDir: '/h/.claude/commands' };
      case 'codex': return { config: '/h/.codex/config.toml', commandsDir: null };
      case 'gemini': return { config: '/h/.gemini/settings.json', commandsDir: '/h/.gemini/commands' };
      case 'opencode': return { config: `${cfg}/opencode/plugin/pasadena.js`, commandsDir: `${cfg}/opencode/command` };
      case 'cursor': return { config: '/h/.cursor/hooks.json', commandsDir: '/h/.cursor/commands' };
    }
  }
  const d = PROJECT_DIR;
  switch (p) {
    case 'claude': return { config: `${d}/.claude/settings.local.json`, commandsDir: `${d}/.claude/commands` };
    case 'codex': return { config: `${d}/.codex/config.toml`, commandsDir: null };
    case 'gemini': return { config: `${d}/.gemini/settings.json`, commandsDir: `${d}/.gemini/commands` };
    case 'opencode': return { config: `${d}/.opencode/plugin/pasadena.js`, commandsDir: `${d}/.opencode/command` };
    case 'cursor': return { config: `${d}/.cursor/hooks.json`, commandsDir: `${d}/.cursor/commands` };
  }
}

const SCOPES: { name: string; scope: Scope }[] = [
  { name: 'global', scope: { kind: 'global' } },
  { name: 'project', scope: { kind: 'project', dir: PROJECT_DIR } },
];

const ENVS: { name: string; env: Env; dataHome: string; cfgHome: string }[] = [
  { name: 'home only', env: { home: '/h' }, dataHome: '/h/.local/share', cfgHome: '/h/.config' },
  { name: 'xdgDataHome', env: { home: '/h', xdgDataHome: '/x' }, dataHome: '/x', cfgHome: '/h/.config' },
  { name: 'xdgConfigHome', env: { home: '/h', xdgConfigHome: '/c' }, dataHome: '/h/.local/share', cfgHome: '/c' },
  { name: 'both xdg', env: { home: '/h', xdgDataHome: '/x', xdgConfigHome: '/c' }, dataHome: '/x', cfgHome: '/c' },
];

for (const p of PLATFORMS) {
  for (const { name: scopeName, scope } of SCOPES) {
    for (const { name: envName, env, dataHome, cfgHome } of ENVS) {
      test(`resolvePaths ${p} ${scopeName} (${envName})`, () => {
        const data = `${dataHome}/pasadena`;
        const place = expectedPlace(p, scope, cfgHome);
        const expected: Paths = {
          data,
          scripts: `${data}/${VERSION}`,
          manifest: `${data}/manifest.json`,
          config: place.config,
          commandsDir: place.commandsDir,
        };
        assert.deepEqual(resolvePaths(p, scope, env, VERSION), expected);
      });
    }
  }
}

test('resolvePaths puts the version into scripts and leaves data and manifest alone', () => {
  const a = resolvePaths('claude', { kind: 'global' }, { home: '/h' }, '0.32.0');
  const b = resolvePaths('claude', { kind: 'global' }, { home: '/h' }, '1.2.3');
  assert.equal(a.scripts, '/h/.local/share/pasadena/0.32.0');
  assert.equal(b.scripts, '/h/.local/share/pasadena/1.2.3');
  assert.equal(a.data, b.data);
  assert.equal(a.manifest, b.manifest);
});

test('resolvePaths keeps data and manifest in the XDG data home for project scope too', () => {
  const r = resolvePaths('claude', { kind: 'project', dir: PROJECT_DIR }, { home: '/h', xdgDataHome: '/x' }, VERSION);
  assert.equal(r.data, '/x/pasadena');
  assert.equal(r.scripts, `/x/pasadena/${VERSION}`);
  assert.equal(r.manifest, '/x/pasadena/manifest.json');
});

test('resolvePaths falls back to the home defaults when the XDG variables are empty strings', () => {
  const r = resolvePaths('opencode', { kind: 'global' }, { home: '/h', xdgDataHome: '', xdgConfigHome: '' }, VERSION);
  assert.equal(r.data, '/h/.local/share/pasadena');
  assert.equal(r.config, '/h/.config/opencode/plugin/pasadena.js');
  assert.equal(r.commandsDir, '/h/.config/opencode/command');
});

test('resolvePaths ignores xdgConfigHome for every platform except opencode global', () => {
  const env: Env = { home: '/h', xdgConfigHome: '/c' };
  for (const p of PLATFORMS) {
    const r = resolvePaths(p, { kind: 'global' }, env, VERSION);
    const viaCfg = r.config.startsWith('/c/') || (r.commandsDir ?? '').startsWith('/c/');
    assert.equal(viaCfg, p === 'opencode', `${p} global config ${r.config}`);
  }
});

test('resolvePaths uses a different home than the example one', () => {
  const r = resolvePaths('gemini', { kind: 'global' }, { home: '/home/alice' }, VERSION);
  assert.equal(r.data, '/home/alice/.local/share/pasadena');
  assert.equal(r.config, '/home/alice/.gemini/settings.json');
  assert.equal(r.commandsDir, '/home/alice/.gemini/commands');
});

test('resolvePaths never gives codex a commands directory', () => {
  assert.equal(resolvePaths('codex', { kind: 'global' }, { home: '/h' }, VERSION).commandsDir, null);
  assert.equal(resolvePaths('codex', { kind: 'project', dir: PROJECT_DIR }, { home: '/h' }, VERSION).commandsDir, null);
});

// ---------- whole-branch review fixes ----------

test('resolvePaths ignores a relative XDG_DATA_HOME and XDG_CONFIG_HOME, as the XDG spec says', () => {
  for (const [xdgDataHome, xdgConfigHome] of [['rel/data', 'rel/cfg'], ['./data', './cfg'], ['data', 'cfg']]) {
    const r = resolvePaths('opencode', { kind: 'global' }, { home: '/h', xdgDataHome, xdgConfigHome }, VERSION);
    assert.equal(r.data, '/h/.local/share/pasadena', xdgDataHome);
    assert.equal(r.config, '/h/.config/opencode/plugin/pasadena.js', xdgConfigHome);
    assert.equal(r.commandsDir, '/h/.config/opencode/command', xdgConfigHome);
  }
});

test('resolvePaths uses claudeConfigDir instead of ~/.claude for global claude', () => {
  const env: Env = { home: '/h', claudeConfigDir: '/cc' };
  const r = resolvePaths('claude', { kind: 'global' }, env, VERSION);
  assert.equal(r.config, '/cc/settings.json');
  assert.equal(r.commandsDir, '/cc/commands');
  assert.equal(r.data, '/h/.local/share/pasadena');
  const p = resolvePaths('claude', { kind: 'project', dir: PROJECT_DIR }, env, VERSION);
  assert.equal(p.config, `${PROJECT_DIR}/.claude/settings.local.json`, 'project scope ignores claudeConfigDir');
  assert.equal(p.commandsDir, `${PROJECT_DIR}/.claude/commands`);
});

test('resolvePaths uses codexHome instead of ~/.codex for global codex', () => {
  const env: Env = { home: '/h', codexHome: '/cx' };
  assert.equal(resolvePaths('codex', { kind: 'global' }, env, VERSION).config, '/cx/config.toml');
  assert.equal(resolvePaths('codex', { kind: 'project', dir: PROJECT_DIR }, env, VERSION).config, `${PROJECT_DIR}/.codex/config.toml`);
});

test('claudeConfigDir and codexHome leave the other platforms alone', () => {
  const env: Env = { home: '/h', claudeConfigDir: '/cc', codexHome: '/cx' };
  for (const p of ['gemini', 'opencode', 'cursor'] as Platform[]) {
    assert.deepEqual(resolvePaths(p, { kind: 'global' }, env, VERSION), resolvePaths(p, { kind: 'global' }, { home: '/h' }, VERSION), p);
  }
});
