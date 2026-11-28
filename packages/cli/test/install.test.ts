import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, statSync, readdirSync, rmSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readCommands, run } from '../src/install.ts';
import { resolvePaths } from '../src/paths.ts';
import { hookCommand } from '../src/hooks.ts';
import { PLATFORMS } from '../src/types.ts';
import type { Adapter, CommandSrc, Env, Platform, Scope } from '../src/types.ts';
import { claude } from '../src/adapters/claude.ts';
import { codex } from '../src/adapters/codex.ts';
import { gemini } from '../src/adapters/gemini.ts';
import { opencode } from '../src/adapters/opencode.ts';
import { cursor } from '../src/adapters/cursor.ts';

const VERSION = '0.32.0';
const ADAPTERS: Record<Platform, Adapter> = { claude, codex, gemini, opencode, cursor };
const SKILLS_ADD = ['--yes', 'skills', 'add', `dmytro-rudenko/pasadena#v${VERSION}`, '-y'];
const SKILL_NAMES = 'amy bernie journal leonard leslie pasadena penny raj sheldon stuart wolowitz';

// The fake command sources and what install must parse them into.
const BAZINGA_MD = '---\ndescription: Fake alias for /pasadena\nargument-hint: "[what you want]"\n---\n\n/bazinga body $ARGUMENTS\n';
const ISSUE_MD = '---\ndescription: Take an issue into work\nargument-hint: "<issue number>"\nallowed-tools: Bash(gh issue view *)\n---\n\nWork on issue $0.\n';
const SRC: CommandSrc[] = [
  { name: 'bazinga', description: 'Fake alias for /pasadena', argumentHint: '[what you want]', body: '\n/bazinga body $ARGUMENTS\n' },
  { name: 'issue', description: 'Take an issue into work', argumentHint: '<issue number>', body: '\nWork on issue $0.\n' },
];

interface Call { bin: string; args: string[] }

function setup() {
  // The temp root has a space in it, so HOME and the scripts dir do too (Review Focus 3).
  const root = mkdtempSync(join(tmpdir(), 'pasadena install-'));
  const home = join(root, 'home dir');
  const cwd = join(root, 'my proj');
  const assets = join(root, 'assets');
  mkdirSync(home, { recursive: true });
  mkdirSync(cwd, { recursive: true });
  mkdirSync(join(assets, 'hooks'), { recursive: true });
  mkdirSync(join(assets, 'proto'), { recursive: true });
  mkdirSync(join(assets, 'commands'), { recursive: true });
  writeFileSync(join(assets, 'hooks', 'journal.sh'), '#!/usr/bin/env bash\necho "$PASADENA_PLATFORM $*" >> "$OUT"\n');
  for (const s of ['reuse.sh', 'sync.sh', 'nudge.sh']) writeFileSync(join(assets, 'hooks', s), '#!/usr/bin/env bash\nexit 0\n');
  writeFileSync(join(assets, 'proto', 'start.sh'), '#!/usr/bin/env bash\nexit 0\n');
  writeFileSync(join(assets, 'commands', 'bazinga.md'), BAZINGA_MD);
  writeFileSync(join(assets, 'commands', 'issue.md'), ISSUE_MD);

  const env: Env = { home };
  const calls: Call[] = [];
  const lines: string[] = [];
  const asked: string[] = [];
  const state = { code: 0, isTTY: false, answer: '' };
  const deps = () => ({
    env, cwd, version: VERSION, assets,
    runner: async (bin: string, args: string[]) => { calls.push({ bin, args }); return state.code; },
    out: (line: string) => { lines.push(line); },
    isTTY: state.isTTY,
    ask: async (q: string) => { asked.push(q); return state.answer; },
  });
  const paths = (p: Platform, scope: Scope = { kind: 'global' }, version = VERSION) => resolvePaths(p, scope, env, version);
  return { root, home, cwd, assets, env, calls, lines, asked, state, deps, paths };
}

type Cmd = Parameters<typeof run>[0];
function cmd(over: Partial<Cmd> = {}): Cmd {
  return { cmd: 'install', platforms: [...PLATFORMS], project: false, dryRun: false, skills: true, force: false, ...over } as Cmd;
}

function walk(dir: string): string[] {
  if (!existsSync(dir)) return [];
  const out: string[] = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) out.push(...walk(p));
    else out.push(p);
  }
  return out.sort();
}

function snapshot(dir: string): Record<string, string> {
  return Object.fromEntries(walk(dir).map((f) => [f, readFileSync(f, 'utf8')]));
}

function manifest(t: ReturnType<typeof setup>): Array<Record<string, unknown>> {
  return JSON.parse(readFileSync(t.paths('claude').manifest, 'utf8'));
}

function sha256(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}

// Writes ~/.claude/plugins/installed_plugins.json (or under another claude config dir).
function writePlugins(t: ReturnType<typeof setup>, text: string, claudeDir = join(t.home, '.claude')): void {
  mkdirSync(join(claudeDir, 'plugins'), { recursive: true });
  writeFileSync(join(claudeDir, 'plugins', 'installed_plugins.json'), text);
}

// A plugin install dir that holds the full edition's hooks file.
function fullPlugin(t: ReturnType<typeof setup>, name = 'full'): string {
  const dir = join(t.home, '.claude', 'plugins', 'cache', 'pasadena', name, '0.34.0');
  mkdirSync(join(dir, 'hooks'), { recursive: true });
  writeFileSync(join(dir, 'hooks', 'claude-hooks.json'), '{"hooks":{}}\n');
  return dir;
}

// A plugin install dir of the skills-only directory edition: skills, no hooks.
function skillsOnlyPlugin(t: ReturnType<typeof setup>): string {
  const dir = join(t.home, '.claude', 'plugins', 'cache', 'pasadena-directory', 'pasadena', '0.32.0');
  mkdirSync(join(dir, 'skills', 'amy'), { recursive: true });
  writeFileSync(join(dir, 'skills', 'amy', 'SKILL.md'), '---\nname: amy\n---\n');
  return dir;
}

