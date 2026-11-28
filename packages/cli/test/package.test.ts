import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const CLI_DIR = fileURLToPath(new URL('..', import.meta.url));
const ROOT = fileURLToPath(new URL('../../..', import.meta.url));
const pkg = JSON.parse(readFileSync(`${CLI_DIR}package.json`, 'utf8')) as Record<string, unknown>;
const readme = readFileSync(`${CLI_DIR}README.md`, 'utf8');

test('package.json: engines, license, description and repository', () => {
  assert.deepEqual(pkg.engines, { node: '>=18.3' });
  assert.equal(pkg.license, 'MIT');
  assert.equal(typeof pkg.description, 'string');
  assert.ok((pkg.description as string).length > 0);
  assert.deepEqual(pkg.repository, {
    type: 'git',
    url: 'git+https://github.com/dmytro-rudenko/pasadena.git',
    directory: 'packages/cli',
  });
  assert.equal(pkg.dependencies, undefined, 'no runtime dependencies');
});

test('package.json: files ships LICENSE, and LICENSE is a copy of the repo LICENSE', () => {
  assert.deepEqual(pkg.files, ['dist', 'assets', 'README.md', 'LICENSE']);
  assert.equal(readFileSync(`${CLI_DIR}LICENSE`, 'utf8'), readFileSync(`${ROOT}LICENSE`, 'utf8'));
});

test('README: prerequisites, skills add -y, command-file rule, version rule', () => {
  for (const tool of ['`bash`', '`git`', '`jq`']) assert.ok(readme.includes(tool), `prerequisite ${tool}`);
  assert.ok(readme.includes('skills add dmytro-rudenko/pasadena#v<version> -y -a <agent-id>'), 'skills add -y');
  assert.ok(readme.includes('kept existing'), 'command-file keep rule');
  assert.ok(!readme.includes('the only place the version is set'), 'old version sentence');
  for (const f of ['package.json', 'plugin.json', 'marketplace.json']) assert.ok(readme.includes(f), `version rule names ${f}`);
});
