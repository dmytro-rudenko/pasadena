import { chmodSync, copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const repository = fileURLToPath(new URL('../../..', import.meta.url));
// The full plugin's own files, which the installer ships.
const plugin = join(repository, 'plugins', 'pasadena');
const pkg = fileURLToPath(new URL('..', import.meta.url));
const assets = join(pkg, 'assets');

rmSync(assets, { recursive: true, force: true });

function copyDir(from, to, keep) {
  mkdirSync(to, { recursive: true });
  for (const name of readdirSync(from)) {
    const source = join(from, name);
    if (!statSync(source).isFile() || !keep(name)) continue;
    copyFileSync(source, join(to, name));
  }
}

const notTest = (name) => !name.endsWith('.test.sh');
copyDir(join(plugin, 'hooks'), join(assets, 'hooks'), (name) => name.endsWith('.sh') && !name.endsWith('.e2e.sh') && notTest(name));
copyDir(join(plugin, 'proto'), join(assets, 'proto'), notTest);

mkdirSync(join(assets, 'commands'), { recursive: true });
for (const name of ['bazinga.md', 'issue.md']) {
  copyFileSync(join(plugin, '.claude', 'commands', name), join(assets, 'commands', name));
}

const cli = join(pkg, 'dist', 'cli.js');
if (existsSync(cli)) {
  const text = readFileSync(cli, 'utf8');
  if (!text.startsWith('#!/usr/bin/env node\n')) writeFileSync(cli, '#!/usr/bin/env node\n' + text);
  chmodSync(cli, 0o755);
}