test('install --platform all writes scripts, configs, commands, manifest and runs skills add once', async () => {
  const t = setup();
  const code = await run(cmd(), t.deps());
  assert.equal(code, 0, t.lines.join('\n'));

  assert.deepEqual(t.calls, [{
    bin: 'npx',
    args: [...SKILLS_ADD, '-a', 'claude-code', '-a', 'codex', '-a', 'gemini-cli', '-a', 'opencode', '-a', 'cursor', '-g'],
  }]);

  const scripts = t.paths('claude').scripts;
  assert.equal(scripts, join(t.home, '.local', 'share', 'pasadena', VERSION));
  for (const f of ['hooks/journal.sh', 'hooks/reuse.sh', 'hooks/sync.sh', 'hooks/nudge.sh', 'proto/start.sh']) {
    const p = join(scripts, f);
    assert.ok(existsSync(p), `missing ${p}`);
    assert.ok((statSync(p).mode & 0o111) !== 0, `${p} is not executable`);
  }

  for (const p of PLATFORMS) {
    const ps = t.paths(p);
    assert.equal(readFileSync(ps.config, 'utf8'), ADAPTERS[p].renderConfig(null, scripts), `${p} config`);
    const files = ADAPTERS[p].renderCommands(SRC);
    if (p === 'codex') assert.deepEqual(files, []);
    for (const f of files) {
      const full = join(ps.commandsDir!, f.path);
      assert.equal(readFileSync(full, 'utf8'), f.content, `${p} command ${f.path}`);
      assert.ok(t.lines.includes(`  commands ${full}`), `no commands line for ${full}`);
    }
    assert.ok(t.lines.includes(`✓ ${p}`), `no block header for ${p}`);
    const label = p === 'opencode' ? '  plugin   ' : '  hooks    ';
    assert.ok(t.lines.includes(`${label}${ps.config}`), `no config line for ${p}`);
  }

  const skills = t.lines.find((l) => l.startsWith('✓ skills:'));
  assert.ok(skills, 'no skills line');
  for (const a of ['claude-code', 'codex', 'gemini-cli', 'opencode', 'cursor']) assert.ok(skills!.includes(a));

  const text = t.lines.join('\n');
  assert.ok(text.includes('approve the hooks once with /hooks'));
  assert.ok(text.includes('experimental: hook format not verified'));

  const m = manifest(t);
  assert.deepEqual(m.map((e) => e.platform).sort(), [...PLATFORMS].sort());
  for (const e of m) {
    assert.equal(e.scope, 'global');
    assert.equal(e.projectDir, null);
    assert.equal(e.version, VERSION);
    assert.ok(Array.isArray(e.files) && Array.isArray(e.configs));
    assert.ok((e.configs as string[]).includes(t.paths(e.platform as Platform).config));
  }
});

test('installed hook command runs from a HOME with a space in it', async () => {
  const t = setup();
  assert.equal(await run(cmd({ platforms: ['claude'], skills: false }), t.deps()), 0);
  const scripts = t.paths('claude').scripts;
  const command = hookCommand('claude', scripts, { script: 'journal.sh', args: 'session-start' });
  assert.ok(readFileSync(t.paths('claude').config, 'utf8').includes(JSON.stringify(command)));
  const out = join(t.root, 'out.txt');
  execFileSync('bash', ['-c', command], { env: { ...process.env, OUT: out }, input: '{}' });
  assert.equal(readFileSync(out, 'utf8'), 'claude session-start\n');
});

test('--project: skills add without -g, claude config in settings.local.json', async () => {
  const t = setup();
  const code = await run(cmd({ platforms: ['claude'], project: true }), t.deps());
  assert.equal(code, 0, t.lines.join('\n'));
  assert.deepEqual(t.calls, [{ bin: 'npx', args: [...SKILLS_ADD, '-a', 'claude-code'] }]);

  const local = join(t.cwd, '.claude', 'settings.local.json');
  const scripts = t.paths('claude').scripts;
  assert.equal(readFileSync(local, 'utf8'), claude.renderConfig(null, scripts));
  assert.ok(existsSync(join(t.cwd, '.claude', 'commands', 'bazinga.md')));
  assert.ok(!existsSync(join(t.home, '.claude', 'settings.json')));
  assert.ok(existsSync(join(scripts, 'hooks', 'journal.sh')), 'scripts still go to <data>');

  // the file with machine-specific paths is listed besides its hooks line
  assert.ok(t.lines.filter((l) => l.includes(local)).length >= 2, t.lines.join('\n'));

  const [e] = manifest(t);
  assert.equal(e.scope, 'project');
  assert.equal(e.projectDir, t.cwd);
});

test('--no-skills: runner not called, manual command printed, hooks installed', async () => {
  const t = setup();
  const code = await run(cmd({ platforms: ['claude'], skills: false }), t.deps());
  assert.equal(code, 0);
  assert.deepEqual(t.calls, []);
  assert.ok(existsSync(t.paths('claude').config));
  assert.ok(
    t.lines.some((l) => l.includes(`skills add dmytro-rudenko/pasadena#v${VERSION} -y -a claude-code -g`)),
    t.lines.join('\n'),
  );
});

test('--dry-run: prints would create / would modify, writes nothing, no runner', async () => {
  const t = setup();
  const settings = t.paths('claude').config;
  mkdirSync(join(t.home, '.claude'), { recursive: true });
  writeFileSync(settings, '{"model":"opus"}\n');
  const before = snapshot(t.home);

  const code = await run(cmd({ dryRun: true }), t.deps());
  assert.equal(code, 0, t.lines.join('\n'));
  assert.deepEqual(t.calls, []);
  assert.deepEqual(snapshot(t.home), before);
  assert.deepEqual(snapshot(t.cwd), {});
  assert.ok(t.lines.includes(`would modify ${settings}`), t.lines.join('\n'));
  assert.ok(t.lines.includes(`would create ${t.paths('codex').config}`), t.lines.join('\n'));
});

test('runner exit 1: hooks still installed, manual command printed, exit 1', async () => {
  const t = setup();
  t.state.code = 1;
  const code = await run(cmd({ platforms: ['claude', 'codex'] }), t.deps());
  assert.equal(code, 1);
  assert.equal(t.calls.length, 1);
  assert.ok(existsSync(t.paths('claude').config));
  assert.ok(existsSync(t.paths('codex').config));
  assert.ok(
    t.lines.some((l) => l.includes(`skills add dmytro-rudenko/pasadena#v${VERSION} -y -a claude-code -a codex -g`)),
    t.lines.join('\n'),
  );
});

test('claude plugin installed: claude skipped without --force, installed with it', async () => {
  const t = setup();
  const pluginDir = fullPlugin(t);
  writePlugins(t, JSON.stringify({ version: 2, plugins: { 'pasadena@pasadena': [{ scope: 'user', installPath: pluginDir }] } }));
  const ps = t.paths('claude');

  assert.equal(await run(cmd({ platforms: ['claude'], skills: false }), t.deps()), 0);
  assert.ok(t.lines.some((l) => l.includes('pasadena plugin already installed; hooks would run twice')), t.lines.join('\n'));
  assert.ok(!existsSync(ps.config));
  assert.ok(!existsSync(join(ps.commandsDir!, 'bazinga.md')));

  t.lines.length = 0;
  assert.equal(await run(cmd({ platforms: ['claude'], skills: false, force: true }), t.deps()), 0);
  assert.equal(readFileSync(ps.config, 'utf8'), claude.renderConfig(null, ps.scripts));
  assert.ok(existsSync(join(ps.commandsDir!, 'bazinga.md')));
});

