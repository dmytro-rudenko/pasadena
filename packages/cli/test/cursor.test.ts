import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cursor } from '../src/adapters/cursor.ts';
import { hookCommand } from '../src/hooks.ts';
import { ParseError, type CommandSrc } from '../src/types.ts';

const SCRIPTS = '/data/pasadena/0.32.0';

type Entry = Record<string, unknown>;
type Config = { version?: unknown; hooks?: Record<string, Entry[]>; [k: string]: unknown };

const cmd = (script: string, args: string): string => hookCommand('cursor', SCRIPTS, { script, args });
const ours = (): Record<string, Entry[]> => ({
  sessionStart: [{ command: cmd('journal.sh', 'session-start') }, { command: cmd('reuse.sh', 'session-start') }],
  afterShellExecution: [{ command: cmd('journal.sh', 'commit') }],
});
const render = (existing: string | null, scripts = SCRIPTS): string => cursor.renderConfig(existing, scripts);
const parse = (text: string): Config => JSON.parse(text) as Config;

test('platform is cursor', () => {
  assert.equal(cursor.platform, 'cursor');
});

test('renderConfig on null builds version 1 with the three mapped hooks, in order', () => {
  const out = render(null);
  assert.ok(out.endsWith('\n'));
  assert.deepEqual(parse(out), { version: 1, hooks: ours() });
  assert.equal(out, JSON.stringify({ version: 1, hooks: ours() }, null, 2) + '\n');
});

test('renderConfig on an empty file behaves like null', () => {
  assert.equal(render(''), render(null));
});

test('commands carry the PASADENA_PLATFORM=cursor marker and the scripts dir verbatim', () => {
  const entries = Object.values(parse(render(null, '/a b/v')).hooks ?? {}).flat();
  assert.equal(entries.length, 3);
  for (const e of entries) {
    assert.deepEqual(Object.keys(e), ['command']);
    assert.match(String(e.command), /^PASADENA_PLATFORM=cursor bash "\/a b\/v\/hooks\/(journal|reuse)\.sh" (session-start|commit)$/);
  }
});

test('sync, nudge, stop and subagent hooks are not mapped to Cursor', () => {
  const text = render(null);
  assert.deepEqual(Object.keys(parse(text).hooks ?? {}), ['sessionStart', 'afterShellExecution']);
  assert.ok(!text.includes('sync.sh'));
  assert.ok(!text.includes('nudge.sh'));
  assert.ok(!text.includes('session-end'));
  assert.ok(!text.includes('stop-failure'));
  assert.ok(!text.includes('subagent-start'));
});

test('version is set to 1 only when absent', () => {
  assert.equal(parse(render('{"hooks":{}}')).version, 1);
  assert.equal(parse(render('{"version":2}')).version, 2);
  assert.equal(parse(render('{"version":1}')).version, 1);
});

test('foreign keys, events and entries are preserved and ours are appended after them', () => {
  const foreignStart: Entry = { command: './mine/start.sh', timeout: 5 };
  const foreignShell: Entry = { command: 'echo PASADENA_PLATFORM=cursor is just text' };
  const foreignStop: Entry = { command: './mine/stop.sh' };
  const existing = JSON.stringify({
    version: 1,
    model: 'x',
    hooks: { stop: [foreignStop], sessionStart: [foreignStart], afterShellExecution: [foreignShell] },
  });
  const out = parse(render(existing));
  assert.equal(out.model, 'x');
  assert.equal(out.version, 1);
  assert.deepEqual(out.hooks?.stop, [foreignStop]);
  assert.deepEqual(out.hooks?.sessionStart, [foreignStart, ...ours().sessionStart]);
  assert.deepEqual(out.hooks?.afterShellExecution, [foreignShell, ...ours().afterShellExecution]);
  assert.deepEqual(Object.keys(out.hooks ?? {}), ['stop', 'sessionStart', 'afterShellExecution']);
});

test('rendering twice gives the same text as rendering once', () => {
  const once = render(null);
  assert.equal(render(once), once);
  const foreign = JSON.stringify({ version: 1, hooks: { sessionStart: [{ command: './mine.sh' }] } });
  const withForeign = render(foreign);
  assert.equal(render(withForeign), withForeign);
});

test('rendering with a new scripts dir replaces our entries instead of duplicating them', () => {
  const next = '/data/pasadena/0.33.0';
  const out = parse(render(render(null), next));
  const expected = Object.fromEntries(
    Object.entries(ours()).map(([k, v]) => [k, v.map((e) => ({ command: String(e.command).replace(SCRIPTS, next) }))]),
  );
  assert.deepEqual(out.hooks, expected);
});

test('renderConfig throws ParseError, with the cannot parse message, on unparsable input', () => {
  assert.throws(() => render('// comment\n{}'), (e: unknown) => e instanceof ParseError && e.message.startsWith('cannot parse '));
  assert.throws(() => render('{"hooks":'), ParseError);
  assert.throws(() => render('[1]'), ParseError);
});

test('removeConfig on null returns null', () => {
  assert.equal(cursor.removeConfig(null), null);
});

