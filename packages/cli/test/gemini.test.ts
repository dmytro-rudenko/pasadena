import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gemini } from '../src/adapters/gemini.ts';
import { ParseError } from '../src/types.ts';
import type { CommandSrc } from '../src/types.ts';

const SCRIPTS = '/data/pasadena/0.32.0';

type Entry = { name?: string; type: string; command: string; timeout: number; async?: boolean };
type Group = { matcher?: string; hooks: Entry[] };
type Settings = { hooks?: Record<string, Group[]>; [key: string]: unknown };

function cmd(script: string, args = '', scripts = SCRIPTS): string {
  return `PASADENA_PLATFORM=gemini bash "${scripts}/hooks/${script}"` + (args ? ` ${args}` : '');
}

function group(matcher: string | undefined, name: string, command: string, timeout: number): Group {
  const entry: Entry = { name, type: 'command', command, timeout };
  return matcher === undefined ? { hooks: [entry] } : { matcher, hooks: [entry] };
}

// Exactly what the plan's event map yields from HOOKS, in HOOKS order.
function expectedHooks(scripts = SCRIPTS): Record<string, Group[]> {
  return {
    SessionStart: [
      group('startup|resume|clear', 'pasadena-journal-session-start', cmd('journal.sh', 'session-start', scripts), 10000),
      group('startup|resume|clear', 'pasadena-reuse-session-start', cmd('reuse.sh', 'session-start', scripts), 10000),
      group('startup', 'pasadena-sync-session-start', cmd('sync.sh', 'session-start', scripts), 30000),
    ],
    BeforeAgent: [group(undefined, 'pasadena-nudge-run', cmd('nudge.sh', '', scripts), 5000)],
    AfterTool: [group('run_shell_command', 'pasadena-journal-commit', cmd('journal.sh', 'commit', scripts), 10000)],
    SessionEnd: [group(undefined, 'pasadena-journal-session-end', cmd('journal.sh', 'session-end exit', scripts), 5000)],
  };
}

function parse(text: string): Settings {
  return JSON.parse(text) as Settings;
}

function entries(s: Settings): Entry[] {
  return Object.values(s.hooks ?? {}).flatMap((groups) => groups.flatMap((g) => g.hooks));
}

const FOREIGN_AFTER_TOOL: Group = {
  matcher: 'write_file',
  hooks: [{ name: 'my-fmt', type: 'command', command: 'prettier --write', timeout: 3000 }],
};
const FOREIGN_BEFORE_TOOL: Group = {
  matcher: 'run_shell_command',
  hooks: [{ type: 'command', command: 'echo before', timeout: 1000 }],
};
const FOREIGN_SESSION_START: Group = {
  hooks: [{ name: 'theirs', type: 'command', command: 'echo hi', timeout: 2000 }],
};

function foreignSettings(): string {
  return JSON.stringify(
    {
      theme: 'dark',
      hooks: {
        BeforeTool: [FOREIGN_BEFORE_TOOL],
        AfterTool: [FOREIGN_AFTER_TOOL],
        SessionStart: [FOREIGN_SESSION_START],
      },
      ui: { footer: { hideCWD: true } },
    },
    null,
    2,
  );
}

test('renderConfig on no file writes exactly four events with six entries, timeouts in ms and pasadena names', () => {
  const out = parse(gemini.renderConfig(null, SCRIPTS));
  assert.deepEqual(Object.keys(out), ['hooks']);
  assert.deepEqual(Object.keys(out.hooks!), ['SessionStart', 'BeforeAgent', 'AfterTool', 'SessionEnd']);
  assert.equal(entries(out).length, 6);
  assert.deepEqual(out.hooks, expectedHooks());
  assert.equal(gemini.platform, 'gemini');
});

test('renderConfig treats an empty file like no file', () => {
  assert.deepEqual(parse(gemini.renderConfig('', SCRIPTS)), parse(gemini.renderConfig(null, SCRIPTS)));
});