test('second install leaves identical files', async () => {
  const t = setup();
  assert.equal(await run(cmd(), t.deps()), 0);
  const first = snapshot(t.home);
  assert.equal(await run(cmd(), t.deps()), 0);
  assert.deepEqual(snapshot(t.home), first);
});

test('install of a new version removes the previous version dir', async () => {
  const t = setup();
  const old = t.paths('claude', { kind: 'global' }, '0.31.0').scripts;
  assert.equal(await run(cmd({ skills: false }), { ...t.deps(), version: '0.31.0' }), 0);
  assert.ok(existsSync(join(old, 'hooks', 'journal.sh')));
  assert.equal(await run(cmd({ skills: false }), t.deps()), 0);
  assert.ok(!existsSync(old), 'old version dir still present');
  assert.ok(existsSync(join(t.paths('claude').scripts, 'hooks', 'journal.sh')));
  assert.ok(manifest(t).every((e) => e.version === VERSION));
});

test('status: ok per entry, missing <path> when the file or the marker is gone', async () => {
  const t = setup();
  assert.equal(await run(cmd({ skills: false }), t.deps()), 0);
  assert.equal(await run(cmd({ platforms: ['cursor'], project: true, skills: false }), t.deps()), 0);

  t.lines.length = 0;
  await run(cmd({ cmd: 'status', platforms: null }), t.deps());
  for (const p of PLATFORMS) assert.ok(t.lines.includes(`${p} global ${VERSION} ok`), t.lines.join('\n'));
  assert.ok(t.lines.includes(`cursor project:${t.cwd} ${VERSION} ok`), t.lines.join('\n'));

  rmSync(t.paths('codex').config);
  writeFileSync(t.paths('claude').config, '{}\n');
  t.lines.length = 0;
  await run(cmd({ cmd: 'status', platforms: null }), t.deps());
  assert.ok(t.lines.includes(`codex global ${VERSION} missing ${t.paths('codex').config}`), t.lines.join('\n'));
  assert.ok(t.lines.includes(`claude global ${VERSION} missing ${t.paths('claude').config}`), t.lines.join('\n'));
  assert.ok(t.lines.includes(`gemini global ${VERSION} ok`), t.lines.join('\n'));
});

test('uninstall --platform all leaves no Pasadena files and keeps foreign entries', async () => {
  const t = setup();
  const settings = t.paths('claude').config;
  const toml = t.paths('codex').config;
  const foreignSettings = {
    model: 'opus',
    hooks: { SessionStart: [{ matcher: 'startup', hooks: [{ type: 'command', command: 'echo mine', timeout: 3 }] }] },
  };
  const foreignToml = 'model = "o3"\n\n[profiles.fast]\nmodel = "o4-mini"\n';
  mkdirSync(join(t.home, '.claude'), { recursive: true });
  mkdirSync(join(t.home, '.codex'), { recursive: true });
  writeFileSync(settings, JSON.stringify(foreignSettings, null, 2) + '\n');
  writeFileSync(toml, foreignToml);

  assert.equal(await run(cmd(), t.deps()), 0, t.lines.join('\n'));
  t.lines.length = 0;
  t.calls.length = 0;
  const code = await run(cmd({ cmd: 'uninstall' }), t.deps());
  assert.equal(code, 0, t.lines.join('\n'));
  assert.deepEqual(t.calls, [], 'uninstall does not run npx skills');
  assert.ok(t.lines.some((l) => l.includes('npx skills remove')), t.lines.join('\n'));

  assert.deepEqual(JSON.parse(readFileSync(settings, 'utf8')), foreignSettings);
  const tomlNow = readFileSync(toml, 'utf8');
  assert.ok(tomlNow.includes('model = "o3"') && tomlNow.includes('[profiles.fast]'), tomlNow);
  assert.ok(!tomlNow.includes('pasadena') && !tomlNow.includes('PASADENA_PLATFORM'), tomlNow);

  assert.ok(!existsSync(t.paths('claude').scripts), 'scripts dir still present');
  const mpath = t.paths('claude').manifest;
  const left = walk(t.home).filter((f) => f !== settings && f !== toml && f !== mpath);
  assert.deepEqual(left, []);
  if (existsSync(mpath)) assert.deepEqual(JSON.parse(readFileSync(mpath, 'utf8')), []);
});

test('uninstall after the config file was deleted: exit 0, entry removed', async () => {
  const t = setup();
  assert.equal(await run(cmd({ platforms: ['claude', 'gemini'], skills: false }), t.deps()), 0);
  const ps = t.paths('claude');
  rmSync(ps.config);

  const code = await run(cmd({ cmd: 'uninstall', platforms: ['claude'] }), t.deps());
  assert.equal(code, 0, t.lines.join('\n'));
  assert.ok(!existsSync(ps.config));
  assert.ok(!existsSync(join(ps.commandsDir!, 'bazinga.md')));
  assert.deepEqual(manifest(t).map((e) => e.platform), ['gemini']);
  assert.ok(existsSync(join(ps.scripts, 'hooks', 'journal.sh')), 'scripts kept while gemini still uses them');
});

test('ParseError: message carries the real config path, file untouched, other platforms installed, exit 1', async () => {
  const t = setup();
  const settings = t.paths('claude').config;
  const toml = t.paths('codex').config;
  const plugin = t.paths('opencode').config;
  mkdirSync(join(t.home, '.claude'), { recursive: true });
  mkdirSync(join(t.home, '.codex'), { recursive: true });
  mkdirSync(join(plugin, '..'), { recursive: true });
  const badJson = '{ "model": "opus", }\n';
  const badToml = 'hooks = { SessionStart = [] }\n';
  const foreignJs = 'export const Mine = async () => ({});\n';
  writeFileSync(settings, badJson);
  writeFileSync(toml, badToml);
  writeFileSync(plugin, foreignJs);

  const code = await run(cmd({ skills: false }), t.deps());
  assert.equal(code, 1);

  const claudeMsg = t.lines.find((l) => l.startsWith(`cannot parse ${settings}: `));
  assert.ok(claudeMsg, t.lines.join('\n'));
  assert.ok(!claudeMsg!.includes('<settings>'), claudeMsg);
  assert.ok(
    t.lines.includes(`cannot parse ${toml}: hooks is defined inline; move it to [[hooks.<Event>]] tables`),
    t.lines.join('\n'),
  );
  assert.ok(
    t.lines.includes(`cannot parse ${plugin}: pasadena.js exists and was not written by pasadena`),
    t.lines.join('\n'),
  );

  assert.equal(readFileSync(settings, 'utf8'), badJson);
  assert.equal(readFileSync(toml, 'utf8'), badToml);
  assert.equal(readFileSync(plugin, 'utf8'), foreignJs);
  assert.ok(!existsSync(join(t.paths('claude').commandsDir!, 'bazinga.md')), 'skipped platform got commands');

  const scripts = t.paths('gemini').scripts;
  assert.equal(readFileSync(t.paths('gemini').config, 'utf8'), gemini.renderConfig(null, scripts));
  assert.equal(readFileSync(t.paths('cursor').config, 'utf8'), cursor.renderConfig(null, scripts));
  assert.deepEqual(manifest(t).map((e) => e.platform).sort(), ['cursor', 'gemini']);
});