test('removeConfig on a file that holds only our entries returns null', () => {
  assert.equal(cursor.removeConfig(render(null)), null);
});

test('removeConfig leaves exactly the foreign content, and render then remove restores it', () => {
  const original = {
    version: 1,
    model: 'x',
    hooks: {
      stop: [{ command: './mine/stop.sh' }],
      sessionStart: [{ command: './mine/start.sh', timeout: 5 }],
    },
  };
  const text = JSON.stringify(original, null, 2) + '\n';
  const removed = cursor.removeConfig(render(text));
  assert.notEqual(removed, null);
  assert.deepEqual(parse(removed as string), original);
  assert.equal(removed, text);
});

test('removeConfig drops event arrays that become empty and keeps those with foreign entries', () => {
  const foreign: Entry = { command: './mine/shell.sh' };
  const text = JSON.stringify({ version: 1, hooks: { afterShellExecution: [foreign] } });
  const removed = parse(cursor.removeConfig(render(text)) as string);
  assert.deepEqual(removed, { version: 1, hooks: { afterShellExecution: [foreign] } });
  assert.ok(!('sessionStart' in (removed.hooks ?? {})));
});

test('removeConfig drops an empty hooks object but keeps foreign top-level keys', () => {
  const removed = parse(cursor.removeConfig(render('{"version":1,"model":"x"}')) as string);
  assert.deepEqual(removed, { version: 1, model: 'x' });
});

test('removeConfig returns the existing text byte for byte when nothing of ours is found', () => {
  const foreign: Entry = { command: 'echo PASADENA_PLATFORM=cursor' };
  const texts = [
    JSON.stringify({ version: 1, hooks: { sessionStart: [foreign] } }), // marker only mid-string, compact formatting
    '{"version":1,   "model":"x"}',
    '{"version":1}', // not reduced to null: nothing of ours was removed
    '{}',
    '{ "hooks": {} }\n',
    '',
  ];
  for (const text of texts) assert.equal(cursor.removeConfig(text), text);
});

test('removeConfig returns null only when something of ours was removed and {} or {version:1} is left', () => {
  assert.equal(cursor.removeConfig(JSON.stringify({ hooks: ours() })), null);
  assert.equal(cursor.removeConfig(JSON.stringify({ version: 1, hooks: ours() })), null);
  assert.notEqual(cursor.removeConfig(JSON.stringify({ version: 2, hooks: ours() })), null);
});

test('a hooks value that is not an object is a ParseError on render and remove', () => {
  const text = '{"hooks":[]}';
  const message = 'cannot parse <hooks.json>: "hooks" is not an object';
  assert.throws(() => render(text), (e: unknown) => e instanceof ParseError && e.message === message);
  assert.throws(() => cursor.removeConfig(text), (e: unknown) => e instanceof ParseError && e.message === message);
});

test('a non-array value under any event is a ParseError on render and remove, never overwritten', () => {
  for (const event of ['sessionStart', 'afterShellExecution', 'stop']) {
    for (const value of ['./mine.sh', { command: './mine.sh' }, null, 5]) {
      const text = JSON.stringify({ version: 1, hooks: { [event]: value } });
      const message = `cannot parse <hooks.json>: "hooks.${event}" is not an array`;
      assert.throws(() => render(text), (e: unknown) => e instanceof ParseError && e.message === message);
      assert.throws(() => cursor.removeConfig(text), (e: unknown) => e instanceof ParseError && e.message === message);
    }
  }
});

const bazinga: CommandSrc = {
  name: 'bazinga',
  description: 'Backward-compatible alias for /pasadena',
  argumentHint: '[what you want to build]',
  body: '\n`/bazinga` is an alias for `/pasadena`. $ARGUMENTS\n',
};
const issue: CommandSrc = {
  name: 'issue',
  description: 'Take a GitHub issue into work',
  body: '\nWork on issue $ARGUMENTS.\n',
};

test('renderCommands emits one <name>.md per command, same shape as the Claude adapter', () => {
  assert.deepEqual(cursor.renderCommands([bazinga, issue]), [
    {
      path: 'bazinga.md',
      content:
        '---\ndescription: "Backward-compatible alias for /pasadena"\nargument-hint: "[what you want to build]"\n---\n' +
        bazinga.body,
    },
    {
      path: 'issue.md',
      content: '---\ndescription: "Take a GitHub issue into work"\n---\n' + issue.body,
    },
  ]);
});

test('renderCommands JSON-quotes description and argument-hint so YAML special characters survive', () => {
  const tricky: CommandSrc = { name: 'issue', description: 'Fix: a "bug" # now', argumentHint: '[#id: "x"]', body: 'b\n' };
  assert.deepEqual(cursor.renderCommands([tricky]), [
    { path: 'issue.md', content: '---\ndescription: "Fix: a \\"bug\\" # now"\nargument-hint: "[#id: \\"x\\"]"\n---\nb\n' },
  ]);
});

test('renderCommands never writes allowed-tools and returns [] for no commands', () => {
  for (const f of cursor.renderCommands([bazinga, issue])) assert.ok(!f.content.includes('allowed-tools'));
  assert.deepEqual(cursor.renderCommands([]), []);
});
