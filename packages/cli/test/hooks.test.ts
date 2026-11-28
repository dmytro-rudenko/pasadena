import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { HOOKS, hookCommand, isOurs, parseAlias } from '../src/hooks.ts';
import { PLATFORMS } from '../src/types.ts';

type Normal = { event: string; matcher: string | null; script: string; args: string; timeout: number; async: boolean };

// Optional fields are normalised on both sides so that `matcher: undefined`
// and a missing key, or `async: false` and a missing key, compare equal.
function normal(h: { event: string; matcher?: string; script: string; args: string; timeout: number; async?: boolean }): Normal {
  return {
    event: h.event,
    matcher: h.matcher ?? null,
    script: h.script,
    args: h.args,
    timeout: h.timeout,
    async: h.async === true,
  };
}

function fromClaudeHooksJson(): Normal[] {
  const url = new URL('../../../plugins/pasadena/hooks/claude-hooks.json', import.meta.url);
  const json = JSON.parse(readFileSync(url, 'utf8')) as {
    hooks: Record<string, { matcher?: string; hooks: { command: string; timeout: number; async?: boolean }[] }[]>;
  };
  const out: Normal[] = [];
  for (const [event, groups] of Object.entries(json.hooks)) {
    for (const group of groups) {
      for (const h of group.hooks) {
        const m = /^bash "\$\{CLAUDE_PLUGIN_ROOT\}\/hooks\/([^"]+)"(?: (.*))?$/.exec(h.command);
        assert.ok(m, `unexpected command shape in claude-hooks.json: ${h.command}`);
        out.push(normal({ event, matcher: group.matcher, script: m[1], args: m[2] ?? '', timeout: h.timeout, async: h.async }));
      }
    }
  }
  return out;
}

test('HOOKS mirrors hooks/claude-hooks.json in its order', () => {
  const expected = fromClaudeHooksJson();
  assert.equal(expected.length, 9);
  assert.deepEqual(HOOKS.map(normal), expected);
});

test('hookCommand quotes the script path and appends args', () => {
  assert.equal(
    hookCommand('codex', '/a b/v', { script: 'journal.sh', args: 'commit' }),
    'PASADENA_PLATFORM=codex bash "/a b/v/hooks/journal.sh" commit',
  );
});

test('hookCommand with empty args has no trailing space', () => {
  assert.equal(
    hookCommand('gemini', '/x', { script: 'nudge.sh', args: '' }),
    'PASADENA_PLATFORM=gemini bash "/x/hooks/nudge.sh"',
  );
});

test('isOurs is true only for strings starting with PASADENA_PLATFORM=', () => {
  assert.equal(isOurs('PASADENA_PLATFORM=claude bash "/x/hooks/journal.sh" commit'), true);
  assert.equal(isOurs(hookCommand('cursor', '/y', { script: 'reuse.sh', args: 'session-start' })), true);
  assert.equal(isOurs('bash "${CLAUDE_PLUGIN_ROOT}/hooks/journal.sh" commit'), false);
  assert.equal(isOurs(' PASADENA_PLATFORM=claude bash x'), false);
  assert.equal(isOurs('echo PASADENA_PLATFORM=claude'), false);
  assert.equal(isOurs(''), false);
  assert.equal(isOurs(undefined), false);
  assert.equal(isOurs(null), false);
  assert.equal(isOurs(42), false);
  assert.equal(isOurs({ command: 'PASADENA_PLATFORM=claude' }), false);
});

test('parseAlias maps aliases, all and comma lists', () => {
  assert.deepEqual(parseAlias('claude-code,gemini-cli'), ['claude', 'gemini']);
  const all = parseAlias('all');
  assert.ok(all);
  assert.equal(all.length, 5);
  assert.deepEqual(all, PLATFORMS);
  assert.deepEqual(PLATFORMS, ['claude', 'codex', 'gemini', 'opencode', 'cursor']);
  assert.deepEqual(parseAlias('opencode'), ['opencode']);
  assert.deepEqual(parseAlias('codex,cursor'), ['codex', 'cursor']);
});

test('parseAlias returns null for unknown platforms', () => {
  assert.equal(parseAlias('vim'), null);
  assert.equal(parseAlias('claude,vim'), null);
});
