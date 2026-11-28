import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { parseCli, USAGE } from './args.js';
import { run } from './install.js';

const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version: string };
const assets = fileURLToPath(new URL('../assets', import.meta.url));

function runner(bin: string, args: string[]): Promise<number> {
  return new Promise((resolve) => {
    const child = spawn(bin, args, { stdio: 'inherit', shell: process.platform === 'win32' });
    child.on('error', (e) => {
      console.error(`cannot run ${bin}: ${e.message}`);
      resolve(1);
    });
    child.on('close', (code) => resolve(code ?? 1));
  });
}

function ask(q: string): Promise<string> {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve) => {
    rl.question(q, (answer) => {
      rl.close();
      resolve(answer);
    });
  });
}

const parsed = parseCli(process.argv.slice(2));
if ('error' in parsed) {
  console.error(parsed.error);
  process.exitCode = 2;
} else if ('info' in parsed) {
  console.log(parsed.info === 'help' ? USAGE : pkg.version);
} else {
  process.exitCode = await run(parsed, {
    env: {
      home: process.env.HOME || homedir(),
      xdgDataHome: process.env.XDG_DATA_HOME || undefined,
      xdgConfigHome: process.env.XDG_CONFIG_HOME || undefined,
      claudeConfigDir: process.env.CLAUDE_CONFIG_DIR || undefined,
      codexHome: process.env.CODEX_HOME || undefined,
    },
    cwd: process.cwd(),
    version: pkg.version,
    assets,
    runner,
    out: (line) => console.log(line),
    isTTY: Boolean(process.stdin.isTTY),
    ask,
  });
}
