import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCli } from '../src/args.ts';
import { PLATFORMS } from '../src/types.ts';

const DEFAULTS = { project: false, dryRun: false, skills: true, force: false };

test('install with one platform and default flags', () => {
  assert.deepEqual(parseCli(['install', '--platform', 'claude']), {
    cmd: 'install', platforms: ['claude'], ...DEFAULTS,
  });
});

test('--platform=<p> form and comma list keep the given order', () => {
  assert.deepEqual(parseCli(['install', '--platform=codex,opencode,cursor']), {
    cmd: 'install', platforms: ['codex', 'opencode', 'cursor'], ...DEFAULTS,
  });
});

test('aliases claude-code and gemini-cli', () => {
  assert.deepEqual(parseCli(['install', '--platform', 'claude-code,gemini-cli']), {
    cmd: 'install', platforms: ['claude', 'gemini'], ...DEFAULTS,
  });
});

test('all means the five platforms', () => {
  const r = parseCli(['install', '--platform', 'all']);
  assert.ok(!('error' in r));
  assert.deepEqual(r.platforms, PLATFORMS);
});

test('every flag', () => {
  assert.deepEqual(
    parseCli(['install', '--platform', 'gemini', '--project', '--dry-run', '--no-skills', '--force']),
    { cmd: 'install', platforms: ['gemini'], project: true, dryRun: true, skills: false, force: true },
  );
});

test('missing --platform gives platforms null, not an error', () => {
  assert.deepEqual(parseCli(['install']), { cmd: 'install', platforms: null, ...DEFAULTS });
  assert.deepEqual(parseCli(['uninstall', '--project']), {
    cmd: 'uninstall', platforms: null, ...DEFAULTS, project: true,
  });
});

test('uninstall with a platform list', () => {
  assert.deepEqual(parseCli(['uninstall', '--platform', 'all']), {
    cmd: 'uninstall', platforms: PLATFORMS, ...DEFAULTS,
  });
});

test('status takes no flags', () => {
  assert.deepEqual(parseCli(['status']), { cmd: 'status', platforms: null, ...DEFAULTS });
});

test('unknown platform names the bad value', () => {
  assert.deepEqual(parseCli(['install', '--platform', 'vim']), { error: 'unknown platform vim' });
  assert.deepEqual(parseCli(['install', '--platform', 'claude,vim']), { error: 'unknown platform vim' });
});

test('missing or unknown command is an error', () => {
  assert.ok('error' in parseCli([]));
  assert.ok('error' in parseCli(['frobnicate']));
});

test('unknown flag is an error', () => {
  assert.ok('error' in parseCli(['install', '--platform', 'claude', '--bogus']));
});

// ---------- whole-branch review fixes ----------

for (const cmdName of ['uninstall', 'status']) {
  test(`--dry-run with ${cmdName} is an error: it applies to install only`, () => {
    const argv = cmdName === 'status' ? ['status', '--dry-run'] : ['uninstall', '--platform', 'claude', '--dry-run'];
    assert.deepEqual(parseCli(argv), { error: '--dry-run applies to install only' });
  });
}

for (const name of ['constructor', 'toString', '__proto__', 'hasOwnProperty', 'valueOf']) {
  test(`--platform ${name} is an unknown platform, not an Object.prototype key`, () => {
    assert.deepEqual(parseCli(['install', '--platform', name]), { error: `unknown platform ${name}` });
  });
}

test('a repeated --platform merges the values, deduped, in order', () => {
  assert.deepEqual(parseCli(['install', '--platform', 'codex', '--platform', 'claude,codex', '--platform=gemini-cli']), {
    cmd: 'install', platforms: ['codex', 'claude', 'gemini'], ...DEFAULTS,
  });
});