test('renderConfig drops SubagentStart, StopFailure and the session-end clear hook', () => {
  const out = parse(gemini.renderConfig(null, SCRIPTS));
  const text = JSON.stringify(out);
  assert.equal(out.hooks!.SubagentStart, undefined);
  assert.equal(out.hooks!.StopFailure, undefined);
  assert.equal(out.hooks!.UserPromptSubmit, undefined);
  assert.equal(out.hooks!.PostToolUse, undefined);
  assert.ok(!text.includes('subagent-start'));
  assert.ok(!text.includes('stop-failure'));
  assert.ok(!text.includes('session-end clear'));
  assert.equal(out.hooks!.SessionEnd.length, 1);
  assert.equal(out.hooks!.SessionEnd[0].matcher, undefined);
});

test('renderConfig keeps foreign hooks and top-level keys, and appends ours after the foreign groups', () => {
  const out = parse(gemini.renderConfig(foreignSettings(), SCRIPTS));
  const ours = expectedHooks();
  assert.equal(out.theme, 'dark');
  assert.deepEqual(out.ui, { footer: { hideCWD: true } });
  assert.deepEqual(out.hooks!.BeforeTool, [FOREIGN_BEFORE_TOOL]);
  assert.deepEqual(out.hooks!.AfterTool, [FOREIGN_AFTER_TOOL, ...ours.AfterTool]);
  assert.deepEqual(out.hooks!.SessionStart, [FOREIGN_SESSION_START, ...ours.SessionStart]);
  assert.deepEqual(out.hooks!.BeforeAgent, ours.BeforeAgent);
  assert.deepEqual(out.hooks!.SessionEnd, ours.SessionEnd);
  assert.deepEqual(Object.keys(out), ['theme', 'hooks', 'ui']);
  assert.deepEqual(Object.keys(out.hooks!), ['BeforeTool', 'AfterTool', 'SessionStart', 'BeforeAgent', 'SessionEnd']);
});

test('renderConfig is idempotent: rendering twice gives the same text as rendering once', () => {
  const once = gemini.renderConfig(foreignSettings(), SCRIPTS);
  assert.equal(gemini.renderConfig(once, SCRIPTS), once);
  const fresh = gemini.renderConfig(null, SCRIPTS);
  assert.equal(gemini.renderConfig(fresh, SCRIPTS), fresh);
});

test('renderConfig replaces our entries from an older scripts dir and leaves a foreign hook in a mixed group', () => {
  const old = '/data/pasadena/0.31.0';
  const mixed = JSON.stringify({
    hooks: {
      SessionStart: [
        {
          matcher: 'startup',
          hooks: [
            { name: 'pasadena-journal-session-start', type: 'command', command: cmd('journal.sh', 'session-start', old), timeout: 10000 },
            { name: 'theirs', type: 'command', command: 'echo hi', timeout: 2000 },
          ],
        },
        group('startup', 'pasadena-sync-session-start', cmd('sync.sh', 'session-start', old), 30000),
      ],
    },
  });
  const out = parse(gemini.renderConfig(mixed, SCRIPTS));
  assert.deepEqual(out.hooks!.SessionStart, [
    { matcher: 'startup', hooks: [{ name: 'theirs', type: 'command', command: 'echo hi', timeout: 2000 }] },
    ...expectedHooks().SessionStart,
  ]);
  assert.ok(!JSON.stringify(out).includes(old));
  assert.equal(entries(out).filter((e) => e.command.startsWith('PASADENA_PLATFORM=')).length, 6);
});