test('no --platform without a TTY: exit 2 with --platform is required', async () => {
  const t = setup();
  assert.equal(await run(cmd({ platforms: null }), t.deps()), 2);
  assert.ok(t.lines.some((l) => l.includes('--platform is required')), t.lines.join('\n'));
  assert.deepEqual(t.calls, []);
  assert.deepEqual(walk(t.home), []);

  t.lines.length = 0;
  assert.equal(await run(cmd({ cmd: 'uninstall', platforms: null }), t.deps()), 2);
  assert.ok(t.lines.some((l) => l.includes('--platform is required')));
});

test('no --platform on a TTY: numbered choice via ask', async () => {
  const t = setup();
  t.state.isTTY = true;
  t.state.answer = '1,3';
  const code = await run(cmd({ platforms: null, skills: false }), t.deps());
  assert.equal(code, 0, t.lines.join('\n'));
  assert.equal(t.asked.length, 1);
  assert.ok(existsSync(t.paths('claude').config));
  assert.ok(existsSync(t.paths('gemini').config));
  assert.ok(!existsSync(t.paths('codex').config));
  assert.deepEqual(manifest(t).map((e) => e.platform).sort(), ['claude', 'gemini']);
});

// ---------- pinned behaviour: choose ----------

test('no --platform on a TTY: the prompt lists the platforms by number', async () => {
  const t = setup();
  t.state.isTTY = true;
  t.state.answer = '2';
  assert.equal(await run(cmd({ platforms: null, skills: false }), t.deps()), 0, t.lines.join('\n'));
  assert.deepEqual(t.asked, [
    'Platforms:\n  1) claude\n  2) codex\n  3) gemini\n  4) opencode\n  5) cursor\nChoose by number, comma-separated: ',
  ]);
});

test('no --platform on a TTY: blank items and repeats are dropped', async () => {
  const t = setup();
  t.state.isTTY = true;
  t.state.answer = ' 2, ,2,';
  assert.equal(await run(cmd({ platforms: null, skills: false }), t.deps()), 0, t.lines.join('\n'));
  assert.deepEqual(manifest(t).map((e) => e.platform), ['codex']);
  assert.equal(t.lines.filter((l) => l === '✓ codex').length, 1, t.lines.join('\n'));
});

for (const answer of ['', ' , ', '0', '6', 'x', '1.5', '1,9']) {
  test(`no --platform on a TTY: answer ${JSON.stringify(answer)} is an invalid choice, exit 2, nothing written`, async () => {
    const t = setup();
    t.state.isTTY = true;
    t.state.answer = answer;
    assert.equal(await run(cmd({ platforms: null }), t.deps()), 2);
    assert.deepEqual(t.lines, ['invalid choice; --platform is required']);
    assert.deepEqual(t.calls, []);
    assert.deepEqual(walk(t.home), []);
  });
}

// ---------- pinned behaviour: install ----------

test('--dry-run over an existing install says would modify for the scripts dir and the command files', async () => {
  const t = setup();
  assert.equal(await run(cmd({ platforms: ['claude'], skills: false }), t.deps()), 0);
  const before = snapshot(t.home);
  t.lines.length = 0;
  assert.equal(await run(cmd({ platforms: ['claude'], dryRun: true }), t.deps()), 0, t.lines.join('\n'));
  const ps = t.paths('claude');
  assert.equal(t.lines[0], `would modify ${ps.scripts}`);
  assert.ok(t.lines.includes(`would modify ${ps.config}`), t.lines.join('\n'));
  assert.ok(t.lines.includes(`would modify ${join(ps.commandsDir!, 'bazinga.md')}`), t.lines.join('\n'));
  assert.ok(t.lines.includes(`would modify ${join(ps.commandsDir!, 'issue.md')}`), t.lines.join('\n'));
  assert.ok(!t.lines.some((l) => l.startsWith('    + ')), 'no added lines when the hooks are already in place');
  assert.deepEqual(snapshot(t.home), before);
});

test('--dry-run on a fresh home says would create and lists the added hook lines', async () => {
  const t = setup();
  assert.equal(await run(cmd({ platforms: ['cursor'], dryRun: true }), t.deps()), 0, t.lines.join('\n'));
  const ps = t.paths('cursor');
  assert.equal(t.lines[0], `would create ${ps.scripts}`);
  assert.equal(t.lines[1], `would create ${ps.config}`);
  const added = t.lines.filter((l) => l.startsWith('    + '));
  assert.ok(added.length > 0 && added.every((l) => l.includes('PASADENA_PLATFORM=cursor')), t.lines.join('\n'));
  assert.ok(t.lines.includes(`would run npx ${[...SKILLS_ADD, '-a', 'cursor', '-g'].join(' ')}`), t.lines.join('\n'));
});

test('a write failure for one platform: message, exit 1, no manifest entry, other platforms installed', async () => {
  const t = setup();
  mkdirSync(join(t.home, '.claude'), { recursive: true });
  writeFileSync(join(t.home, '.claude', 'commands'), 'not a directory\n');
  const code = await run(cmd({ platforms: ['claude', 'gemini'], skills: false }), t.deps());
  assert.equal(code, 1);
  assert.ok(t.lines.some((l) => l.startsWith('cannot write for claude: ')), t.lines.join('\n'));
  assert.ok(!t.lines.includes('✓ claude'), t.lines.join('\n'));
  assert.ok(t.lines.includes('✓ gemini'), t.lines.join('\n'));
  assert.deepEqual(manifest(t).map((e) => e.platform), ['gemini']);
});

