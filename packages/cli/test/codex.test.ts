import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir, homedir } from 'node:os';
import { join } from 'node:path';
import { codex } from '../src/adapters/codex.ts';
import { HOOKS, hookCommand, isOurs } from '../src/hooks.ts';
import { ParseError, type CommandSrc } from '../src/types.ts';

const BEGIN = '# >>> pasadena >>>';
const END = '# <<< pasadena <<<';
const SCRIPTS = '/data/pasadena/0.32.0';

// The lines of our block between the markers, without blank lines and comments.
function blockLines(text: string): string[] {
  const lines = text.split('\n');
  const i = lines.indexOf(BEGIN);
  const j = lines.indexOf(END);
  assert.ok(i !== -1 && j > i, 'output has our begin and end markers');
  return lines.slice(i + 1, j).filter((l) => l.trim() !== '' && !l.trim().startsWith('#'));
}

// Reads a TOML basic string `<key> = "..."` the way a TOML parser does for the two
// escapes we allow (\\ and \"); the closing quote must end the line.
function tomlBasicString(line: string, key: string): string {
  const prefix = `${key} = "`;
  assert.ok(line.startsWith(prefix), `expected a \`${key} = "…"\` line, got: ${line}`);
  let out = '';
  let i = prefix.length;
  for (; i < line.length; i++) {
    const ch = line[i];
    if (ch === '\\') {
      const next = line[++i];
      assert.ok(next === '\\' || next === '"', `unsupported escape \\${next} in: ${line}`);
      out += next;
    } else if (ch === '"') {
      break;
    } else {
      out += ch;
    }
  }
  assert.equal(i, line.length - 1, `closing quote must end the line: ${line}`);
  return out;
}

function commandsOf(text: string): string[] {
  return blockLines(text)
    .filter((l) => l.startsWith('command = '))
    .map((l) => tomlBasicString(l, 'command'));
}

// Expected lines written out literally from the plan, independent of hookCommand.
function table(event: string, matcher: string | null, script: string, args: string, timeout: number): string[] {
  const command = `command = "PASADENA_PLATFORM=codex bash \\"${SCRIPTS}/hooks/${script}\\"${args ? ' ' + args : ''}"`;
  return [
    `[[hooks.${event}]]`,
    ...(matcher === null ? [] : [`matcher = "${matcher}"`]),
    `[[hooks.${event}.hooks]]`,
    'type = "command"',
    command,
    `timeout = ${timeout}`,
  ];
}

const EXPECTED_BLOCK: string[] = [
  ...table('SessionStart', 'startup|resume|clear|compact|fork', 'journal.sh', 'session-start', 10),
  ...table('SessionStart', 'startup|resume|clear|compact|fork', 'reuse.sh', 'session-start', 10),
  ...table('SessionStart', 'startup', 'sync.sh', 'session-start', 30),
  ...table('SubagentStart', null, 'reuse.sh', 'subagent-start', 10),
  ...table('UserPromptSubmit', null, 'nudge.sh', '', 5),
  ...table('PostToolUse', null, 'journal.sh', 'commit', 10),
  ...table('SessionEnd', null, 'journal.sh', 'session-end exit', 5),
];

// HOOKS items that Codex gets: StopFailure dropped, SessionEnd keeps only the exit item.
const MAPPED = HOOKS.filter((h) => h.event !== 'StopFailure' && !(h.event === 'SessionEnd' && h.args !== 'session-end exit'));

const FOREIGN = 'model = "o3"\napproval_policy = "never"\n\n[projects."/work/app"]\ntrust_level = "trusted"\n';

test('empty config gets one pasadena block holding exactly the 7 Codex hook tables', () => {
  for (const existing of [null, '']) {
    const out = codex.renderConfig(existing, SCRIPTS);
    assert.ok(out.startsWith(`${BEGIN}\n`), 'block opens the file');
    assert.ok(out.endsWith(`${END}\n`), 'block closes the file with a newline');
    assert.equal(out.split('\n').filter((l) => l === BEGIN).length, 1);
    assert.equal(out.split('\n').filter((l) => l === END).length, 1);
    assert.deepEqual(blockLines(out), EXPECTED_BLOCK);
  }
});

