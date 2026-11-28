import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  mkdtempSync, rmSync, readFileSync, readdirSync, existsSync, writeFileSync, mkdirSync,
  symlinkSync, lstatSync, readlinkSync, chmodSync, statSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  readOptional,
  writeAtomic,
  removeIfExists,
  parseJsonObject,
  stringifyJson,
  replaceBlock,
} from '../src/fsops.ts';
import { ParseError } from '../src/types.ts';

function withTmp(fn: (dir: string) => void): void {
  const dir = mkdtempSync(join(tmpdir(), 'pasadena-'));
  try {
    fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const BEGIN = '# >>> pasadena >>>';
const END = '# <<< pasadena <<<';

test('readOptional returns null for a missing file and the text for an existing one', () => {
  withTmp((dir) => {
    assert.equal(readOptional(join(dir, 'missing.json')), null);
    writeFileSync(join(dir, 'there.json'), 'héllo\n');
    assert.equal(readOptional(join(dir, 'there.json')), 'héllo\n');
  });
});

test('writeAtomic creates nested directories, writes the content, and leaves no .pasadena.tmp', () => {
  withTmp((dir) => {
    const target = join(dir, 'a', 'b', 'c', 'settings.json');
    writeAtomic(target, '{"x":1}\n');
    assert.equal(readFileSync(target, 'utf8'), '{"x":1}\n');
    assert.deepEqual(readdirSync(join(dir, 'a', 'b', 'c')), ['settings.json']);
    assert.equal(existsSync(target + '.pasadena.tmp'), false);
  });
});

test('writeAtomic replaces an existing file wholesale', () => {
  withTmp((dir) => {
    const target = join(dir, 'f.txt');
    writeFileSync(target, 'old content that is longer\n');
    writeAtomic(target, 'new\n');
    assert.equal(readFileSync(target, 'utf8'), 'new\n');
    assert.deepEqual(readdirSync(dir), ['f.txt']);
  });
});

test('removeIfExists deletes an existing file and ignores a missing one', () => {
  withTmp((dir) => {
    const target = join(dir, 'sub', 'f.txt');
    mkdirSync(join(dir, 'sub'));
    writeFileSync(target, 'x');
    removeIfExists(target);
    assert.equal(existsSync(target), false);
    assert.doesNotThrow(() => removeIfExists(target));
  });
});

test('parseJsonObject parses a plain object', () => {
  assert.deepEqual(parseJsonObject('{"a":1}', '/p/settings.json'), { a: 1 });
});

test('parseJsonObject maps null and the empty string to an empty object', () => {
  assert.deepEqual(parseJsonObject(null, '/p/settings.json'), {});
  assert.deepEqual(parseJsonObject('', '/p/settings.json'), {});
});

function parseErrorFor(text: string, path: string): ParseError {
  try {
    parseJsonObject(text, path);
  } catch (e) {
    assert.ok(e instanceof ParseError, `expected ParseError, got ${String(e)}`);
    return e;
  }
  assert.fail(`expected parseJsonObject(${JSON.stringify(text)}) to throw`);
}

test('parseJsonObject rejects JSONC line comments with ParseError "cannot parse <path>"', () => {
  const e = parseErrorFor('// c\n{}', '/p/settings.json');
  assert.ok(e.message.startsWith('cannot parse /p/settings.json: '), e.message);
  assert.ok(e.message.length > 'cannot parse /p/settings.json: '.length, 'reason is included');
});

test('parseJsonObject rejects JSONC block comments with ParseError', () => {
  const e = parseErrorFor('{ /* c */ "a": 1 }', '/p/settings.json');
  assert.ok(e.message.startsWith('cannot parse /p/settings.json: '), e.message);
});

test('parseJsonObject rejects trailing commas with ParseError', () => {
  const e = parseErrorFor('{"a":1,}', '/p/settings.json');
  assert.ok(e.message.startsWith('cannot parse /p/settings.json: '), e.message);
  const e2 = parseErrorFor('{"a":[1,2,],"b":2}', '/q/x.json');
  assert.ok(e2.message.startsWith('cannot parse /q/x.json: '), e2.message);
});

test('parseJsonObject rejects non-object JSON (array, scalar, null literal) with ParseError', () => {
  for (const text of ['[1]', '5', '"s"', 'null']) {
    const e = parseErrorFor(text, '/p/settings.json');
    assert.ok(e.message.startsWith('cannot parse /p/settings.json: '), `${text}: ${e.message}`);
  }
});

test('parseJsonObject maps whitespace-only text to an empty object', () => {
  for (const text of ['\n', '  \n', '\r\n\t ']) {
    assert.deepEqual(parseJsonObject(text, '/p/settings.json'), {}, JSON.stringify(text));
  }
});

test('parseJsonObject maps a lone UTF-8 BOM, with or without whitespace, to an empty object', () => {
  for (const text of ['﻿', '﻿\n', '﻿  ']) {
    assert.deepEqual(parseJsonObject(text, '/p/settings.json'), {}, JSON.stringify(text));
  }
});

test('parseJsonObject strips a leading UTF-8 BOM before parsing', () => {
  assert.deepEqual(parseJsonObject('﻿{"a":1}\n', '/p/settings.json'), { a: 1 });
});

test('parseJsonObject still rejects a comment after a BOM', () => {
  parseErrorFor('﻿// c\n{}', '/p/settings.json');
});

test('stringifyJson indents with two spaces and ends with one newline', () => {
  assert.equal(stringifyJson({ a: 1, b: [2] }), '{\n  "a": 1,\n  "b": [\n    2\n  ]\n}\n');
});

test('replaceBlock inserts a block into null text', () => {
  assert.equal(replaceBlock(null, BEGIN, END, 'x = 1'), `${BEGIN}\nx = 1\n${END}\n`);
});

test('replaceBlock appends to existing text, separated by one blank line', () => {
  assert.equal(
    replaceBlock('a = 1\n', BEGIN, END, 'x = 1'),
    `a = 1\n\n${BEGIN}\nx = 1\n${END}\n`,
  );
});

test('replaceBlock replaces an existing block and is idempotent', () => {
  const once = replaceBlock('a = 1\n', BEGIN, END, 'x = 1');
  const twice = replaceBlock(once, BEGIN, END, 'x = 1');
  assert.equal(twice, once);

  const changed = replaceBlock(once, BEGIN, END, 'x = 2');
  assert.equal(changed, `a = 1\n\n${BEGIN}\nx = 2\n${END}\n`);
  assert.equal(changed.split(BEGIN).length - 1, 1, 'exactly one block');
});

test('replaceBlock with a null block removes ours and leaves foreign text byte-identical', () => {
  const foreign = 'a = 1\n[tools]\nb = "two"\n';
  const installed = replaceBlock(foreign, BEGIN, END, 'x = 1');
  assert.equal(replaceBlock(installed, BEGIN, END, null), foreign);
});

test('replaceBlock removal keeps foreign lines on both sides of a block', () => {
  const text = `a = 1\n\n${BEGIN}\nx = 1\n${END}\nb = 2\n`;
  const out = replaceBlock(text, BEGIN, END, null);
  assert.ok(!out.includes(BEGIN) && !out.includes(END) && !out.includes('x = 1'), out);
  assert.ok(out.startsWith('a = 1\n'), out);
  assert.ok(out.endsWith('b = 2\n'), out);
  assert.deepEqual(out.split('\n').filter((l) => l !== ''), ['a = 1', 'b = 2']);
});

test('replaceBlock removal on text without our block returns it unchanged', () => {
  const foreign = 'a = 1\n\n# some other comment\nb = 2\n';
  assert.equal(replaceBlock(foreign, BEGIN, END, null), foreign);
});

test('replaceBlock matches marker lines that end with CR, so a second install adds no second block', () => {
  const crlf = 'a = 1\r\n\r\n# >>> pasadena >>>\r\nold\r\n# <<< pasadena <<<\r\n';
  const replaced = replaceBlock(crlf, BEGIN, END, 'new');
  assert.equal(replaced, 'a = 1\r\n\r\n# >>> pasadena >>>\r\nnew\r\n# <<< pasadena <<<\r\n');
  assert.equal(replaced.split(BEGIN).length - 1, 1, 'exactly one block');
});

test('replaceBlock writes the block with CRLF when the foreign text uses CRLF, and stays idempotent', () => {
  const foreign = 'a = 1\r\nb = 2\r\n';
  const once = replaceBlock(foreign, BEGIN, END, 'x = 1\ny = 2');
  assert.equal(once, `a = 1\r\nb = 2\r\n\r\n${BEGIN}\r\nx = 1\r\ny = 2\r\n${END}\r\n`);
  assert.ok(!/(?<!\r)\n/.test(once), 'no bare LF anywhere');
  assert.equal(replaceBlock(once, BEGIN, END, 'x = 1\ny = 2'), once);
  assert.equal(replaceBlock(once, BEGIN, END, null), foreign);
});

test('replaceBlock insert then remove returns the foreign text byte-for-byte', () => {
  const cases = ['x', 'x\n', 'a\n\n', 'a\n\n\n', '\n', 'x\r\n', 'x\r\n\r\n', 'a = 1\n[t]\nb = 2', ''];
  for (const foreign of cases) {
    const installed = replaceBlock(foreign, BEGIN, END, 'x = 1');
    assert.equal(installed.split(BEGIN).length - 1, 1, `one block in ${JSON.stringify(installed)}`);
    assert.equal(replaceBlock(installed, BEGIN, END, null), foreign, JSON.stringify(foreign));
    assert.equal(replaceBlock(installed, BEGIN, END, 'x = 1'), installed, `idempotent ${JSON.stringify(foreign)}`);
  }
});

test('replaceBlock into text without a trailing newline keeps one blank line before the block', () => {
  const out = replaceBlock('x', BEGIN, END, 'x = 1');
  assert.ok(out.startsWith(`x\n\n${BEGIN}\nx = 1\n${END}`), JSON.stringify(out));
});

// ---------- whole-branch review fixes: writeAtomic ----------

test('writeAtomic through a symlinked config writes the real file and keeps the link', () => {
  withTmp((dir) => {
    mkdirSync(join(dir, 'dotfiles'));
    mkdirSync(join(dir, 'home'));
    const real = join(dir, 'dotfiles', 'settings.json');
    const link = join(dir, 'home', 'settings.json');
    writeFileSync(real, '{"old":true}\n');
    symlinkSync(real, link);
    writeAtomic(link, '{"new":true}\n');
    assert.ok(lstatSync(link).isSymbolicLink(), 'the symlink was replaced by a regular file');
    assert.equal(readlinkSync(link), real);
    assert.equal(readFileSync(real, 'utf8'), '{"new":true}\n');
    assert.deepEqual(readdirSync(join(dir, 'home')), ['settings.json']);
    assert.deepEqual(readdirSync(join(dir, 'dotfiles')), ['settings.json']);
  });
});

test('writeAtomic through a relative symlink chain writes the final target', () => {
  withTmp((dir) => {
    mkdirSync(join(dir, 'a'));
    writeFileSync(join(dir, 'a', 'real.json'), 'old\n');
    symlinkSync('real.json', join(dir, 'a', 'mid.json'));
    symlinkSync(join('a', 'mid.json'), join(dir, 'top.json'));
    writeAtomic(join(dir, 'top.json'), 'new\n');
    assert.ok(lstatSync(join(dir, 'top.json')).isSymbolicLink());
    assert.ok(lstatSync(join(dir, 'a', 'mid.json')).isSymbolicLink());
    assert.equal(readFileSync(join(dir, 'a', 'real.json'), 'utf8'), 'new\n');
  });
});

test('writeAtomic keeps the mode of an existing file', () => {
  withTmp((dir) => {
    for (const mode of [0o600, 0o640, 0o755]) {
      const target = join(dir, `f-${mode.toString(8)}.json`);
      writeFileSync(target, 'old\n');
      chmodSync(target, mode);
      writeAtomic(target, 'new\n');
      assert.equal(statSync(target).mode & 0o777, mode, `mode ${mode.toString(8)}`);
      assert.equal(readFileSync(target, 'utf8'), 'new\n');
    }
  });
});

test('writeAtomic keeps the mode of a symlink target', () => {
  withTmp((dir) => {
    const real = join(dir, 'real.json');
    writeFileSync(real, 'old\n');
    chmodSync(real, 0o600);
    symlinkSync(real, join(dir, 'link.json'));
    writeAtomic(join(dir, 'link.json'), 'new\n');
    assert.equal(statSync(real).mode & 0o777, 0o600);
  });
});

test('writeAtomic does not follow a symlink planted at <path>.pasadena.tmp', () => {
  withTmp((dir) => {
    const victim = join(dir, 'victim.txt');
    const target = join(dir, 'settings.json');
    writeFileSync(victim, 'precious\n');
    symlinkSync(victim, `${target}.pasadena.tmp`);
    writeAtomic(target, '{"x":1}\n');
    assert.equal(readFileSync(victim, 'utf8'), 'precious\n', 'the planted symlink was followed');
    assert.ok(!lstatSync(target).isSymbolicLink(), 'the target became the planted symlink');
    assert.equal(readFileSync(target, 'utf8'), '{"x":1}\n');
    assert.ok(!existsSync(`${target}.pasadena.tmp`) && !lstatExists(`${target}.pasadena.tmp`));
  });
});

test('writeAtomic replaces a stale regular <path>.pasadena.tmp', () => {
  withTmp((dir) => {
    const target = join(dir, 'settings.json');
    writeFileSync(`${target}.pasadena.tmp`, 'stale leftover that is longer\n');
    writeAtomic(target, 'new\n');
    assert.equal(readFileSync(target, 'utf8'), 'new\n');
    assert.deepEqual(readdirSync(dir), ['settings.json']);
  });
});

function lstatExists(p: string): boolean {
  try {
    lstatSync(p);
    return true;
  } catch {
    return false;
  }
}