test('scripts copy: nested asset dirs are copied, only .sh files made executable, a missing proto dir is skipped', async () => {
  const t = setup();
  rmSync(join(t.assets, 'proto'), { recursive: true });
  mkdirSync(join(t.assets, 'hooks', 'lib'), { recursive: true });
  writeFileSync(join(t.assets, 'hooks', 'lib', 'util.sh'), '#!/usr/bin/env bash\n');
  writeFileSync(join(t.assets, 'hooks', 'lib', 'data.txt'), 'data\n');
  assert.equal(await run(cmd({ platforms: ['cursor'], skills: false }), t.deps()), 0, t.lines.join('\n'));
  const scripts = t.paths('cursor').scripts;
  assert.equal(readFileSync(join(scripts, 'hooks', 'lib', 'data.txt'), 'utf8'), 'data\n');
  assert.ok((statSync(join(scripts, 'hooks', 'lib', 'util.sh')).mode & 0o111) !== 0, 'nested .sh not executable');
  assert.equal(statSync(join(scripts, 'hooks', 'lib', 'data.txt')).mode & 0o111, 0, 'non-.sh file made executable');
  assert.ok(!existsSync(join(scripts, 'proto')), 'proto dir created without assets');
});

// ---------- pinned behaviour: readCommands / unquote ----------

function commandsDir(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), 'pasadena commands-'));
  for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text);
  return dir;
}

test('readCommands: the fake sources parse into the expected commands', () => {
  assert.deepEqual(readCommands(commandsDir({ 'bazinga.md': BAZINGA_MD, 'issue.md': ISSUE_MD })), SRC);
});

test('readCommands: a missing file is skipped', () => {
  assert.deepEqual(readCommands(commandsDir({ 'issue.md': ISSUE_MD })), [SRC[1]]);
});

test('readCommands: a file without frontmatter is all body, with an empty description', () => {
  const text = 'just a body\n---\nnot frontmatter\n';
  assert.deepEqual(readCommands(commandsDir({ 'bazinga.md': text })), [{ name: 'bazinga', description: '', body: text }]);
});

test('readCommands: frontmatter without description gives an empty one and no argumentHint key', () => {
  const [c] = readCommands(commandsDir({ 'issue.md': '---\nallowed-tools: Bash\n---\nbody\n' }));
  assert.deepEqual(c, { name: 'issue', description: '', body: 'body\n' });
  assert.ok(!('argumentHint' in c));
});

test('readCommands: CRLF frontmatter is parsed', () => {
  const [c] = readCommands(commandsDir({ 'issue.md': '---\r\ndescription: d\r\nargument-hint: <n>\r\n---\r\nbody\r\n' }));
  assert.deepEqual(c, { name: 'issue', description: 'd', argumentHint: '<n>', body: 'body\r\n' });
});

const UNQUOTED: Array<[string, string]> = [
  ['plain', 'plain'],
  ['"json \\"quoted\\" \\u0041"', 'json "quoted" A'],
  ['"bad \\q escape"', 'bad \\q escape'],
  ["'it''s single'", "it's single"],
  ["''", ''],
  ['""', ''],
  ['"', '"'],
  ["'", "'"],
  ['"open', '"open'],
  ["'open", "'open"],
  ['  spaced  ', 'spaced'],
];

for (const [raw, want] of UNQUOTED) {
  test(`readCommands: frontmatter value ${raw} reads as ${JSON.stringify(want)}`, () => {
    const [c] = readCommands(commandsDir({ 'bazinga.md': `---\ndescription: ${raw}\n---\nbody\n` }));
    assert.equal(c.description, want);
  });
}

// ---------- pinned behaviour: uninstall ----------

test('uninstall of a platform never installed: exit 0, foreign config untouched, skills hint', async () => {
  const t = setup();
  const toml = t.paths('codex').config;
  mkdirSync(join(t.home, '.codex'), { recursive: true });
  writeFileSync(toml, 'model = "o3"\n');
  const code = await run(cmd({ cmd: 'uninstall', platforms: ['codex'] }), t.deps());
  assert.equal(code, 0, t.lines.join('\n'));
  assert.equal(readFileSync(toml, 'utf8'), 'model = "o3"\n');
  assert.deepEqual(t.lines, [
    '✓ removed codex',
    `skills are not removed; to remove them run: npx skills remove ${SKILL_NAMES} -a codex -g`,
  ]);
  assert.ok(!existsSync(t.paths('codex').manifest));
});

test('uninstall when a config no longer parses: message, file untouched, entry and commands kept, exit 1', async () => {
  const t = setup();
  assert.equal(await run(cmd({ platforms: ['claude', 'gemini'], skills: false }), t.deps()), 0);
  const ps = t.paths('claude');
  writeFileSync(ps.config, '{ broken\n');
  t.lines.length = 0;
  const code = await run(cmd({ cmd: 'uninstall', platforms: ['claude', 'gemini'] }), t.deps());
  assert.equal(code, 1);
  assert.ok(t.lines.some((l) => l.startsWith(`cannot parse ${ps.config}: `)), t.lines.join('\n'));
  assert.ok(!t.lines.includes('✓ removed claude'), t.lines.join('\n'));
  assert.ok(t.lines.includes('✓ removed gemini'), t.lines.join('\n'));
  assert.equal(readFileSync(ps.config, 'utf8'), '{ broken\n');
  assert.ok(existsSync(join(ps.commandsDir!, 'bazinga.md')));
  assert.ok(!existsSync(t.paths('gemini').config));
  assert.deepEqual(manifest(t).map((e) => e.platform), ['claude']);
  assert.ok(existsSync(join(ps.scripts, 'hooks', 'journal.sh')), 'scripts kept while claude is still recorded');
});

test('uninstall of the last entry removes the manifest but keeps a data dir that holds other files', async () => {
  const t = setup();
  assert.equal(await run(cmd({ platforms: ['claude'], skills: false }), t.deps()), 0);
  const ps = t.paths('claude');
  writeFileSync(join(ps.data, 'notes.txt'), 'mine\n');
  assert.equal(await run(cmd({ cmd: 'uninstall', platforms: ['claude'] }), t.deps()), 0, t.lines.join('\n'));
  assert.ok(!existsSync(ps.manifest));
  assert.ok(!existsSync(ps.scripts));
  assert.equal(readFileSync(join(ps.data, 'notes.txt'), 'utf8'), 'mine\n');
});

test('uninstall of the last entry removes an emptied data dir', async () => {
  const t = setup();
  assert.equal(await run(cmd({ platforms: ['claude'], skills: false }), t.deps()), 0);
  assert.equal(await run(cmd({ cmd: 'uninstall', platforms: ['claude'] }), t.deps()), 0, t.lines.join('\n'));
  assert.ok(!existsSync(t.paths('claude').data));
});

