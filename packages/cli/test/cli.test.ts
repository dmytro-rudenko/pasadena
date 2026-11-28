import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Runs the real entry point the way npx does, with a clean environment.
const CLI_DIR = fileURLToPath(new URL('..', import.meta.url));
const CLI = join(CLI_DIR, 'src', 'cli.ts');
const PKG = JSON.parse(readFileSync(join(CLI_DIR, 'package.json'), 'utf8')) as { version: string };

function cli(args: string[], env: Record<string, string>) {
  const r = spawnSync(process.execPath, ['--import', 'tsx', CLI, ...args], {
    cwd: CLI_DIR,
    env: { PATH: process.env.PATH ?? '', ...env },
    encoding: 'utf8',
    input: '',
  });
  return { code: r.status, stdout: r.stdout, stderr: r.stderr };
}

function tmp(): string {
  return mkdtempSync(join(tmpdir(), 'pasadena cli-'));
}

for (const flag of ['--help', '-h']) {
  test(`${flag} prints usage and exits 0`, () => {
    const home = tmp();
    try {
      for (const args of [[flag], ['install', flag]]) {
        const r = cli(args, { HOME: home });
        assert.equal(r.code, 0, `${args.join(' ')}: ${r.stderr}`);
        assert.match(r.stdout, /^usage: pasadena <install\|uninstall\|status>/, r.stdout);
      }
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  });
}

test('--version prints the package version and exits 0', () => {
  const home = tmp();
  try {
    const r = cli(['--version'], { HOME: home });
    assert.equal(r.code, 0, r.stderr);
    assert.equal(r.stdout, `${PKG.version}\n`);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test('uninstall --dry-run exits 2 and removes nothing', () => {
  const home = tmp();
  try {
    const settings = join(home, '.claude', 'settings.json');
    mkdirSync(join(home, '.claude'), { recursive: true });
    writeFileSync(settings, '{"hooks":{}}\n');
    const r = cli(['uninstall', '--platform', 'claude', '--dry-run'], { HOME: home });
    assert.equal(r.code, 2, r.stdout + r.stderr);
    assert.ok(r.stderr.includes('--dry-run applies to install only'), r.stderr);
    assert.equal(readFileSync(settings, 'utf8'), '{"hooks":{}}\n');
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test('status --dry-run exits 2', () => {
  const home = tmp();
  try {
    const r = cli(['status', '--dry-run'], { HOME: home });
    assert.equal(r.code, 2);
    assert.ok(r.stderr.includes('--dry-run applies to install only'), r.stderr);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test('--platform constructor exits 2 with unknown platform', () => {
  const home = tmp();
  try {
    const r = cli(['install', '--platform', 'constructor', '--dry-run'], { HOME: home });
    assert.equal(r.code, 2, r.stdout + r.stderr);
    assert.ok(r.stderr.includes('unknown platform constructor'), r.stderr);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test('CLAUDE_CONFIG_DIR and CODEX_HOME are honoured; relative XDG dirs are ignored', () => {
  const root = tmp();
  try {
    const home = join(root, 'home');
    const cc = join(root, 'claude cfg');
    const cx = join(root, 'codex home');
    mkdirSync(home);
    const r = cli(['install', '--platform', 'claude,codex,opencode', '--dry-run'], {
      HOME: home, CLAUDE_CONFIG_DIR: cc, CODEX_HOME: cx, XDG_DATA_HOME: 'rel/data', XDG_CONFIG_HOME: 'rel/cfg',
    });
    assert.equal(r.code, 0, r.stdout + r.stderr);
    const lines = r.stdout.split('\n');
    assert.equal(lines[0], `would create ${join(home, '.local', 'share', 'pasadena', PKG.version)}`, r.stdout);
    assert.ok(lines.includes(`would create ${join(cc, 'settings.json')}`), r.stdout);
    assert.ok(lines.includes(`would create ${join(cx, 'config.toml')}`), r.stdout);
    assert.ok(lines.includes(`would create ${join(home, '.config', 'opencode', 'plugin', 'pasadena.js')}`), r.stdout);
    assert.ok(!existsSync(join(CLI_DIR, 'rel')), 'a relative XDG dir was created under the cwd');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