test('the block has SessionStart x3, SubagentStart, UserPromptSubmit, PostToolUse, SessionEnd x1 in HOOKS order', () => {
  const out = codex.renderConfig(null, SCRIPTS);
  const events = blockLines(out)
    .filter((l) => /^\[\[hooks\.[A-Za-z]+\]\]$/.test(l))
    .map((l) => l.slice('[[hooks.'.length, -2));
  assert.deepEqual(events, [
    'SessionStart',
    'SessionStart',
    'SessionStart',
    'SubagentStart',
    'UserPromptSubmit',
    'PostToolUse',
    'SessionEnd',
  ]);
  assert.equal(blockLines(out).filter((l) => l === '[[hooks.SessionStart.hooks]]').length, 3);
});

test('StopFailure, the session-end clear item, async and the Claude matchers are left out', () => {
  const out = codex.renderConfig(null, SCRIPTS);
  assert.ok(!out.includes('StopFailure'));
  assert.ok(!out.includes('stop-failure'));
  assert.ok(!out.includes('rate_limit'));
  assert.ok(!out.includes('session-end clear'));
  assert.ok(!out.includes('async'));
  assert.ok(!out.includes('Bash|mcp__'));
  assert.ok(!out.includes('logout|prompt_input_exit|other'));
  const lines = blockLines(out);
  const at = (header: string) => lines.indexOf(header);
  // PostToolUse and SessionEnd tables go straight from the table header to the inner header: no matcher.
  assert.equal(lines[at('[[hooks.PostToolUse]]') + 1], '[[hooks.PostToolUse.hooks]]');
  assert.equal(lines[at('[[hooks.SessionEnd]]') + 1], '[[hooks.SessionEnd.hooks]]');
});

test('every command is a pasadena marker command for codex and equals hookCommand', () => {
  const commands = commandsOf(codex.renderConfig(null, SCRIPTS));
  assert.equal(commands.length, 7);
  assert.ok(commands.every((c) => isOurs(c)));
  assert.deepEqual(
    commands,
    MAPPED.map((h) => hookCommand('codex', SCRIPTS, h)),
  );
});

test('a foreign model line above stays byte-identical and the block is appended after one blank line', () => {
  const existing = 'model = "o3"\n';
  const out = codex.renderConfig(existing, SCRIPTS);
  assert.ok(out.startsWith(`model = "o3"\n\n${BEGIN}\n`));
  assert.ok(out.endsWith(`${END}\n`));
  assert.deepEqual(blockLines(out), EXPECTED_BLOCK);

  const bigger = codex.renderConfig(FOREIGN, SCRIPTS);
  assert.ok(bigger.startsWith(`${FOREIGN}\n${BEGIN}\n`));
  assert.deepEqual(blockLines(bigger), EXPECTED_BLOCK);
});

test('foreign [[hooks.<Event>]] tables are neither refused nor touched', () => {
  const existing =
    '[[hooks.PreToolUse]]\nmatcher = "Bash"\n[[hooks.PreToolUse.hooks]]\ntype = "command"\ncommand = "echo hi"\ntimeout = 3\n';
  const out = codex.renderConfig(existing, SCRIPTS);
  assert.ok(out.startsWith(`${existing}\n${BEGIN}\n`));
  assert.equal(codex.removeConfig(out), existing);
});

test('renderConfig is idempotent', () => {
  for (const existing of [null, 'model = "o3"\n', FOREIGN]) {
    const once = codex.renderConfig(existing, SCRIPTS);
    const twice = codex.renderConfig(once, SCRIPTS);
    assert.equal(twice, once);
    assert.equal(twice.split('\n').filter((l) => l === BEGIN).length, 1);
  }
});

test('rendering again with another scripts dir replaces our block and keeps foreign text', () => {
  const old = codex.renderConfig(FOREIGN, '/data/pasadena/0.31.0');
  const out = codex.renderConfig(old, SCRIPTS);
  assert.ok(!out.includes('0.31.0'));
  assert.ok(out.startsWith(`${FOREIGN}\n${BEGIN}\n`));
  assert.deepEqual(blockLines(out), EXPECTED_BLOCK);
  assert.equal(out, codex.renderConfig(FOREIGN, SCRIPTS));
});

