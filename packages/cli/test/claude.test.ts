import { test } from 'node:test';
import assert from 'node:assert/strict';
import { claude, renderMarkdownCommand } from '../src/adapters/claude.ts';
import { ParseError } from '../src/types.ts';
import type { CommandSrc } from '../src/types.ts';
import { stringifyJson } from '../src/fsops.ts';

const SCRIPTS = '/data/pasadena/0.32.0';

type Entry = { type: 'command'; command: string; timeout: number; async?: true };
type Group = { matcher?: string; hooks: Entry[] };
type Hooks = Record<string, Group[]>;

function cmd(script: string, args = ''): string {
  return `PASADENA_PLATFORM=claude bash "${SCRIPTS}/hooks/${script}"` + (args ? ` ${args}` : '');
}

function entry(script: string, args: string, timeout: number, async = false): Entry {
  const e: Entry = { type: 'command', command: cmd(script, args), timeout };
  if (async) e.async = true;
  return e;
}

// What an empty config must become: one group per HOOKS item, in HOOKS order.
const OURS: Hooks = {
  SessionStart: [
    { matcher: 'startup|resume|clear|compact|fork', hooks: [entry('journal.sh', 'session-start', 10)] },
    { matcher: 'startup|resume|clear|compact|fork', hooks: [entry('reuse.sh', 'session-start', 10)] },
    { matcher: 'startup', hooks: [entry('sync.sh', 'session-start', 30)] },
  ],
  SubagentStart: [{ hooks: [entry('reuse.sh', 'subagent-start', 10)] }],
  UserPromptSubmit: [{ hooks: [entry('nudge.sh', '', 5)] }],
  PostToolUse: [{ matcher: 'Bash|mcp__.*git', hooks: [entry('journal.sh', 'commit', 10, true)] }],
  SessionEnd: [
    { matcher: 'clear', hooks: [entry('journal.sh', 'session-end clear', 5)] },
    { matcher: 'logout|prompt_input_exit|other', hooks: [entry('journal.sh', 'session-end exit', 5)] },
  ],
  StopFailure: [
    { matcher: 'rate_limit|max_output_tokens|server_error|overloaded', hooks: [entry('journal.sh', 'stop-failure', 5, true)] },
  ],
};

const FOREIGN_POST: Group = { matcher: 'Edit', hooks: [{ type: 'command', command: 'echo edited', timeout: 3 }] };
const FOREIGN_NOTIFY: Group = { hooks: [{ type: 'command', command: 'notify-send claude', timeout: 2 }] };

function parse(text: string): Record<string, unknown> & { hooks?: Hooks } {
  return JSON.parse(text);
}

test('claude adapter identifies itself as the claude platform', () => {
  assert.equal(claude.platform, 'claude');
});

test('renderConfig on no existing file writes 9 hook entries across 6 events with the claude commands', () => {
  const out = parse(claude.renderConfig(null, SCRIPTS));
  assert.deepEqual(out, { hooks: OURS });
  assert.equal(Object.keys(out.hooks!).length, 6);
  assert.equal(Object.values(out.hooks!).flat().flatMap((g) => g.hooks).length, 9);
});

test('renderConfig treats an empty existing file like a missing one', () => {
  assert.deepEqual(parse(claude.renderConfig('', SCRIPTS)), { hooks: OURS });
});

test('renderConfig output is stringifyJson formatted (2-space JSON with a trailing newline)', () => {
  const text = claude.renderConfig(null, SCRIPTS);
  assert.equal(text, stringifyJson(JSON.parse(text)));
  assert.ok(text.endsWith('}\n'));
});

