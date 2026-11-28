import { chmodSync, copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmdirSync, rmSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { isAbsolute, join, relative, sep } from 'node:path';
import type { Command } from './args.js';
import { claude } from './adapters/claude.js';
import { codex } from './adapters/codex.js';
import { cursor } from './adapters/cursor.js';
import { gemini } from './adapters/gemini.js';
import { opencode } from './adapters/opencode.js';
import { readOptional, removeIfExists, writeAtomic } from './fsops.js';
import { readManifest, removeWhere, upsert, writeManifest } from './manifest.js';
import type { Entry, FileRecord } from './manifest.js';
import { resolvePaths } from './paths.js';
import { ParseError, PLATFORMS } from './types.js';
import type { Adapter, CommandSrc, Env, OutFile, Paths, Platform, Scope } from './types.js';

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
const PLUGIN_WARNING = 'pasadena plugin already installed; hooks would run twice (use --force to install anyway)';
const PLUGIN_MAYBE = 'pasadena plugin may already be installed; use --force if it is the skills-only edition';
const SKILL_NAMES = 'amy bernie journal leonard leslie pasadena penny raj sheldon stuart wolowitz';

export async function run(cmd: Command, deps: Deps): Promise<number> {
  try {
    return await runCommand(cmd, deps);
  } catch (e) {
    // A corrupt manifest: readManifest's message names it.
    if (!(e instanceof ParseError)) throw e;
    deps.out(e.message);
    return 1;
  }
}

async function runCommand(cmd: Command, deps: Deps): Promise<number> {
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

// recorded: the sha256 the manifest holds for each command file path we wrote.
interface InstallCtx { cmd: Command; scope: Scope; deps: Deps; sources: CommandSrc[]; plugin: PluginState; recorded: Map<string, string | null> }

// What installing one platform came to: skipped (no skills either), failed
// (exit 1, skills still added), or done, with the manifest entry unless dry run.
type Outcome = 'skipped' | 'failed' | { entry: Entry | null };

interface Tally {
  code: number;
  entries: Entry[];
  agents: string[];
  installed: Platform[];
  machineSpecific: string[];
}

const REMINDERS: Partial<Record<Platform, string>> = {
  codex: 'codex: approve the hooks once with /hooks',
  gemini: 'gemini: approve the hooks once with /hooks',
  cursor: 'cursor: experimental: hook format not verified',
};

async function install(cmd: Command, platforms: Platform[], scope: Scope, deps: Deps): Promise<number> {
  const { env, version } = deps;
  const base = resolvePaths(platforms[0], scope, env, version);
  const sources = readCommands(join(deps.assets, 'commands'));
  const before = readManifest(base.manifest);
  const plugin = claudePlugin(env);
  const recorded = new Map(before.flatMap((e) => e.files.map((f) => [f.path, f.sha256] as const)));
  prepareScripts(cmd, deps, base.scripts);

  const ctx: InstallCtx = { cmd, scope, deps, sources, plugin, recorded };
  const tally: Tally = { code: 0, entries: before, agents: [], installed: [], machineSpecific: [] };
  for (const p of platforms) record(tally, p, installOne(p, ctx), scope);

  if (!cmd.dryRun) {
    writeManifest(base.manifest, tally.entries);
    removeUnusedVersions(before, tally.entries, scope, env);
  }
  if ((await addSkills(cmd, tally.agents, scope, deps)) !== 0) tally.code = 1;
  printReminders(tally, deps.out);
  return tally.code;
}

function prepareScripts(cmd: Command, deps: Deps, scripts: string): void {
  if (cmd.dryRun) deps.out(`${would(existsSync(scripts))} ${scripts}`);
  else copyScripts(deps.assets, scripts);
}

function would(exists: boolean): string {
  return exists ? 'would modify' : 'would create';
}

function record(tally: Tally, p: Platform, outcome: Outcome, scope: Scope): void {
  if (outcome === 'skipped') return;
  tally.agents.push(AGENT[p]);
  if (outcome === 'failed') {
    tally.code = 1;
    return;
  }
  tally.installed.push(p);
  if (outcome.entry === null) return;
  if (scope.kind === 'project') tally.machineSpecific.push(...outcome.entry.configs);
  tally.entries = upsert(tally.entries, outcome.entry);
}

function installOne(p: Platform, ctx: InstallCtx): Outcome {
  const { cmd, scope, deps } = ctx;
  if (p === 'claude' && ctx.plugin !== 'none' && !cmd.force) {
    deps.out(`! claude: ${ctx.plugin === 'full' ? PLUGIN_WARNING : PLUGIN_MAYBE}`);
    return 'skipped';
  }
  const adapter = ADAPTERS[p];
  const paths = resolvePaths(p, scope, deps.env, deps.version);
  const existing = readOptional(paths.config);
  const config = renderOrReport(adapter, existing, paths, deps.out);
  if (config === null) return 'failed';
  const all = commandFiles(adapter, paths.commandsDir, ctx.sources);
  const kept = cmd.force ? [] : all.filter((f) => !replaceable(f.path, ctx.recorded));
  const commands = all.filter((f) => !kept.includes(f));
  if (cmd.dryRun) {
    planInstall(p, existing, config, paths.config, commands, deps.out);
    for (const f of kept) deps.out(`would keep ${f.path} (not written by pasadena; use --force to replace)`);
    return { entry: null };
  }
  if (!writeAll(p, paths.config, config, commands, deps.out)) return 'failed';
  reportInstalled(p, paths.config, commands, deps.out);
  for (const f of kept) deps.out(`  kept existing ${f.path} (not written by pasadena; use --force to replace)`);
  return { entry: entryFor(p, scope, deps.version, paths.config, commands) };
}

function sha256(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}

// A command file may be written when it is absent, or is ours and unchanged since
// we wrote it. One that cannot be read is left to the write, which reports it.
function replaceable(path: string, recorded: Map<string, string | null>): boolean {
  if (!existsSync(path)) return true;
  let text: string;
  try {
    text = readFileSync(path, 'utf8');
  } catch {
    return true;
  }
  const sha = recorded.get(path);
  return typeof sha === 'string' && sha === sha256(text);
}

// The rendered config, or null after printing why the existing one cannot be parsed.
function renderOrReport(adapter: Adapter, existing: string | null, paths: Paths, out: Deps['out']): string | null {
  try {
    return adapter.renderConfig(existing, paths.scripts);
  } catch (e) {
    if (!(e instanceof ParseError)) throw e;
    out(parseMessage(e, paths.config));
    return null;
  }
}

function commandFiles(adapter: Adapter, dir: string | null, sources: CommandSrc[]): OutFile[] {
  if (dir === null) return [];
  return adapter.renderCommands(sources).map((f) => ({ path: join(dir, f.path), content: f.content }));
}

function planInstall(
  p: Platform, existing: string | null, config: string, configPath: string, commands: OutFile[], out: Deps['out'],
): void {
  out(`${would(existing !== null)} ${configPath}`);
  // The opencode plugin is one generated file with no hook lines to list.
  if (p === 'opencode') out(`  would write plugin ${configPath}`);
  else for (const line of addedLines(existing, config)) out(`    + ${line}`);
  for (const f of commands) out(`${would(existsSync(f.path))} ${f.path}`);
}

// Writes the config, then the commands; false after printing the first failure.
function writeAll(p: Platform, configPath: string, config: string, commands: OutFile[], out: Deps['out']): boolean {
  try {
    writeAtomic(configPath, config);
    for (const f of commands) writeAtomic(f.path, f.content);
    return true;
  } catch (e) {
    out(`cannot write for ${p}: ${(e as Error).message}`);
    return false;
  }
}

function reportInstalled(p: Platform, configPath: string, commands: OutFile[], out: Deps['out']): void {
  out(`✓ ${p}`);
  out(`  ${(p === 'opencode' ? 'plugin' : 'hooks').padEnd(8)} ${configPath}`);
  for (const f of commands) out(`  commands ${f.path}`);
  if (p === 'codex') out('  (codex has no custom commands; none installed)');
}

function entryFor(p: Platform, scope: Scope, version: string, configPath: string, commands: OutFile[]): Entry {
  return {
    platform: p,
    scope: scope.kind,
    projectDir: scope.kind === 'project' ? scope.dir : null,
    version,
    files: commands.map((f) => ({ path: f.path, sha256: sha256(f.content) })),
    configs: [configPath],
  };
}

function skillsAddArgs(version: string, agents: string[], scope: Scope): string[] {
  const global = scope.kind === 'project' ? [] : ['-g'];
  return ['--yes', 'skills', 'add', `${REPO}#v${version}`, '-y', ...agents.flatMap((a) => ['-a', a]), ...global];
}

// Adds the skills for the installed agents; returns 1 when `npx skills add` failed.
async function addSkills(cmd: Command, agents: string[], scope: Scope, deps: Deps): Promise<number> {
  const { version, out } = deps;
  const args = skillsAddArgs(version, agents, scope);
  const manual = `npx ${args.join(' ')}`;
  if (agents.length === 0) return 0;
  if (cmd.dryRun) {
    out(`would run ${manual}`);
    return 0;
  }
  if (!cmd.skills) {
    out(`skills: skipped (--no-skills); to add them run: ${manual}`);
    return 0;
  }
  const rc = await deps.runner('npx', args);
  if (rc === 0) {
    out(`✓ skills: ${agents.join(' ')}`);
    return 0;
  }
  out(`✗ skills: npx skills add exited with code ${rc}`);
  out(`  run it manually: ${manual}`);
  out(`  if the #v${version} ref is rejected, run it without the ref: ${manual.replace(`#v${version}`, '')}`);
  return 1;
}

function printReminders(tally: Tally, out: Deps['out']): void {
  for (const p of tally.installed) {
    const reminder = REMINDERS[p];
    if (reminder !== undefined) out(reminder);
  }
  if (tally.machineSpecific.length === 0) return;
  out('these files contain absolute paths to this machine; keep them out of version control:');
  for (const f of tally.machineSpecific) out(`  ${f}`);
}

// full: a pasadena@* plugin with hooks is installed. maybe: one may be, but the
// list cannot be read or names no install path. none: no hooks to clash with,
// including the skills-only directory edition.
type PluginState = 'full' | 'maybe' | 'none';

function claudePlugin(env: Env): PluginState {
  const dir = env.claudeConfigDir || join(env.home, '.claude');
  const text = readOptional(join(dir, 'plugins', 'installed_plugins.json'));
  if (text === null || !text.includes('pasadena@')) return 'none';
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return 'maybe';
  }
  const plugins = (data as { plugins?: unknown } | null)?.plugins;
  if (plugins === null || typeof plugins !== 'object' || Array.isArray(plugins)) return 'maybe';
  let state: PluginState = 'none';
  for (const [name, value] of Object.entries(plugins)) {
    if (!name.startsWith('pasadena@')) continue;
    for (const install of Array.isArray(value) ? value : [value]) {
      const path = (install as { installPath?: unknown } | null)?.installPath;
      if (typeof path !== 'string') state = 'maybe';
      else if (existsSync(join(path, 'hooks', 'claude-hooks.json'))) return 'full';
    }
  }
  return state;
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
  const base = resolvePaths(platforms[0], scope, env, version);
  const before = readManifest(base.manifest);
  let entries = before;
  let code = 0;

  for (const p of platforms) {
    const slot = (e: Entry) => e.platform === p && inScope(e, scope);
    if (uninstallOne(p, entries.find(slot), scope, deps)) entries = removeWhere(entries, slot);
    else code = 1;
  }

  removeUnusedVersions(before, entries, scope, env);
  saveManifest(base.manifest, entries, base.data);
  out(skillsRemoveHint(platforms, scope));
  return code;
}

function inScope(e: Entry, scope: Scope): boolean {
  return scope.kind === 'project' ? e.scope === 'project' && e.projectDir === scope.dir : e.scope === 'global';
}

// Removes our part of the platform's configs, then its command files; false,
// with every file kept, when a config cannot be parsed.
function uninstallOne(p: Platform, entry: Entry | undefined, scope: Scope, deps: Deps): boolean {
  let ok = true;
  for (const config of configsOf(p, entry, scope, deps)) ok = removeOurs(ADAPTERS[p], config, deps.out) && ok;
  if (!ok) return false;
  const notes = entry ? removeCommands(entry, deps.env) : [];
  deps.out(`✓ removed ${p}`);
  for (const note of notes) deps.out(note);
  return true;
}

// Deletes the entry's command files that are inside its platform's commands dir
// and unchanged since install; returns a note for each one kept.
function removeCommands(entry: Entry, env: Env): string[] {
  const dir = resolvePaths(entry.platform, entryScope(entry), env, entry.version).commandsDir;
  const notes: string[] = [];
  for (const f of entry.files) {
    if (dir === null || !inside(dir, f.path)) {
      notes.push(`  kept ${f.path} (outside the ${entry.platform} commands dir)`);
      continue;
    }
    const text = readOptional(f.path);
    if (text === null) continue;
    if (f.sha256 !== sha256(text)) notes.push(`  kept ${f.path} (changed since install)`);
    else removeIfExists(f.path);
  }
  return notes;
}

function inside(dir: string, path: string): boolean {
  const rel = relative(dir, path);
  return rel !== '' && rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel);
}

// The configs the entry records, or the platform's config path when it records none.
function configsOf(p: Platform, entry: Entry | undefined, scope: Scope, deps: Deps): string[] {
  if (entry?.configs.length) return entry.configs;
  return [resolvePaths(p, scope, deps.env, entry?.version ?? deps.version).config];
}

// Rewrites or deletes one config without our entries; false after printing a parse failure.
function removeOurs(adapter: Adapter, config: string, out: Deps['out']): boolean {
  const existing = readOptional(config);
  if (existing === null) return true;
  try {
    const next = adapter.removeConfig(existing);
    if (next === null) removeIfExists(config);
    else if (next !== existing) writeAtomic(config, next);
    return true;
  } catch (e) {
    if (!(e instanceof ParseError)) throw e;
    out(parseMessage(e, config));
    return false;
  }
}

// Writes the remaining entries, or, with none left, removes the manifest and the
// data dir when nothing else is in it.
function saveManifest(path: string, entries: Entry[], data: string): void {
  if (entries.length > 0) {
    writeManifest(path, entries);
    return;
  }
  removeIfExists(path);
  try {
    rmdirSync(data);
  } catch {
    // not empty or already gone
  }
}

function skillsRemoveHint(platforms: Platform[], scope: Scope): string {
  const agents = platforms.map((p) => `-a ${AGENT[p]}`).join(' ');
  return `skills are not removed; to remove them run: npx skills remove ${SKILL_NAMES} ${agents}${scope.kind === 'project' ? '' : ' -g'}`;
}

// ---------- status ----------

async function status(deps: Deps): Promise<number> {
  const { env, version, out } = deps;
  const entries = readManifest(resolvePaths('claude', { kind: 'global' }, env, version).manifest);
  if (entries.length === 0) {
    out('no pasadena installs recorded');
    return 0;
  }
  for (const e of entries) reportEntry(e, env, out);
  return 0;
}

function entryScope(e: Entry): Scope {
  return e.scope === 'project' && e.projectDir !== null ? { kind: 'project', dir: e.projectDir } : { kind: 'global' };
}

function reportEntry(e: Entry, env: Env, out: Deps['out']): void {
  const scope = entryScope(e);
  const label = `${e.platform} ${scope.kind === 'project' ? `project:${scope.dir}` : 'global'} ${e.version}`;
  const missing = missingPaths(e, scope, env);
  if (missing.length === 0) out(`${label} ok`);
  else for (const m of missing) out(`${label} missing ${m}`);
}

// The scripts dir, configs without our entries, and command files that are gone, in that order.
function missingPaths(e: Entry, scope: Scope, env: Env): string[] {
  const scripts = resolvePaths(e.platform, scope, env, e.version).scripts;
  return [
    ...(existsSync(scripts) ? [] : [scripts]),
    ...e.configs.filter((c) => !hasOurs(e.platform, c)),
    ...e.files.filter((f: FileRecord) => !existsSync(f.path)).map((f) => f.path),
  ];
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