test('uninstall --project removes only the project entry and prints the hint without -g', async () => {
  const t = setup();
  assert.equal(await run(cmd({ platforms: ['claude'], skills: false }), t.deps()), 0);
  assert.equal(await run(cmd({ platforms: ['claude'], project: true, skills: false }), t.deps()), 0);
  const local = t.paths('claude', { kind: 'project', dir: t.cwd });
  assert.ok(existsSync(local.config));
  t.lines.length = 0;
  const code = await run(cmd({ cmd: 'uninstall', platforms: ['claude'], project: true }), t.deps());
  assert.equal(code, 0, t.lines.join('\n'));
  assert.deepEqual(t.lines, [
    '✓ removed claude',
    `skills are not removed; to remove them run: npx skills remove ${SKILL_NAMES} -a claude-code`,
  ]);
  assert.ok(!existsSync(local.config));
  assert.ok(!existsSync(join(local.commandsDir!, 'bazinga.md')));
  assert.ok(existsSync(t.paths('claude').config), 'global config removed by a project uninstall');
  const m = manifest(t);
  assert.deepEqual(m.map((e) => [e.platform, e.scope]), [['claude', 'global']]);
});

test('uninstall of an entry with no recorded configs falls back to the platform config path', async () => {
  const t = setup();
  const ps = t.paths('claude');
  mkdirSync(join(t.home, '.claude'), { recursive: true });
  writeFileSync(ps.config, claude.renderConfig(null, ps.scripts));
  mkdirSync(ps.data, { recursive: true });
  writeFileSync(ps.manifest, JSON.stringify([
    { platform: 'claude', scope: 'global', projectDir: null, version: VERSION, files: [], configs: [] },
  ]));
  assert.equal(await run(cmd({ cmd: 'uninstall', platforms: ['claude'] }), t.deps()), 0, t.lines.join('\n'));
  assert.ok(!existsSync(ps.config), 'config with only our hooks still present');
  assert.ok(!existsSync(ps.manifest));
});

// ---------- pinned behaviour: status ----------

test('status with no manifest: one line, exit 0', async () => {
  const t = setup();
  assert.equal(await run(cmd({ cmd: 'status', platforms: null }), t.deps()), 0);
  assert.deepEqual(t.lines, ['no pasadena installs recorded']);
});

test('status reports a missing scripts dir, a missing command file and an unparsable config, exit 0', async () => {
  const t = setup();
  assert.equal(await run(cmd({ platforms: ['claude', 'gemini'], skills: false }), t.deps()), 0);
  const c = t.paths('claude');
  const g = t.paths('gemini');
  rmSync(c.scripts, { recursive: true });
  rmSync(join(c.commandsDir!, 'issue.md'));
  writeFileSync(g.config, '{ broken\n');
  t.lines.length = 0;
  assert.equal(await run(cmd({ cmd: 'status', platforms: null }), t.deps()), 0);
  assert.deepEqual(t.lines, [
    `claude global ${VERSION} missing ${c.scripts}`,
    `claude global ${VERSION} missing ${join(c.commandsDir!, 'issue.md')}`,
    `gemini global ${VERSION} missing ${g.scripts}`,
    `gemini global ${VERSION} missing ${g.config}`,
  ]);
});

// ---------- whole-branch review fixes: command files ----------

const WITH_COMMANDS = PLATFORMS.filter((p) => p !== 'codex');

// The full path of each command file the platform's adapter renders.
function commandPaths(t: ReturnType<typeof setup>, p: Platform, scope: Scope = { kind: 'global' }): string[] {
  const dir = t.paths(p, scope).commandsDir!;
  return ADAPTERS[p].renderCommands(SRC).map((f) => join(dir, f.path));
}

function entryFiles(t: ReturnType<typeof setup>, p: Platform): unknown[] {
  const e = manifest(t).find((x) => x.platform === p);
  assert.ok(e, `no manifest entry for ${p}`);
  return e!.files as unknown[];
}

test('install records a sha256 of each command file it writes', async () => {
  const t = setup();
  assert.equal(await run(cmd({ skills: false }), t.deps()), 0, t.lines.join('\n'));
  for (const p of PLATFORMS) {
    const want = commandPaths(t, p).map((path) => ({ path, sha256: sha256(readFileSync(path, 'utf8')) }));
    assert.deepEqual(entryFiles(t, p), want, p);
  }
});

for (const p of WITH_COMMANDS) {
  test(`${p}: install keeps a user's existing command file, records only ours, uninstall leaves it`, async () => {
    const t = setup();
    const [mine, ours] = commandPaths(t, p);
    mkdirSync(join(mine, '..'), { recursive: true });
    writeFileSync(mine, 'my own command\n');

    assert.equal(await run(cmd({ platforms: [p], skills: false }), t.deps()), 0, t.lines.join('\n'));
    assert.equal(readFileSync(mine, 'utf8'), 'my own command\n');
    assert.ok(
      t.lines.includes(`  kept existing ${mine} (not written by pasadena; use --force to replace)`),
      t.lines.join('\n'),
    );
    assert.ok(!t.lines.includes(`  commands ${mine}`), t.lines.join('\n'));
    assert.ok(t.lines.includes(`  commands ${ours}`), t.lines.join('\n'));
    assert.deepEqual(entryFiles(t, p), [{ path: ours, sha256: sha256(readFileSync(ours, 'utf8')) }]);

    t.lines.length = 0;
    assert.equal(await run(cmd({ cmd: 'uninstall', platforms: [p] }), t.deps()), 0, t.lines.join('\n'));
    assert.equal(readFileSync(mine, 'utf8'), 'my own command\n', 'uninstall deleted the user file');
    assert.ok(!existsSync(ours));
  });
}

test('install --force replaces a user command file and records it', async () => {
  const t = setup();
  const [mine] = commandPaths(t, 'claude');
  mkdirSync(join(mine, '..'), { recursive: true });
  writeFileSync(mine, 'my own command\n');
  assert.equal(await run(cmd({ platforms: ['claude'], skills: false, force: true }), t.deps()), 0, t.lines.join('\n'));
  const content = claude.renderCommands(SRC)[0].content;
  assert.equal(readFileSync(mine, 'utf8'), content);
  assert.ok(!t.lines.some((l) => l.startsWith('  kept existing')), t.lines.join('\n'));
  assert.ok((entryFiles(t, 'claude') as Array<{ path: string }>).some((f) => f.path === mine));
});

test('a command file the user changed after install is kept by the next install and not recorded', async () => {
  const t = setup();
  assert.equal(await run(cmd({ platforms: ['gemini'], skills: false }), t.deps()), 0);
  const [changed, ours] = commandPaths(t, 'gemini');
  writeFileSync(changed, 'edited by the user\n');
  t.lines.length = 0;
  assert.equal(await run(cmd({ platforms: ['gemini'], skills: false }), t.deps()), 0, t.lines.join('\n'));
  assert.equal(readFileSync(changed, 'utf8'), 'edited by the user\n');
  assert.ok(
    t.lines.includes(`  kept existing ${changed} (not written by pasadena; use --force to replace)`),
    t.lines.join('\n'),
  );
  assert.deepEqual(entryFiles(t, 'gemini'), [{ path: ours, sha256: sha256(readFileSync(ours, 'utf8')) }]);
});