test('renderConfig keeps other top-level keys and foreign hooks, and appends ours after them', () => {
  const existing = stringifyJson({
    model: 'x',
    hooks: { PostToolUse: [FOREIGN_POST], Notification: [FOREIGN_NOTIFY] },
  });
  const out = parse(claude.renderConfig(existing, SCRIPTS));
  assert.equal(out.model, 'x');
  assert.deepEqual(out.hooks!.PostToolUse, [FOREIGN_POST, ...OURS.PostToolUse]);
  assert.deepEqual(out.hooks!.Notification, [FOREIGN_NOTIFY]);
  for (const event of Object.keys(OURS).filter((e) => e !== 'PostToolUse')) {
    assert.deepEqual(out.hooks![event], OURS[event], event);
  }
});

test('renderConfig keeps a foreign hook whose command only mentions the marker mid-string', () => {
  const lookalike: Group = { hooks: [{ type: 'command', command: 'echo PASADENA_PLATFORM=claude', timeout: 1 }] };
  const existing = stringifyJson({ hooks: { SessionStart: [lookalike] } });
  const out = parse(claude.renderConfig(existing, SCRIPTS));
  assert.deepEqual(out.hooks!.SessionStart, [lookalike, ...OURS.SessionStart]);
});

test('rendering twice gives the same text as rendering once', () => {
  const once = claude.renderConfig(null, SCRIPTS);
  assert.equal(claude.renderConfig(once, SCRIPTS), once);

  const foreign = stringifyJson({ model: 'x', hooks: { PostToolUse: [FOREIGN_POST] } });
  const onceF = claude.renderConfig(foreign, SCRIPTS);
  assert.equal(claude.renderConfig(onceF, SCRIPTS), onceF);
});

test('rendering with a new scripts dir replaces our old entries instead of duplicating them', () => {
  const old = claude.renderConfig(stringifyJson({ hooks: { PostToolUse: [FOREIGN_POST] } }), '/data/pasadena/0.31.0');
  const out = parse(claude.renderConfig(old, SCRIPTS));
  assert.deepEqual(out.hooks!.PostToolUse, [FOREIGN_POST, ...OURS.PostToolUse]);
  assert.deepEqual(out.hooks!.SessionStart, OURS.SessionStart);
  assert.ok(!JSON.stringify(out).includes('0.31.0'));
});

test('rendering drops our entries from a mixed group but keeps the foreign entry and the group matcher', () => {
  const foreignEntry: Entry = { type: 'command', command: 'echo keep', timeout: 4 };
  const mixed = stringifyJson({
    hooks: { SessionEnd: [{ matcher: 'clear', hooks: [foreignEntry, entry('journal.sh', 'session-end clear', 5)] }] },
  });
  const out = parse(claude.renderConfig(mixed, SCRIPTS));
  assert.deepEqual(out.hooks!.SessionEnd, [{ matcher: 'clear', hooks: [foreignEntry] }, ...OURS.SessionEnd]);
});

test('rendering over invalid JSON throws ParseError and names the problem', () => {
  assert.throws(() => claude.renderConfig('{ not json', SCRIPTS), (e: unknown) => {
    assert.ok(e instanceof ParseError);
    assert.match((e as Error).message, /^cannot parse /);
    return true;
  });
});

test('rendering over JSON that is not an object throws ParseError', () => {
  assert.throws(() => claude.renderConfig('[1,2]', SCRIPTS), ParseError);
});

test('removeConfig leaves only the foreign hooks and other keys', () => {
  const foreign = { model: 'x', hooks: { PostToolUse: [FOREIGN_POST], Notification: [FOREIGN_NOTIFY] } };
  const rendered = claude.renderConfig(stringifyJson(foreign), SCRIPTS);
  const removed = claude.removeConfig(rendered);
  assert.equal(removed, stringifyJson(foreign));
});

test('removeConfig keeps the foreign entry of a mixed group', () => {
  const foreignEntry: Entry = { type: 'command', command: 'echo keep', timeout: 4 };
  const mixed = stringifyJson({
    hooks: { SessionEnd: [{ matcher: 'clear', hooks: [foreignEntry, entry('journal.sh', 'session-end clear', 5)] }] },
  });
  const removed = claude.removeConfig(mixed);
  assert.equal(removed, stringifyJson({ hooks: { SessionEnd: [{ matcher: 'clear', hooks: [foreignEntry] }] } }));
});