test('removeConfig restores the foreign text byte for byte', () => {
  for (const foreign of ['model = "o3"\n', FOREIGN]) {
    const installed = codex.renderConfig(foreign, SCRIPTS);
    assert.notEqual(installed, foreign);
    assert.equal(codex.removeConfig(installed), foreign);
  }
});

test('removeConfig leaves a config without our block unchanged', () => {
  assert.equal(codex.removeConfig(FOREIGN), FOREIGN);
});

test('removeConfig returns null when nothing but our block, or only blank text, is left', () => {
  assert.equal(codex.removeConfig(codex.renderConfig(null, SCRIPTS)), null);
  assert.equal(codex.removeConfig(null), null);
  assert.equal(codex.removeConfig(''), null);
  assert.equal(codex.removeConfig('\n\n'), null);
  assert.equal(codex.removeConfig(`\n\n${codex.renderConfig(null, SCRIPTS)}`), null);
});

test('renderCommands returns [] for codex, with or without commands', () => {
  const cmds: CommandSrc[] = [
    { name: 'bazinga', description: 'd', body: 'b\n' },
    { name: 'issue', description: 'd', argumentHint: '<n>', body: 'b\n' },
  ];
  assert.deepEqual(codex.renderCommands(cmds), []);
  assert.deepEqual(codex.renderCommands([]), []);
});

test('the adapter is the codex platform', () => {
  assert.equal(codex.platform, 'codex');
});

const REFUSED: Array<[string, string]> = [
  ['inline table', 'hooks = {}\n'],
  ['inline table with content', 'hooks = { SessionStart = [] }\n'],
  ['no spaces around =', 'hooks={}\n'],
  ['indented', 'model = "o3"\n  hooks = {}\n'],
  ['plain [hooks] table', '[hooks]\n'],
  ['plain [hooks] table with surrounding whitespace', 'model = "o3"\n  [hooks]  \nfoo = 1\n'],
  ['plain [hooks] table with a trailing comment', '[hooks] # my hooks\n'],
  ['plain [hooks] table with spaces inside the brackets', '[ hooks ]\n'],
  ['single-bracket [hooks.SessionStart] table', '[hooks.SessionStart]\nmatcher = "x"\n'],
  ['single-bracket [hooks.SessionStart.hooks] table with a comment', 'model = "o3"\n[hooks.SessionStart.hooks] # mine\n'],
  ['single-bracket table with a quoted hooks', '["hooks".SessionStart]\n'],
  ['dotted key hooks.SessionStart', 'hooks.SessionStart = []\n'],
  ['dotted key with spaces around the dot', 'hooks . SessionStart = []\n'],
  ['indented dotted key', 'model = "o3"\n  hooks.SessionStart.matcher = "x"\n'],
  ['quoted key "hooks"', '"hooks" = {}\n'],
  ["single-quoted key 'hooks'", "'hooks' = {}\n"],
  ['quoted dotted key "hooks".SessionStart', '"hooks".SessionStart = []\n'],
  ['hooks line after a multi-line string has closed', 'notes = """\nx\n"""\nhooks = {}\n'],
  ['hooks line after a one-line triple-quoted string', 'notes = """one line"""\nhooks = {}\n'],
  ['hooks line after a literal multi-line string has closed', "notes = '''\nx\n'''\n[hooks]\n"],
  ['hooks line after a comment that mentions triple quotes', '# """ not a string\nhooks = {}\n'],
  ['root-level dotted key after a blank line and before any table', 'model = "o3"\n\nhooks.SessionStart = []\n\n[features]\nx = 1\n'],
  ['root-level hooks key followed by a table', 'hooks = {}\n[features]\nx = 1\n'],
  ['root-level hooks key after a comment line', '# my hooks\nhooks = {}\n'],
  ['[hooks.SessionStart] table after another table', '[features]\nx = 1\n[hooks.SessionStart]\n'],
  ['[hooks] table after an array table', '[[hooks.PreToolUse]]\nmatcher = "Bash"\n[hooks]\n'],
  ['root-level hooks key after a multi-line array of arrays', 'matrix = [\n  [1],\n  [2],\n]\nhooks = {}\n'],
];