test('removeConfig leaves only the foreign hooks and top-level keys', () => {
  const installed = gemini.renderConfig(foreignSettings(), SCRIPTS);
  const removed = gemini.removeConfig(installed);
  assert.notEqual(removed, null);
  assert.deepEqual(parse(removed!), {
    theme: 'dark',
    hooks: {
      BeforeTool: [FOREIGN_BEFORE_TOOL],
      AfterTool: [FOREIGN_AFTER_TOOL],
      SessionStart: [FOREIGN_SESSION_START],
    },
    ui: { footer: { hideCWD: true } },
  });
  assert.ok(!removed!.includes('PASADENA_PLATFORM='));
});

test('removeConfig drops event arrays and hooks that become empty, but keeps other top-level keys', () => {
  const installed = gemini.renderConfig(JSON.stringify({ theme: 'dark' }), SCRIPTS);
  const removed = gemini.removeConfig(installed);
  assert.notEqual(removed, null);
  assert.deepEqual(parse(removed!), { theme: 'dark' });
});

test('removeConfig on a file with only our hooks returns null so the file is deleted', () => {
  assert.equal(gemini.removeConfig(gemini.renderConfig(null, SCRIPTS)), null);
});

test('removeConfig on no file returns null', () => {
  assert.equal(gemini.removeConfig(null), null);
});

test('removeConfig returns the existing text byte for byte when nothing of ours is in it', () => {
  const untouched = [
    '{}',
    '{}\n',
    '{"hooks":{}}',
    '{"hooks":{}}\n',
    '{"hooks": {"AfterTool": []}, "theme": "dark"}',
    '{\n\t"theme":   "dark",\n\t"hooks": {"BeforeTool": [{"hooks": [{"type": "command", "command": "echo PASADENA_PLATFORM=x"}]}]}\n}',
    foreignSettings(),
    foreignSettings() + '\n',
  ];
  for (const text of untouched) assert.equal(gemini.removeConfig(text), text);
});

test('removeConfig returns null only when something of ours was removed and nothing else is left', () => {
  const onlyOurs = JSON.stringify({ hooks: { AfterTool: [group('run_shell_command', 'n', cmd('journal.sh', 'commit'), 1)] } });
  assert.equal(gemini.removeConfig(onlyOurs), null);
  assert.equal(gemini.removeConfig(null), null);
});

test('removeConfig still throws ParseError for a non-array event value even when nothing of ours is present', () => {
  assert.throws(() => gemini.removeConfig('{"hooks":{"AfterTool":{}}}'), ParseError);
});

test('removeConfig removes our hook from a mixed group and keeps the foreign one', () => {
  const mixed = JSON.stringify({
    hooks: {
      AfterTool: [
        {
          matcher: 'run_shell_command',
          hooks: [
            { name: 'theirs', type: 'command', command: 'echo hi', timeout: 2000 },
            { name: 'pasadena-journal-commit', type: 'command', command: cmd('journal.sh', 'commit'), timeout: 10000 },
          ],
        },
      ],
    },
  });
  const removed = gemini.removeConfig(mixed);
  assert.notEqual(removed, null);
  assert.deepEqual(parse(removed!), {
    hooks: {
      AfterTool: [
        { matcher: 'run_shell_command', hooks: [{ name: 'theirs', type: 'command', command: 'echo hi', timeout: 2000 }] },
      ],
    },
  });
});

test('an existing config that is not valid JSON throws ParseError naming the problem', () => {
  assert.throws(() => gemini.renderConfig('{ "theme": ', SCRIPTS), (e: unknown) => {
    assert.ok(e instanceof ParseError);
    assert.match((e as Error).message, /^cannot parse .+: .+/);
    return true;
  });
  assert.throws(() => gemini.removeConfig('{ "theme": '), ParseError);
  assert.throws(() => gemini.renderConfig('[1, 2]', SCRIPTS), ParseError);
});

// --- commands, built from the real .claude/commands files ---