test('removeConfig drops empty event arrays and an empty hooks object but keeps other keys', () => {
  const rendered = claude.renderConfig(stringifyJson({ model: 'x' }), SCRIPTS);
  assert.equal(claude.removeConfig(rendered), stringifyJson({ model: 'x' }));
});

test('removeConfig on a config that only we wrote returns null', () => {
  assert.equal(claude.removeConfig(claude.renderConfig(null, SCRIPTS)), null);
});

test('removeConfig on no existing file returns null', () => {
  assert.equal(claude.removeConfig(null), null);
});

test('removeConfig on a config with nothing of ours changes no content', () => {
  const foreign = { model: 'x', hooks: { PostToolUse: [FOREIGN_POST] } };
  assert.equal(claude.removeConfig(stringifyJson(foreign)), stringifyJson(foreign));
});

test('rendering over a non-array event throws ParseError naming the event', () => {
  const existing = JSON.stringify({ hooks: { PostToolUse: 'x' } });
  assert.throws(() => claude.renderConfig(existing, SCRIPTS), (e: unknown) => {
    assert.ok(e instanceof ParseError);
    assert.equal((e as Error).message, 'cannot parse <settings>: "hooks.PostToolUse" is not an array');
    return true;
  });
});

test('rendering over a non-array event we do not own also throws ParseError naming the event', () => {
  const existing = JSON.stringify({ hooks: { Notification: { not: 'an array' } } });
  assert.throws(() => claude.renderConfig(existing, SCRIPTS), (e: unknown) => {
    assert.ok(e instanceof ParseError);
    assert.equal((e as Error).message, 'cannot parse <settings>: "hooks.Notification" is not an array');
    return true;
  });
});

test('removeConfig over a non-array event throws ParseError naming the event', () => {
  const existing = JSON.stringify({ hooks: { PostToolUse: 'x' } });
  assert.throws(() => claude.removeConfig(existing), (e: unknown) => {
    assert.ok(e instanceof ParseError);
    assert.equal((e as Error).message, 'cannot parse <settings>: "hooks.PostToolUse" is not an array');
    return true;
  });
});

test('removeConfig on {"hooks":{}} returns the text unchanged instead of deleting the file', () => {
  const existing = '{"hooks":{}}';
  assert.equal(claude.removeConfig(existing), existing);
});

test('removeConfig on an empty object returns the text unchanged', () => {
  assert.equal(claude.removeConfig('{}'), '{}');
});

test('removeConfig on a file with nothing of ours returns it byte for byte, not reformatted', () => {
  const existing = '{"model":"x",  "hooks":{"PostToolUse":[{"matcher":"Edit","hooks":[{"type":"command","command":"echo edited"}]}]}}\n';
  assert.equal(claude.removeConfig(existing), existing);
});

test('removeConfig on a foreign event with an empty array keeps it, since none of it is ours', () => {
  const existing = '{"hooks":{"Notification":[]}}';
  assert.equal(claude.removeConfig(existing), existing);
});

test('removeConfig on ours plus a foreign empty array removes only ours and returns the JSON, not null', () => {
  const existing = claude.renderConfig(stringifyJson({ hooks: { Notification: [] } }), SCRIPTS);
  assert.equal(claude.removeConfig(existing), stringifyJson({ hooks: { Notification: [] } }));
});

const BAZINGA: CommandSrc = {
  name: 'bazinga',
  description: 'Backward-compatible alias for /pasadena',
  argumentHint: '[what you want to build]',
  body: '\n`/bazinga` is an alias for `/pasadena`.\n\nSecond line.\n',
};
const ISSUE: CommandSrc = {
  name: 'issue',
  description: 'Take a GitHub issue into work through the Pasadena workflow',
  body: '\nWork on the issue.\n',
};