test('uninstall keeps a command file changed since install and removes the unchanged one', async () => {
  const t = setup();
  assert.equal(await run(cmd({ platforms: ['cursor'], skills: false }), t.deps()), 0);
  const [changed, ours] = commandPaths(t, 'cursor');
  writeFileSync(changed, 'edited by the user\n');
  t.lines.length = 0;
  assert.equal(await run(cmd({ cmd: 'uninstall', platforms: ['cursor'] }), t.deps()), 0, t.lines.join('\n'));
  assert.ok(existsSync(changed), 'uninstall deleted a command file changed since install');
  assert.equal(readFileSync(changed, 'utf8'), 'edited by the user\n');
  assert.ok(!existsSync(ours));
  assert.ok(t.lines.includes(`  kept ${changed} (changed since install)`), t.lines.join('\n'));
  assert.ok(!existsSync(t.paths('cursor').config));
});

test('old manifest entries with string files still read: status ok, uninstall keeps the unverifiable files', async () => {
  const t = setup();
  assert.equal(await run(cmd({ platforms: ['claude'], skills: false }), t.deps()), 0);
  const files = commandPaths(t, 'claude');
  const mpath = t.paths('claude').manifest;
  const legacy = manifest(t).map((e) => ({ ...e, files }));
  writeFileSync(mpath, JSON.stringify(legacy, null, 2) + '\n');

  t.lines.length = 0;
  assert.equal(await run(cmd({ cmd: 'status', platforms: null }), t.deps()), 0);
  assert.deepEqual(t.lines, [`claude global ${VERSION} ok`]);

  rmSync(files[1]);
  t.lines.length = 0;
  assert.equal(await run(cmd({ cmd: 'status', platforms: null }), t.deps()), 0);
  assert.deepEqual(t.lines, [`claude global ${VERSION} missing ${files[1]}`]);

  t.lines.length = 0;
  assert.equal(await run(cmd({ cmd: 'uninstall', platforms: ['claude'] }), t.deps()), 0, t.lines.join('\n'));
  assert.ok(existsSync(files[0]), 'a file without a recorded sha was deleted');
  assert.ok(t.lines.includes(`  kept ${files[0]} (changed since install)`), t.lines.join('\n'));
  assert.ok(!existsSync(t.paths('claude').config));
  assert.ok(!existsSync(mpath));
});

// ---------- whole-branch review fixes: claude plugin check ----------

test('claude plugin check: the skills-only directory edition does not stop the install', async () => {
  const t = setup();
  writePlugins(t, JSON.stringify({ version: 2, plugins: { 'pasadena@pasadena-directory': [{ scope: 'user', installPath: skillsOnlyPlugin(t) }] } }));
  assert.equal(await run(cmd({ platforms: ['claude'], skills: false }), t.deps()), 0, t.lines.join('\n'));
  assert.ok(!t.lines.some((l) => l.startsWith('! claude')), t.lines.join('\n'));
  assert.ok(t.lines.includes('✓ claude'), t.lines.join('\n'));
  assert.equal(readFileSync(t.paths('claude').config, 'utf8'), claude.renderConfig(null, t.paths('claude').scripts));
});

test('claude plugin check: a full edition among several pasadena entries skips claude', async () => {
  const t = setup();
  writePlugins(t, JSON.stringify({
    version: 2,
    plugins: {
      'other@market': [{ scope: 'user', installPath: fullPlugin(t, 'other') }],
      'pasadena@pasadena-directory': [{ scope: 'user', installPath: skillsOnlyPlugin(t) }],
      'pasadena@pasadena': [{ scope: 'project', installPath: '/nowhere' }, { scope: 'user', installPath: fullPlugin(t) }],
    },
  }));
  assert.equal(await run(cmd({ platforms: ['claude'], skills: false }), t.deps()), 0);
  assert.ok(t.lines.some((l) => l.includes('pasadena plugin already installed; hooks would run twice')), t.lines.join('\n'));
  assert.ok(!existsSync(t.paths('claude').config));
});

test('claude plugin check: the version 1 shape (an object per plugin) is read too', async () => {
  const t = setup();
  writePlugins(t, JSON.stringify({ version: 1, plugins: { 'pasadena@pasadena': { installPath: fullPlugin(t) } } }));
  assert.equal(await run(cmd({ platforms: ['claude'], skills: false }), t.deps()), 0);
  assert.ok(t.lines.some((l) => l.includes('pasadena plugin already installed; hooks would run twice')), t.lines.join('\n'));
  assert.ok(!existsSync(t.paths('claude').config));
});

test('claude plugin check: only other plugins installed, claude is installed', async () => {
  const t = setup();
  writePlugins(t, JSON.stringify({ version: 2, plugins: { 'other@market': [{ scope: 'user', installPath: fullPlugin(t, 'other') }] } }));
  assert.equal(await run(cmd({ platforms: ['claude'], skills: false }), t.deps()), 0);
  assert.ok(!t.lines.some((l) => l.startsWith('! claude')), t.lines.join('\n'));
  assert.ok(existsSync(t.paths('claude').config));
});

const MAYBE = 'pasadena plugin may already be installed; use --force if it is the skills-only edition';

const UNSURE: Array<[string, string]> = [
  ['an entry without installPath', JSON.stringify({ version: 2, plugins: { 'pasadena@pasadena': [{ scope: 'user' }] } })],
  ['unparsable JSON', '{ "plugins": { "pasadena@pasadena": [ '],
  ['an unknown shape that names pasadena@', JSON.stringify({ plugins: ['pasadena@pasadena'] })],
];

for (const [name, text] of UNSURE) {
  test(`claude plugin check: ${name} skips claude with the may-already message; --force installs`, async () => {
    const t = setup();
    writePlugins(t, text);
    const ps = t.paths('claude');
    assert.equal(await run(cmd({ platforms: ['claude', 'gemini'], skills: false }), t.deps()), 0, t.lines.join('\n'));
    assert.ok(t.lines.includes(`! claude: ${MAYBE}`), t.lines.join('\n'));
    assert.ok(!existsSync(ps.config));
    assert.ok(t.lines.includes('✓ gemini'), t.lines.join('\n'));

    t.lines.length = 0;
    assert.equal(await run(cmd({ platforms: ['claude'], skills: false, force: true }), t.deps()), 0);
    assert.ok(existsSync(ps.config));
  });
}