for (const [label, existing] of REFUSED) {
  test(`existing ${label} → ParseError and no duplicate-key TOML`, () => {
    assert.throws(
      () => codex.renderConfig(existing, SCRIPTS),
      (e: unknown) =>
        e instanceof ParseError &&
        /^cannot parse .+: hooks is defined inline; move it to \[\[hooks\.<Event>\]\] tables$/.test(e.message),
    );
  });
}

test('inline hooks outside our block still refuse when our block is present too', () => {
  const existing = `hooks = {}\n\n${codex.renderConfig(null, SCRIPTS)}`;
  assert.throws(() => codex.renderConfig(existing, SCRIPTS), ParseError);
});

const MULTILINE: Array<[string, string]> = [
  ['basic', 'notes = """\nhooks = {}\n[hooks]\nhooks.SessionStart = []\n"hooks" = 1\n"""\n'],
  ['literal', "notes = '''\nhooks = {}\n[hooks.SessionStart]\n'''\n"],
  ['basic, with a comment after the opening quotes', 'notes = """ # c\nhooks = {}\n"""\n'],
];

for (const [label, existing] of MULTILINE) {
  test(`a hooks line inside a ${label} multi-line string does not trigger the refusal`, () => {
    const out = codex.renderConfig(existing, SCRIPTS);
    assert.ok(out.startsWith(`${existing}\n${BEGIN}\n`));
    assert.deepEqual(blockLines(out), EXPECTED_BLOCK);
    assert.equal(codex.removeConfig(out), existing);
  });
}

const UNDER_A_TABLE: Array<[string, string]> = [
  ['[features] hooks = false', '[features]\nhooks = false\n'],
  ['[features] hooks = false after root keys', 'model = "o3"\n\n[features]\nhooks = false\n'],
  ['[tui] hooks = true', '[tui]\nhooks = true\n'],
  ['[features] with a dotted hooks.x key', '[features]\nhooks.SessionStart = []\n'],
  ['[features] with a quoted "hooks" key', '[features]\n"hooks" = false\n'],
  ['[[hooks.PreToolUse]] with a hooks key', '[[hooks.PreToolUse]]\nhooks = 1\n'],
  ['a table whose header is followed by a comment', '[features] # flags\nhooks = false\n'],
  ['a dotted table [a.b]', '[a.b]\nhooks = false\n'],
  ['a multi-line array of arrays under a table', '[features]\nmatrix = [\n  [1],\n  [2],\n]\nhooks = false\n'],
];

for (const [label, existing] of UNDER_A_TABLE) {
  test(`hooks key under ${label} is accepted and render then remove restores the file`, () => {
    const out = codex.renderConfig(existing, SCRIPTS);
    assert.ok(out.startsWith(`${existing}\n${BEGIN}\n`));
    assert.deepEqual(blockLines(out), EXPECTED_BLOCK);
    assert.equal(codex.removeConfig(out), existing);
  });
}

test('foreign [[hooks.<Event>]] arrays of tables with a comment or spaces are still accepted', () => {
  const existing = '[[hooks.PreToolUse]] # mine\nmatcher = "Bash"\n[[ hooks.PreToolUse.hooks ]]\ntype = "command"\ncommand = "echo hi"\n';
  const out = codex.renderConfig(existing, SCRIPTS);
  assert.ok(out.startsWith(`${existing}\n${BEGIN}\n`));
});

test('tables and keys that merely start with "hooks" are accepted', () => {
  const lookalike = 'hooks-extra = 1\n"hooks_dir" = 2\n[hooks-extra]\nx = 1\n[hookstuff]\ny = 2\n[hooks_dir.sub]\nz = 3\n';
  const out = codex.renderConfig(lookalike, SCRIPTS);
  assert.ok(out.startsWith(`${lookalike}\n${BEGIN}\n`));
  assert.equal(codex.removeConfig(out), lookalike);
});

test('a hooks line inside our own block does not count, and keys that merely start with "hooks" are fine', () => {
  const insideOurs = `${BEGIN}\nhooks = {}\n${END}\n`;
  assert.deepEqual(blockLines(codex.renderConfig(insideOurs, SCRIPTS)), EXPECTED_BLOCK);
  const lookalike = 'hooks_dir = "x"\n# hooks = {}\n';
  const out = codex.renderConfig(lookalike, SCRIPTS);
  assert.ok(out.startsWith(`${lookalike}\n${BEGIN}\n`));
});