test('renderCommands writes <name>.md with description and quoted argument-hint frontmatter, then the body', () => {
  assert.deepEqual(claude.renderCommands([BAZINGA]), [
    {
      path: 'bazinga.md',
      content:
        '---\ndescription: "Backward-compatible alias for /pasadena"\nargument-hint: "[what you want to build]"\n---\n' +
        '\n`/bazinga` is an alias for `/pasadena`.\n\nSecond line.\n',
    },
  ]);
});

test('renderCommands omits the argument-hint line when there is none and never writes allowed-tools', () => {
  const [out] = claude.renderCommands([ISSUE]);
  assert.equal(
    out.content,
    '---\ndescription: "Take a GitHub issue into work through the Pasadena workflow"\n---\n\nWork on the issue.\n',
  );
  assert.ok(!out.content.includes('argument-hint'));
  assert.ok(!out.content.includes('allowed-tools'));
});

test('renderCommands renders both commands in the order given', () => {
  const out = claude.renderCommands([BAZINGA, { ...ISSUE, argumentHint: '<issue number>' }]);
  assert.deepEqual(
    out.map((f) => f.path),
    ['bazinga.md', 'issue.md'],
  );
  assert.ok(out[1].content.startsWith('---\ndescription: "Take a GitHub issue'));
  assert.ok(out[1].content.includes('\nargument-hint: "<issue number>"\n---\n'));
});

test('renderCommands is renderMarkdownCommand with the argument hint on', () => {
  const [out] = claude.renderCommands([BAZINGA]);
  assert.equal(out.content, renderMarkdownCommand(BAZINGA, { argumentHint: true }));
});

test('renderMarkdownCommand writes description and argument-hint as JSON-quoted strings that stay YAML-safe', () => {
  const tricky: CommandSrc = {
    name: 'issue',
    description: 'Say "hi": now # not a comment',
    argumentHint: '[a: b] "c"',
    body: 'Body\n',
  };
  assert.equal(
    renderMarkdownCommand(tricky, { argumentHint: true }),
    '---\ndescription: "Say \\"hi\\": now # not a comment"\nargument-hint: "[a: b] \\"c\\""\n---\nBody\n',
  );
});

test('renderMarkdownCommand with argumentHint off omits the argument-hint line even when the command has one', () => {
  assert.equal(
    renderMarkdownCommand(BAZINGA, { argumentHint: false }),
    '---\ndescription: "Backward-compatible alias for /pasadena"\n---\n' + BAZINGA.body,
  );
});

test('renderMarkdownCommand with argumentHint on but no hint on the command omits the line', () => {
  assert.equal(
    renderMarkdownCommand(ISSUE, { argumentHint: true }),
    '---\ndescription: "Take a GitHub issue into work through the Pasadena workflow"\n---\n' + ISSUE.body,
  );
});

test('a group that is not an object, or has no hooks array, is kept as it is by render and remove', () => {
  const odd = ['raw', null, { matcher: 'Edit' }, { hooks: 'not an array' }];
  const existing = stringifyJson({ hooks: { PostToolUse: odd } });
  const rendered = claude.renderConfig(existing, SCRIPTS);
  assert.deepEqual(parse(rendered).hooks!.PostToolUse.slice(0, 4), odd);
  assert.equal(claude.removeConfig(rendered), existing);
});

for (const hooks of [[], 'x', 3, true]) {
  test(`"hooks": ${JSON.stringify(hooks)} is not an object: render and remove throw ParseError`, () => {
    const existing = JSON.stringify({ hooks });
    for (const call of [() => claude.renderConfig(existing, SCRIPTS), () => claude.removeConfig(existing)]) {
      assert.throws(call, (e: unknown) => {
        assert.ok(e instanceof ParseError);
        assert.equal((e as Error).message, 'cannot parse <settings>: "hooks" is not an object');
        return true;
      });
    }
  });
}

test('"hooks": null renders like no hooks at all', () => {
  assert.equal(claude.renderConfig('{"hooks":null}', SCRIPTS), claude.renderConfig(null, SCRIPTS));
});