function realCommand(name: 'bazinga' | 'issue'): CommandSrc {
  const url = new URL(`../../../plugins/pasadena/.claude/commands/${name}.md`, import.meta.url);
  const text = readFileSync(url, 'utf8');
  const m = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(text);
  assert.ok(m, `${name}.md has frontmatter`);
  const fm = m[1];
  const description = /^description: (.*)$/m.exec(fm)![1];
  const hint = /^argument-hint: "(.*)"$/m.exec(fm);
  const src: CommandSrc = { name, description, body: m[2] };
  if (hint) src.argumentHint = hint[1];
  return src;
}

test('renderCommands writes <name>.toml with an escaped description and the body in a multi-line prompt, $0 as {{args}}', () => {
  const issue = realCommand('issue');
  const bazinga = realCommand('bazinga');
  assert.ok(issue.body.includes('$0'), 'fixture still has $0');
  assert.ok(bazinga.body.includes('$ARGUMENTS'), 'fixture still has $ARGUMENTS');

  const files = gemini.renderCommands([issue, bazinga]);
  assert.deepEqual(files.map((f) => f.path), ['issue.toml', 'bazinga.toml']);

  const [issueToml, bazingaToml] = files.map((f) => f.content);
  assert.ok(issueToml.includes('description = "Take a GitHub issue into work through the Pasadena workflow"\n'));
  assert.ok(issueToml.includes('prompt = """\n'));
  assert.ok(/\n"""\n?$/.test(issueToml), 'prompt closes with """ on its own line');
  assert.ok(issueToml.includes(issue.body.replaceAll('$0', '{{args}}').trimEnd()));
  assert.ok(issueToml.includes('Take GitHub issue #{{args}} into work.'));
  assert.ok(issueToml.includes('gh issue view {{args}} --json number,title,body,labels,state,url,comments'));
  assert.ok(!issueToml.includes('$0'));
  assert.ok(!issueToml.includes('$ARGUMENTS'));

  assert.ok(bazingaToml.includes('description = "Backward-compatible alias for /pasadena"\n'));
  assert.ok(bazingaToml.includes('the spec-driven workflow. {{args}}'));
  assert.ok(!bazingaToml.includes('$ARGUMENTS'));
});

test('renderCommands escapes quotes and backslashes in the description', () => {
  const src: CommandSrc = { name: 'issue', description: 'Say "hi" to C:\\dev', body: 'Run $0 now, then $ARGUMENTS.\n' };
  const [file] = gemini.renderCommands([src]);
  assert.equal(file.path, 'issue.toml');
  assert.ok(file.content.includes('description = "Say \\"hi\\" to C:\\\\dev"\n'));
  assert.ok(file.content.includes('Run {{args}} now, then {{args}}.'));
});

for (const hooks of [null, [], 'x', 3]) {
  test(`"hooks": ${JSON.stringify(hooks)} is not an object: render and remove throw ParseError`, () => {
    const existing = JSON.stringify({ hooks });
    for (const call of [() => gemini.renderConfig(existing, SCRIPTS), () => gemini.removeConfig(existing)]) {
      assert.throws(call, (e: unknown) => {
        assert.ok(e instanceof ParseError);
        assert.equal((e as Error).message, 'cannot parse <settings>: "hooks" must be an object');
        return true;
      });
    }
  });
}

test('groups that are not objects, or have no hooks array, are kept as they are by render and remove', () => {
  const odd = [null, 'raw', 7, { matcher: 'x' }, { hooks: 'no' }];
  const existing = JSON.stringify({ hooks: { AfterTool: odd } });
  const rendered = gemini.renderConfig(existing, SCRIPTS);
  assert.deepEqual((parse(rendered).hooks!.AfterTool as unknown[]).slice(0, 5), odd);
  assert.deepEqual(parse(gemini.removeConfig(rendered)!), { hooks: { AfterTool: odd } });
});

test('removeConfig drops an event that held only our groups, even one that was [] before render', () => {
  const rendered = gemini.renderConfig(JSON.stringify({ hooks: { AfterTool: [] } }), SCRIPTS);
  assert.equal(gemini.removeConfig(rendered), null);
});