test('a " in the scripts path is escaped as \\" in the TOML string', () => {
  const scripts = '/tmp/a"b';
  const out = codex.renderConfig(null, scripts);
  assert.ok(
    out.split('\n').includes('command = "PASADENA_PLATFORM=codex bash \\"/tmp/a\\"b/hooks/journal.sh\\" session-start"'),
    out,
  );
  assert.deepEqual(
    commandsOf(out),
    MAPPED.map((h) => hookCommand('codex', scripts, h)),
  );
});

test('a \\ in the scripts path is escaped as \\\\ in the TOML string', () => {
  const scripts = '/tmp/back\\slash';
  const out = codex.renderConfig(null, scripts);
  assert.ok(
    out
      .split('\n')
      .includes('command = "PASADENA_PLATFORM=codex bash \\"/tmp/back\\\\slash/hooks/journal.sh\\" session-start"'),
    out,
  );
  assert.deepEqual(
    commandsOf(out),
    MAPPED.map((h) => hookCommand('codex', scripts, h)),
  );
});

test('escaping keeps install then remove byte-exact', () => {
  const installed = codex.renderConfig(FOREIGN, '/tmp/we"ird\\dir');
  assert.equal(codex.removeConfig(installed), FOREIGN);
});

// Optional: the real Codex loader accepts what we write. Skipped when the binary is absent.
const CODEX_BIN = join(process.env.HOME ?? homedir(), '.cache/pasadena-accept/node_modules/.bin/codex');

function codexConfigLoad(config: string): { status: string; parse: unknown; model: unknown } {
  const home = mkdtempSync(join(tmpdir(), 'pasadena-codex-'));
  try {
    mkdirSync(join(home, '.codex'));
    writeFileSync(join(home, '.codex', 'config.toml'), config);
    const env: NodeJS.ProcessEnv = { ...process.env, HOME: home };
    delete env.CODEX_HOME;
    // doctor exits 1 here without credentials; only config.load matters.
    const r = spawnSync(CODEX_BIN, ['doctor', '--json'], { env, encoding: 'utf8', timeout: 60_000 });
    const load = JSON.parse(r.stdout).checks['config.load'];
    return { status: load.status, parse: load.details?.['config.toml parse'], model: load.details?.model };
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
}

test('codex doctor loads a config with our block and a foreign model line', { skip: !existsSync(CODEX_BIN) }, () => {
  const loaded = codexConfigLoad(codex.renderConfig('model = "o3"\n', SCRIPTS));
  assert.deepEqual(loaded, { status: 'ok', parse: 'ok', model: 'o3' });
});

test('codex doctor loads a config whose scripts path needs escaping', { skip: !existsSync(CODEX_BIN) }, () => {
  const loaded = codexConfigLoad(codex.renderConfig('model = "o3"\n', '/tmp/we"ird\\dir'));
  assert.deepEqual(loaded, { status: 'ok', parse: 'ok', model: 'o3' });
});

test('an escaped quote inside a one-line basic string does not end it, so a root hooks key after it still refuses', () => {
  assert.throws(() => codex.renderConfig('a = "\\"{"\nhooks = {}\n', SCRIPTS), ParseError);
});

test('an escaped quote inside a multi-line basic string does not close it, so a hooks line inside is accepted', () => {
  const existing = 'notes = """\n\\"""\nhooks = {}\n"""\n';
  const out = codex.renderConfig(existing, SCRIPTS);
  assert.ok(out.startsWith(`${existing}\n${BEGIN}\n`));
  assert.equal(codex.removeConfig(out), existing);
});

test('a backslash in a literal string escapes nothing, so a root hooks key after it still refuses', () => {
  assert.throws(() => codex.renderConfig("a = ['\\']\nhooks = {}\n", SCRIPTS), ParseError);
});

test('a closing bracket never takes the nesting depth below zero', () => {
  assert.throws(() => codex.renderConfig('a = ]\nhooks = {}\n', SCRIPTS), ParseError);
});
