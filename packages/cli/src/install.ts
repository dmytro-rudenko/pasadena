import { chmodSync, copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmdirSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { Command } from './args.js';
import { claude } from './adapters/claude.js';
import { codex } from './adapters/codex.js';
import { cursor } from './adapters/cursor.js';
import { gemini } from './adapters/gemini.js';
import { opencode } from './adapters/opencode.js';
import { readOptional, removeIfExists, writeAtomic } from './fsops.js';
import { readManifest, removeWhere, upsert, writeManifest } from './manifest.js';
import type { Entry } from './manifest.js';
import { resolvePaths } from './paths.js';
import { ParseError, PLATFORMS } from './types.js';
import type { Adapter, CommandSrc, Env, Platform, Scope } from './types.js';

export interface Deps {
  env: Env;
  cwd: string;
  version: string;
  assets: string;
  runner: (bin: string, args: string[]) => Promise<number>;
  out: (line: string) => void;
  isTTY: boolean;
  ask: (q: string) => Promise<string>;
}

const REPO = 'dmytro-rudenko/pasadena';
const ADAPTERS: Record<Platform, Adapter> = { claude, codex, gemini, opencode, cursor };
const AGENT: Record<Platform, string> = {
  claude: 'claude-code', codex: 'codex', gemini: 'gemini-cli', opencode: 'opencode', cursor: 'cursor',
};
const PLUGIN_WARNING = 'pasadena plugin already installed; hooks would run twice';

export async function run(cmd: Command, deps: Deps): Promise<number> {
  if (cmd.cmd === 'status') return status(deps);

  let platforms = cmd.platforms;
  if (platforms === null) {
    if (!deps.isTTY) {
      deps.out('--platform is required');
      return 2;
    }
    platforms = await choose(deps);
    if (platforms === null) {
      deps.out('invalid choice; --platform is required');
      return 2;
    }
  }
  const scope: Scope = cmd.project ? { kind: 'project', dir: deps.cwd } : { kind: 'global' };
  return cmd.cmd === 'install'
    ? install(cmd, platforms, scope, deps)
    : uninstall(cmd, platforms, scope, deps);
}

async function choose(deps: Deps): Promise<Platform[] | null> {
  const list = PLATFORMS.map((p, i) => `  ${i + 1}) ${p}`).join('\n');
  const answer = await deps.ask(`Platforms:\n${list}\nChoose by number, comma-separated: `);
  const out: Platform[] = [];
  for (const raw of answer.split(',')) {
    const s = raw.trim();
    if (s === '') continue;
    const n = Number(s);
    if (!Number.isInteger(n) || n < 1 || n > PLATFORMS.length) return null;
    const p = PLATFORMS[n - 1];
    if (!out.includes(p)) out.push(p);
  }
  return out.length > 0 ? out : null;
}

// ---------- install ----------

async function install(cmd: Command, platforms: Platform[], scope: Scope, deps: Deps): Promise<number> {
  const { env, version, out } = deps;
  const base = resolvePaths(platforms[0], scope, env, version);
  const sources = readCommands(join(deps.assets, 'commands'));
  const pluginInstalled = hasClaudePlugin(env);
  const before = cmd.dryRun ? [] : readManifest(base.manifest);
  let entries = before;
  let code = 0;
  const agents: string[] = [];
  const machineSpecific: string[] = [];
  const installed: Platform[] = [];

  if (cmd.dryRun) out(`${existsSync(base.scripts) ? 'would modify' : 'would create'} ${base.scripts}`);
  else copyScripts(deps.assets, base.scripts);

  for (const p of platforms) {
    if (p === 'claude' && pluginInstalled && !cmd.force) {
      out(`! claude: ${PLUGIN_WARNING} (use --force to install anyway)`);
      continue;
    }
    agents.push(AGENT[p]);
    const adapter = ADAPTERS[p];
    const paths = resolvePaths(p, scope, env, version);
    const existing = readOptional(paths.config);
    let config: string;
    try {
      config = adapter.renderConfig(existing, paths.scripts);
    } catch (e) {
      if (!(e instanceof ParseError)) throw e;
      out(parseMessage(e, paths.config));
      code = 1;
      continue;
    }
    const commands = paths.commandsDir === null
      ? []
      : adapter.renderCommands(sources).map((f) => ({ path: join(paths.commandsDir!, f.path), content: f.content }));

    if (cmd.dryRun) {
      out(`${existing === null ? 'would create' : 'would modify'} ${paths.config}`);
      for (const line of addedLines(existing, config)) out(`    + ${line}`);
      for (const f of commands) out(`${existsSync(f.path) ? 'would modify' : 'would create'} ${f.path}`);
      installed.push(p);
      continue;
    }

    try {
      writeAtomic(paths.config, config);
      for (const f of commands) writeAtomic(f.path, f.content);
    } catch (e) {
      out(`cannot write for ${p}: ${(e as Error).message}`);
      code = 1;
      continue;
    }

    out(`✓ ${p}`);
    out(`  ${(p === 'opencode' ? 'plugin' : 'hooks').padEnd(8)} ${paths.config}`);
    for (const f of commands) out(`  commands ${f.path}`);
    if (p === 'codex') out('  (codex has no custom commands; none installed)');
    if (scope.kind === 'project') machineSpecific.push(paths.config);
    installed.push(p);

    entries = upsert(entries, {
      platform: p,
      scope: scope.kind,
      projectDir: scope.kind === 'project' ? scope.dir : null,
      version,
      files: commands.map((f) => f.path),
      configs: [paths.config],
    });
  }

  if (!cmd.dryRun) {
    writeManifest(base.manifest, entries);
    removeUnusedVersions(before, entries, scope, env);
  }

  // Skills
  const skillArgs = ['--yes', 'skills', 'add', `${REPO}#v${version}`, ...agents.flatMap((a) => ['-a', a]), ...(scope.kind === 'project' ? [] : ['-g'])];
  const manual = `npx ${skillArgs.join(' ')}`;
  if (agents.length === 0) {
    // nothing to add skills for
  } else if (cmd.dryRun) {
    out(`would run ${manual}`);
  } else if (!cmd.skills) {
    out(`skills: skipped (--no-skills); to add them run: ${manual}`);
  } else {
    const rc = await deps.runner('npx', skillArgs);
    if (rc === 0) {
      out(`✓ skills: ${agents.join(' ')}`);
    } else {
      out(`✗ skills: npx skills add exited with code ${rc}`);
      out(`  run it manually: ${manual}`);
      out(`  if the #v${version} ref is rejected, run it without the ref: ${manual.replace(`#v${version}`, '')}`);
      code = 1;
    }
  }

  // Reminders
  for (const p of installed) {
    if (p === 'codex' || p === 'gemini') out(`${p}: approve the hooks once with /hooks`);
    if (p === 'cursor') out('cursor: experimental: hook format not verified');
  }
  if (machineSpecific.length > 0) {
    out('these files contain absolute paths to this machine; keep them out of version control:');
    for (const f of machineSpecific) out(`  ${f}`);
  }
  return code;
}

function hasClaudePlugin(env: Env): boolean {
  const text = readOptional(join(env.home, '.claude', 'plugins', 'installed_plugins.json'));
  return text !== null && text.includes('"pasadena@');
}

function copyScripts(assets: string, scripts: string): void {
  for (const sub of ['hooks', 'proto']) {
    const from = join(assets, sub);
    if (!existsSync(from)) continue;
    copyTree(from, join(scripts, sub));
  }
}

function copyTree(from: string, to: string): void {
  mkdirSync(to, { recursive: true });
  for (const name of readdirSync(from)) {
    const src = join(from, name);
    const dst = join(to, name);
    if (statSync(src).isDirectory()) {
      copyTree(src, dst);
      continue;
    }
    copyFileSync(src, dst);
    if (name.endsWith('.sh')) chmodSync(dst, 0o755);
  }
}

/** Removes script dirs of versions the manifest no longer references. */
function removeUnusedVersions(before: Entry[], after: Entry[], scope: Scope, env: Env): void {
  const still = new Set(after.map((e) => e.version));
  for (const v of new Set(before.map((e) => e.version))) {
    if (still.has(v)) continue;
    rmSync(resolvePaths('claude', scope, env, v).scripts, { recursive: true, force: true });
  }
}

function parseMessage(e: ParseError, path: string): string {
  const reason = e.message.replace(/^cannot parse <[^>]+>: /, '');
  return `cannot parse ${path}: ${reason}`;
}

function addedLines(existing: string | null, next: string): string[] {
  const old = new Set((existing ?? '').split('\n'));
  return next.split('\n').filter((l) => l.includes('PASADENA_PLATFORM=') && !old.has(l)).map((l) => l.trim());
}

export function readCommands(dir: string): CommandSrc[] {
  const out: CommandSrc[] = [];
  for (const name of ['bazinga', 'issue'] as const) {
    const text = readOptional(join(dir, `${name}.md`));
    if (text !== null) out.push(parseCommand(name, text));
  }
  return out;
}

function parseCommand(name: CommandSrc['name'], text: string): CommandSrc {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/.exec(text);
  if (!m) return { name, description: '', body: text };
  const fm: Record<string, string> = {};
  for (const line of m[1].split(/\r?\n/)) {
    const kv = /^([A-Za-z][\w-]*):\s*(.*)$/.exec(line);
    if (kv) fm[kv[1]] = unquote(kv[2].trim());
  }
  const src: CommandSrc = { name, description: fm.description ?? '', body: m[2] };
  if (fm['argument-hint'] !== undefined) src.argumentHint = fm['argument-hint'];
  return src;
}

function unquote(v: string): string {
  if (v.length >= 2 && v.startsWith('"') && v.endsWith('"')) {
    try {
      return JSON.parse(v) as string;
    } catch {
      return v.slice(1, -1);
    }
  }
  if (v.length >= 2 && v.startsWith("'") && v.endsWith("'")) return v.slice(1, -1).replace(/''/g, "'");
  return v;
}

// ---------- uninstall ----------

async function uninstall(cmd: Command, platforms: Platform[], scope: Scope, deps: Deps): Promise<number> {
  const { env, version, out } = deps;
  const manifestPath = resolvePaths(platforms[0], scope, env, version).manifest;
  const before = readManifest(manifestPath);
  let entries = before;
  let code = 0;
  const inScope = (e: Entry) =>
    scope.kind === 'project' ? e.scope === 'project' && e.projectDir === scope.dir : e.scope === 'global';

  for (const p of platforms) {
    const entry = entries.find((e) => e.platform === p && inScope(e));
    const paths = resolvePaths(p, scope, env, entry?.version ?? version);
    const configs = entry?.configs.length ? entry.configs : [paths.config];
    let failed = false;
    for (const config of configs) {
      const existing = readOptional(config);
      if (existing === null) continue;
      try {
        const next = ADAPTERS[p].removeConfig(existing);
        if (next === null) removeIfExists(config);
        else if (next !== existing) writeAtomic(config, next);
      } catch (e) {
        if (!(e instanceof ParseError)) throw e;
        out(parseMessage(e, config));
        failed = true;
      }
    }
    if (failed) {
      code = 1;
      continue;
    }
    for (const f of entry?.files ?? []) removeIfExists(f);
    entries = removeWhere(entries, (e) => e.platform === p && inScope(e));
    out(`✓ removed ${p}`);
  }

  removeUnusedVersions(before, entries, scope, env);
  if (entries.length === 0) {
    removeIfExists(manifestPath);
    const data = resolvePaths(platforms[0], scope, env, version).data;
    try {
      rmdirSync(data);
    } catch {
      // not empty or already gone
    }
  } else {
    writeManifest(manifestPath, entries);
  }

  const agents = platforms.map((p) => `-a ${AGENT[p]}`).join(' ');
  out(`skills are not removed; to remove them run: npx skills remove ${agents}${scope.kind === 'project' ? '' : ' -g'}`);
  return code;
}

// ---------- status ----------

async function status(deps: Deps): Promise<number> {
  const { env, version, out } = deps;
  const entries = readManifest(resolvePaths('claude', { kind: 'global' }, env, version).manifest);
  if (entries.length === 0) {
    out('no pasadena installs recorded');
    return 0;
  }
  for (const e of entries) {
    const scope: Scope = e.scope === 'project' && e.projectDir !== null ? { kind: 'project', dir: e.projectDir } : { kind: 'global' };
    const label = `${e.platform} ${scope.kind === 'project' ? `project:${scope.dir}` : 'global'} ${e.version}`;
    const missing: string[] = [];
    const scripts = resolvePaths(e.platform, scope, env, e.version).scripts;
    if (!existsSync(scripts)) missing.push(scripts);
    for (const c of e.configs) if (!hasOurs(e.platform, c)) missing.push(c);
    for (const f of e.files) if (!existsSync(f)) missing.push(f);
    if (missing.length === 0) out(`${label} ok`);
    else for (const m of missing) out(`${label} missing ${m}`);
  }
  return 0;
}

function hasOurs(p: Platform, config: string): boolean {
  let text: string;
  try {
    text = readFileSync(config, 'utf8');
  } catch {
    return false;
  }
  try {
    return ADAPTERS[p].removeConfig(text) !== text;
  } catch {
    return false;
  }
}