test('claude plugin check: CLAUDE_CONFIG_DIR is where the plugin list and the config live', async () => {
  const t = setup();
  const cc = join(t.root, 'claude config');
  t.env.claudeConfigDir = cc;
  writePlugins(t, JSON.stringify({ plugins: { 'pasadena@pasadena': [{ installPath: fullPlugin(t) }] } }), cc);
  assert.equal(await run(cmd({ platforms: ['claude'], skills: false }), t.deps()), 0);
  assert.ok(t.lines.some((l) => l.includes('pasadena plugin already installed; hooks would run twice')), t.lines.join('\n'));

  t.lines.length = 0;
  assert.equal(await run(cmd({ platforms: ['claude'], skills: false, force: true }), t.deps()), 0, t.lines.join('\n'));
  assert.equal(readFileSync(join(cc, 'settings.json'), 'utf8'), claude.renderConfig(null, t.paths('claude').scripts));
  assert.ok(existsSync(join(cc, 'commands', 'bazinga.md')));
  assert.ok(!existsSync(join(t.home, '.claude', 'settings.json')));
});

// ---------- whole-branch review fixes: manifest robustness ----------

function goodEntry(t: ReturnType<typeof setup>, over: Record<string, unknown> = {}): Record<string, unknown> {
  return { platform: 'claude', scope: 'global', projectDir: null, version: VERSION, files: [], configs: [t.paths('claude').config], ...over };
}

const BAD_MANIFESTS: Array<[string, (t: ReturnType<typeof setup>) => string]> = [
  ['corrupt JSON', () => '[{"platform": "claude",'],
  ['an object instead of an array', () => '{}\n'],
  ['a number entry', () => '[1]\n'],
  ['an unknown platform', (t) => JSON.stringify([goodEntry(t, { platform: 'vim' })])],
  ['an unknown scope', (t) => JSON.stringify([goodEntry(t, { scope: 'machine' })])],
  ['a version with a path in it', (t) => JSON.stringify([goodEntry(t, { version: '../../..' })])],
  ['a version that is not semver', (t) => JSON.stringify([goodEntry(t, { version: '0.32' })])],
  ['files that is not an array', (t) => JSON.stringify([goodEntry(t, { files: 'x.md' })])],
  ['a file entry without a string path', (t) => JSON.stringify([goodEntry(t, { files: [{ path: 1, sha256: 'ab' }] })])],
  ['configs missing', (t) => { const e = goodEntry(t); delete e.configs; return JSON.stringify([e]); }],
];

for (const [name, make] of BAD_MANIFESTS) {
  for (const which of ['install', 'uninstall', 'status'] as const) {
    test(`manifest with ${name}: ${which} prints cannot parse <manifest>, exit 1, nothing touched`, async () => {
      const t = setup();
      const ps = t.paths('claude');
      const text = make(t);
      mkdirSync(ps.data, { recursive: true });
      writeFileSync(ps.manifest, text);
      const old = join(ps.data, '0.31.0', 'hooks');
      mkdirSync(old, { recursive: true });
      const c = which === 'status' ? cmd({ cmd: 'status', platforms: null }) : cmd({ cmd: which, platforms: ['claude'], skills: false });
      const code = await run(c, t.deps());
      assert.equal(code, 1, t.lines.join('\n'));
      assert.ok(t.lines.some((l) => l.startsWith(`cannot parse ${ps.manifest}: `)), t.lines.join('\n'));
      assert.equal(readFileSync(ps.manifest, 'utf8'), text);
      assert.ok(!existsSync(ps.config), 'config written despite a broken manifest');
      assert.ok(existsSync(old), 'a script dir was removed despite a broken manifest');
      assert.deepEqual(t.calls, []);
    });
  }
}

for (const version of ['1.2.3', '1.2.3-beta.1', '1.2.3+build.5', '10.20.30-rc-1']) {
  test(`manifest version ${version} is valid`, async () => {
    const t = setup();
    const ps = t.paths('claude');
    mkdirSync(ps.data, { recursive: true });
    writeFileSync(ps.manifest, JSON.stringify([goodEntry(t, { version })]));
    assert.equal(await run(cmd({ cmd: 'status', platforms: null }), t.deps()), 0, t.lines.join('\n'));
    assert.ok(!t.lines.some((l) => l.startsWith('cannot parse')), t.lines.join('\n'));
  });
}

test('uninstall keeps a recorded command file that is outside the platform commands dir', async () => {
  const t = setup();
  assert.equal(await run(cmd({ platforms: ['claude'], skills: false }), t.deps()), 0);
  const ps = t.paths('claude');
  const outside = join(t.home, 'notes', 'todo.md');
  const escape = `${ps.commandsDir}/../settings-notes.md`;
  const sibling = `${ps.commandsDir}-old/bazinga.md`;
  for (const f of [outside, escape, sibling]) {
    mkdirSync(join(f, '..'), { recursive: true });
    writeFileSync(f, 'keep me\n');
  }
  const m = manifest(t);
  const files = [...(m[0].files as unknown[]), ...[outside, escape, sibling].map((path) => ({ path, sha256: sha256('keep me\n') }))];
  writeFileSync(ps.manifest, JSON.stringify([{ ...m[0], files }], null, 2) + '\n');

  t.lines.length = 0;
  assert.equal(await run(cmd({ cmd: 'uninstall', platforms: ['claude'] }), t.deps()), 0, t.lines.join('\n'));
  for (const f of [outside, escape, sibling]) {
    assert.equal(readFileSync(f, 'utf8'), 'keep me\n', `${f} deleted`);
    assert.ok(t.lines.some((l) => l.includes(`kept ${f}`)), t.lines.join('\n'));
  }
  for (const f of commandPaths(t, 'claude')) assert.ok(!existsSync(f), `${f} still present`);
});

// ---------- whole-branch review fixes: dry run ----------

test('--dry-run for opencode prints would write plugin <path> as its entry line', async () => {
  const t = setup();
  assert.equal(await run(cmd({ platforms: ['opencode'], dryRun: true }), t.deps()), 0, t.lines.join('\n'));
  const ps = t.paths('opencode');
  const i = t.lines.indexOf(`would create ${ps.config}`);
  assert.ok(i !== -1, t.lines.join('\n'));
  assert.equal(t.lines[i + 1], `  would write plugin ${ps.config}`, t.lines.join('\n'));
  assert.deepEqual(walk(t.home), []);
});

test('--dry-run for opencode over an existing install still prints the plugin line', async () => {
  const t = setup();
  assert.equal(await run(cmd({ platforms: ['opencode'], skills: false }), t.deps()), 0);
  t.lines.length = 0;
  assert.equal(await run(cmd({ platforms: ['opencode'], dryRun: true }), t.deps()), 0, t.lines.join('\n'));
  const ps = t.paths('opencode');
  assert.equal(t.lines[t.lines.indexOf(`would modify ${ps.config}`) + 1], `  would write plugin ${ps.config}`, t.lines.join('\n'));
});
