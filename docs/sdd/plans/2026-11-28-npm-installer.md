# npm installer `pasadena` — implementation plan

**Goal:** `packages/cli/` is a dependency-free TypeScript npm package `pasadena` whose `npx pasadena install|uninstall|status` sets up Pasadena's hooks, commands and scripts for claude, codex, gemini, opencode and cursor, and runs `npx skills add` for the skills. `hooks/*.sh` print context in each platform's format, and the shared skills name each other so that they work outside the Claude plugin.
**Spec:** docs/sdd/specs/2026-11-28-npm-installer.md
**Verification:** `bash tools/npm-installer.acceptance.sh` → last line `All checks passed.`

## Waves
| Wave | Tasks | Why together |
|---|---|---|
| 0 | 0 | alone — acceptance tests, red until the last wave |
| 1 | 1, 4, 5 | disjoint: packages/cli scaffold+types vs hooks/*.sh vs skills/ text |
| 2 | 2, 3 | disjoint: src/paths.ts vs src/fsops.ts; both consume Task 1 types |
| 3 | 6, 7, 8, 9, 10 | disjoint: one adapter file + its test each; all consume Tasks 1–3 |
| 4 | 11 | alone — manifest, args, cli, e2e; consumes every adapter |

Serialized: adapters (wave 3) wait for `paths`/`fsops` (wave 2), which wait for the shared types and `HOOKS` table (Task 1). Task 11 imports all five adapters.

## Global constraints
- `packages/cli/package.json`: `"name": "pasadena"`, `"version": "0.32.0"` (single source of the version, read at runtime), `"type": "module"`, `"bin": {"pasadena": "dist/cli.js"}`, `"engines": {"node": ">=18"}`, **no `dependencies`**; `devDependencies` only `typescript`, `tsx`, `@types/node`. `"files": ["dist", "assets", "README.md"]`.
- Platform ids exactly `claude codex gemini opencode cursor`; aliases `claude-code`→`claude`, `gemini-cli`→`gemini`; `all` = the five.
- **Marker (plan ruling, replaces spec §3.4's per-platform marker fields):** a hook entry is ours iff its command string starts with `PASADENA_PLATFORM=`. Codex additionally keeps our TOML inside `# >>> pasadena >>>` … `# <<< pasadena <<<`. Gemini hook entries also get `"name": "pasadena-<script>-<sub>"`. Ruling reason: `statusMessage`/custom keys are unconfirmed on Claude/Cursor and Codex rejects unknown keys.
- Hook command shape exactly: `PASADENA_PLATFORM=<p> bash "<scripts>/hooks/<script>"` followed by ` <args>` when args is non-empty.
- Foreign entries in any config are never changed or reordered. An existing config that fails to parse → exit 1, file untouched, message `cannot parse <path>: <reason>`.
- Every write is atomic (write `<path>.pasadena.tmp`, then rename).
- With `PASADENA_PLATFORM` unset, every `hooks/*.sh` prints byte-identical output to today; all existing `hooks/*.test.sh` cases pass unchanged.
- Skill text rule: in `skills/**/*.md` and `.claude/commands/*.md`, every body line (outside frontmatter) containing `pasadena:<name>` also contains `in the Claude plugin`, except the literal line `Review for pasadena:wolowitz` and lines inside fenced code blocks.
- End state: after all checks, `git status --porcelain --untracked-files=all` lists no path under `packages/cli/dist/`, `packages/cli/assets/`, any `node_modules/`, nor any `*.tgz` (these are in `packages/cli/.gitignore`).
Environment limits: not found (no heavy build).

Constraint check: 9 constraints, end state covered by Task 0: `N8 no build leftovers`.

## Review Focus
1. Existing `settings.json` with JSONC comments or trailing commas → parse fails → exit 1, file byte-identical (test in Task 3 `mergeJson`).
2. Existing `config.toml` that defines `hooks = {…}` inline or a plain `[hooks]` table → Codex adapter refuses with exit 1 instead of producing a duplicate-key TOML (test in Task 7).
3. `HOME` containing a space → hook command still runs (quoting in `hookCommand`, test in Task 1).
4. OpenCode `chat.message` with no text parts → nudge called with `prompt: ""`, no throw (Task 9).
5. `uninstall` after the user deleted the config file → no crash, manifest entry removed (Task 11).

---

### Task 0: acceptance tests

**Writes:** `tools/npm-installer.acceptance.sh`
**Executor:** claude
**Covers:** spec §6 items 1–8 (N1–N8 below).

- [x] **Step 1: write the acceptance tests** — `tools/npm-installer.acceptance.sh`, same style as `tools/lean.acceptance.sh` on PR #64 / `hooks/journal.test.sh` (`ok`/`FAIL`, `fails` counter, `FAILED: N` + exit 1, else `All checks passed.`). `ROOT` = repo root from `$(dirname "$0")/..`. CLI caches outside the repo: `CACHE="${PASADENA_ACCEPT_CACHE:-$HOME/.cache/pasadena-accept}"`; `npm install --prefix "$CACHE" --no-save @openai/codex@0.172.0 opencode-ai@1.19.6 >/dev/null 2>&1` once (skip if present). Checks:
  - N1 `npm --prefix packages/cli ci && npm --prefix packages/cli test` exits 0.
  - N2 `bash hooks/journal.test.sh && bash hooks/nudge.test.sh && bash hooks/reuse.test.sh && bash hooks/sync.test.sh` exit 0.
  - N3 `bash skills/skills.test.sh` exits 0.
  - N4 `npm --prefix packages/cli run build`; `T=$(mktemp -d)`; `HOME=$T XDG_DATA_HOME= XDG_CONFIG_HOME= node packages/cli/dist/cli.js install --platform codex --no-skills` exits 0; `HOME=$T "$CACHE/node_modules/.bin/codex" doctor --json | jq -r '.checks."config.load".status'` = `ok`.
  - N5 fresh `T`; `install --platform opencode --no-skills`; `HOME=$T XDG_CONFIG_HOME=$T/.config "$CACHE/node_modules/.bin/opencode" debug config 2>/dev/null` output contains `pasadena.js` and both `"bazinga"` and `"issue"`.
  - N6 fresh `T`; `install --platform gemini --no-skills`; `node -e` reads `$T/.gemini/settings.json` and asserts: keys of `.hooks` ⊆ `{SessionStart,BeforeAgent,AfterTool,SessionEnd}`; every `.hooks[E][i].hooks[j]` has `type === "command"`, string `command` starting `PASADENA_PLATFORM=gemini`, integer `timeout` ≥ 1000, `name` starting `pasadena-`; `$T/.gemini/commands/bazinga.toml` and `issue.toml` exist.
  - N7 `npm --prefix packages/cli pack --dry-run --json` → `.[0].files[].path` contains `dist/cli.js`, `assets/hooks/journal.sh`, `assets/proto/start.sh`, `assets/commands/bazinga.md`, `assets/commands/issue.md`, `README.md`; none matching `^(src|test)/`, `\.test\.sh$`, nor `assets/commands/codex-mode.md`.
  - N8 (run last) `git -C "$ROOT" status --porcelain --untracked-files=all | grep -E '(^|/)node_modules/|packages/cli/(dist|assets)/|\.tgz$'` prints nothing.
  Each temp dir removed with `trap`.
- [x] **Step 2: run them, watch them fail** — `bash tools/npm-installer.acceptance.sh`, expect `FAILED: 5`: N1, N4, N5, N6, N7 fail because `packages/cli` does not exist. N2, N3 (the new skill-name rule arrives with Task 5) and N8 pass on arrival.

### Task 1: package scaffold and shared types

**Writes:** `packages/cli/package.json`, `packages/cli/package-lock.json`, `packages/cli/tsconfig.json`, `packages/cli/.gitignore`, `packages/cli/scripts/copy-assets.mjs`, `packages/cli/src/types.ts`, `packages/cli/src/hooks.ts`, `packages/cli/test/hooks.test.ts`
**Reads:** `hooks/claude-hooks.json`, `.claude/commands/{bazinga,issue}.md`
**Depends on:** Task 0
**Executor:** claude
**Complexity:** complex
**Satisfies:** N7 (with 11)
**Interfaces:**
- Produces `src/types.ts`:
  ```ts
  export type Platform = 'claude' | 'codex' | 'gemini' | 'opencode' | 'cursor';
  export const PLATFORMS: Platform[] = ['claude','codex','gemini','opencode','cursor'];
  export type Scope = { kind: 'global' } | { kind: 'project'; dir: string };
  export interface Env { home: string; xdgDataHome?: string; xdgConfigHome?: string }
  export interface Paths { data: string; scripts: string; manifest: string; config: string; commandsDir: string | null }
  export interface CommandSrc { name: 'bazinga' | 'issue'; description: string; argumentHint?: string; body: string } // body = text after frontmatter, as in .claude/commands
  export interface OutFile { path: string; content: string } // path relative to commandsDir
  export interface Adapter {
    platform: Platform;
    renderConfig(existing: string | null, scripts: string): string;   // throws ParseError on unparsable existing
    removeConfig(existing: string | null): string | null;              // null → delete the file
    renderCommands(cmds: CommandSrc[]): OutFile[];                     // [] for codex
  }
  export class ParseError extends Error {}
  ```
- Produces `src/hooks.ts`:
  ```ts
  export type OurEvent = 'SessionStart'|'UserPromptSubmit'|'SubagentStart'|'PostToolUse'|'SessionEnd'|'StopFailure';
  export interface HookSpec { event: OurEvent; matcher?: string; script: string; args: string; timeout: number; async?: boolean }
  export const HOOKS: HookSpec[]; // mirrors hooks/claude-hooks.json, in its order:
  //  SessionStart 'startup|resume|clear|compact|fork' journal.sh 'session-start' 10
  //  SessionStart 'startup|resume|clear|compact|fork' reuse.sh 'session-start' 10
  //  SessionStart 'startup' sync.sh 'session-start' 30
  //  SubagentStart (no matcher) reuse.sh 'subagent-start' 10
  //  UserPromptSubmit (no matcher) nudge.sh '' 5
  //  PostToolUse 'Bash|mcp__.*git' journal.sh 'commit' 10 async
  //  SessionEnd 'clear' journal.sh 'session-end clear' 5
  //  SessionEnd 'logout|prompt_input_exit|other' journal.sh 'session-end exit' 5
  //  StopFailure 'rate_limit|max_output_tokens|server_error|overloaded' journal.sh 'stop-failure' 5 async
  export function hookCommand(p: Platform, scripts: string, h: Pick<HookSpec,'script'|'args'>): string;
  //   `PASADENA_PLATFORM=${p} bash "${scripts}/hooks/${h.script}"` + (h.args ? ` ${h.args}` : '')
  export function isOurs(command: unknown): boolean; // typeof string && startsWith('PASADENA_PLATFORM=')
  export function parseAlias(s: string): Platform[] | null; // 'claude-code'→claude, 'gemini-cli'→gemini, 'all'→PLATFORMS, comma lists, else null
  ```
- [ ] **Step 1: write the failing test** — `test/hooks.test.ts` (node:test + node:assert/strict): `HOOKS` deep-equals a list derived by reading `../../hooks/claude-hooks.json` (event, matcher, script basename, args, timeout, async); `hookCommand('codex','/a b/v',{script:'journal.sh',args:'commit'})` === `PASADENA_PLATFORM=codex bash "/a b/v/hooks/journal.sh" commit`; args `''` gives no trailing space; `isOurs` true/false cases; `parseAlias('claude-code,gemini-cli')` → `['claude','gemini']`, `parseAlias('all')` length 5, `parseAlias('vim')` → null.
- [ ] **Step 2: watch it fail** — after scaffolding package.json/tsconfig only: `npm --prefix packages/cli test`, expect a module-not-found failure for `../src/hooks.ts`.
- [ ] **Step 3: implement** — `package.json` per Global constraints with scripts `"build": "tsc -p . && node scripts/copy-assets.mjs"`, `"test": "node --import tsx --test test/*.test.ts"`, `"prepack": "npm run build"`; `npm --prefix packages/cli install -D typescript tsx @types/node` (creates the lockfile). `tsconfig.json`: `target ES2022`, `module NodeNext`, `moduleResolution NodeNext`, `rootDir src`, `outDir dist`, `strict true`, `declaration false`. `.gitignore`: `dist/`, `assets/`, `node_modules/`, `*.tgz`. `scripts/copy-assets.mjs`: recreate `assets/`; copy `../../hooks/*.sh` except `*.test.sh` → `assets/hooks/`, `../../proto/*` except `*.test.sh` → `assets/proto/`, `../../.claude/commands/{bazinga,issue}.md` → `assets/commands/`; then prepend `#!/usr/bin/env node\n` to `dist/cli.js` if missing and `chmod 0o755` it (when it exists). Then `src/types.ts`, `src/hooks.ts` as above.
- [ ] **Step 4: watch it pass** — `npm --prefix packages/cli test` → `# fail 0`.

### Task 2: `paths`

**Writes:** `packages/cli/src/paths.ts`, `packages/cli/test/paths.test.ts`
**Depends on:** Task 1
**Executor:** claude
**Complexity:** routine
**Satisfies:** N1 (with others)
**Interfaces:**
- Consumes `Platform`, `Scope`, `Env`, `Paths` (Task 1).
- Produces `resolvePaths(p: Platform, scope: Scope, env: Env, version: string): Paths`. `data = (env.xdgDataHome || home+'/.local/share') + '/pasadena'`; `scripts = data + '/' + version`; `manifest = data + '/manifest.json'`; `cfgHome = env.xdgConfigHome || home+'/.config'`. Global / project (`D` = scope.dir):
  - claude: `~/.claude/settings.json`, `~/.claude/commands` / `D/.claude/settings.local.json`, `D/.claude/commands`
  - codex: `~/.codex/config.toml`, `null` / `D/.codex/config.toml`, `null`
  - gemini: `~/.gemini/settings.json`, `~/.gemini/commands` / `D/.gemini/settings.json`, `D/.gemini/commands`
  - opencode: `cfgHome/opencode/plugin/pasadena.js`, `cfgHome/opencode/command` / `D/.opencode/plugin/pasadena.js`, `D/.opencode/command`
  - cursor: `~/.cursor/hooks.json`, `~/.cursor/commands` / `D/.cursor/hooks.json`, `D/.cursor/commands`
  (`~` = env.home; use `node:path` `join`).
- [ ] **Step 1: failing test** — table-driven: every platform × global/project with `home:'/h'`, plus `xdgDataHome:'/x'` and `xdgConfigHome:'/c'` variants; assert all five fields.
- [ ] **Step 2: watch it fail** — `npm --prefix packages/cli test`, module not found `../src/paths.ts`.
- [ ] **Step 3: implement.**
- [ ] **Step 4: watch it pass** — `# fail 0`.

### Task 3: `fsops`

**Writes:** `packages/cli/src/fsops.ts`, `packages/cli/test/fsops.test.ts`
**Depends on:** Task 1
**Executor:** claude
**Complexity:** routine
**Satisfies:** N1 (with others)
**Interfaces:**
- Consumes `ParseError` (Task 1).
- Produces:
  ```ts
  export function readOptional(path: string): string | null;            // null when ENOENT
  export function writeAtomic(path: string, content: string): void;     // mkdir -p dirname; write path+'.pasadena.tmp'; renameSync
  export function removeIfExists(path: string): void;
  export function parseJsonObject(text: string | null, path: string): Record<string, unknown>; // null/'' → {}; invalid or non-object → ParseError(`cannot parse ${path}: ${reason}`)
  export function stringifyJson(obj: unknown): string;                  // JSON.stringify(obj, null, 2) + '\n'
  export function replaceBlock(text: string | null, begin: string, end: string, block: string | null): string;
  //   removes any existing begin…end block (inclusive lines); appends `begin\n${block}\nend\n` when block !== null,
  //   separated by one blank line from preceding content; never touches lines outside the block
  ```
- [ ] **Step 1: failing test** — temp dir via `mkdtempSync`: readOptional missing → null; writeAtomic creates nested dirs and leaves no `.pasadena.tmp`; parseJsonObject on `'{"a":1}'`, `null`, `''`, `'// c\n{}'` (ParseError, message starts `cannot parse`), `'[1]'` (ParseError); replaceBlock insert into null, into existing text, replace existing block (idempotent: twice = once), remove (block null) leaving foreign text byte-identical.
- [ ] **Step 2: watch it fail** — module not found `../src/fsops.ts`.
- [ ] **Step 3: implement.**
- [ ] **Step 4: watch it pass** — `# fail 0`.

### Task 4: platform-aware output in `hooks/*.sh`

**Writes:** `hooks/emit.sh`, `hooks/emit.test.sh`, `hooks/journal.sh`, `hooks/nudge.sh`, `hooks/reuse.sh`, `hooks/sync.sh`, `hooks/journal.test.sh`, `hooks/nudge.test.sh`
**Reads:** `hooks/reuse.test.sh`, `hooks/sync.test.sh` (must keep passing unchanged)
**Depends on:** Task 0
**Executor:** claude
**Complexity:** routine
**Satisfies:** N2
**Interfaces:**
- Produces `hooks/emit.sh`, sourced as `. "$(dirname "$0")/emit.sh"`, defining `pasadena_emit <claude-event> <ctx>`. Output by `${PASADENA_PLATFORM:-claude}`:
  - `claude`, `codex`, `opencode`: `jq -n --arg e "$1" --arg c "$2" '{hookSpecificOutput:{hookEventName:$e,additionalContext:$c}}'` (byte-identical to today's output);
  - `gemini`: same with `hookEventName` mapped `UserPromptSubmit`→`BeforeAgent`, `PostToolUse`→`AfterTool`, others unchanged;
  - `cursor`: `jq -n --arg c "$2" '{additional_context:$c}'`;
  - any other value: as `claude`.
- [ ] **Step 1: failing test** — `hooks/emit.test.sh` (style of `hooks/journal.test.sh`): sources `emit.sh`; asserts the five outputs above (exact JSON via `jq -c`), unset → claude. Add to `journal.test.sh` one case: no journal on a task branch, `PASADENA_PLATFORM=gemini` session-start → output has `hookEventName` `SessionStart` and contains no `Codex:` line; same with unset → contains `Codex:` (today's behaviour). Add to `nudge.test.sh`: a bug prompt with `PASADENA_PLATFORM=gemini` → `hookEventName` `BeforeAgent`.
- [ ] **Step 2: watch it fail** — `bash hooks/emit.test.sh` (no emit.sh), `bash hooks/journal.test.sh`, `bash hooks/nudge.test.sh` → `FAILED:` on the new cases only.
- [ ] **Step 3: implement** — create `emit.sh`; replace `emit_context` body in `journal.sh` (line ~119), the `jq -n … UserPromptSubmit` line in `nudge.sh:33`, the helper at `reuse.sh:31` and `sync.sh:47` with `pasadena_emit <event> "<ctx>"`; in `journal.sh` `cmd_session_start`, append `$(codex_line)` only when `${PASADENA_PLATFORM:-claude}` is `claude`.
- [ ] **Step 4: watch it pass** — all of `bash hooks/emit.test.sh`, `journal`, `nudge`, `reuse`, `sync` tests → `All checks passed.`

### Task 5: skill names that work outside the plugin

**Writes:** `skills/amy/SKILL.md`, `skills/bernie/SKILL.md`, `skills/leslie/SKILL.md`, `skills/leonard/SKILL.md`, `skills/penny/SKILL.md`, `skills/sheldon/SKILL.md`, `skills/wolowitz/SKILL.md`, `skills/wolowitz/test-writer-prompt.md`, `skills/wolowitz/references/grouped-review.md`, `skills/wolowitz/references/make-it-right.md`, `skills/wolowitz/references/two-dispatch.md`, `skills/skills.test.sh`
**Depends on:** Task 0
**Executor:** claude
**Complexity:** routine
**Satisfies:** N3 (new rule)

- [ ] **Step 1: failing test** — in `skills/skills.test.sh`, a new section `skill names`: for every `skills/**/*.md` and `.claude/commands/*.md`, skip frontmatter (first `---`…`---` when line 1 is `---`) and fenced code blocks (``` toggles), and for each remaining line matching `pasadena:[a-z]` that is not exactly `Review for pasadena:wolowitz` and does not contain `in the Claude plugin`, `fail "<file>:<line>: pasadena:<name> without a bare-name hint"`.
- [ ] **Step 2: watch it fail** — `bash skills/skills.test.sh` → `FAILED:` listing the ~20 body lines (`grep -rn 'pasadena:' skills .claude/commands` minus frontmatter `Skill(...)` lines).
- [ ] **Step 3: implement** — rewrite each listed line: `` `pasadena:<name>` `` becomes `` `<name>` (`pasadena:<name>` in the Claude plugin) ``, keeping the sentence grammatical (e.g. ``invoke `leslie` with the Skill tool, as `leslie` (`pasadena:leslie` in the Claude plugin)`` → simplify to ``invoke the `leslie` skill with the Skill tool (`pasadena:leslie` in the Claude plugin)``). Also replace body text "beside `journal.sh`" with "beside `journal.sh` (the path the session-start digest names on its `Plugin scripts live beside …` line)" at its first occurrence in each file. Frontmatter is untouched.
- [ ] **Step 4: watch it pass** — `bash skills/skills.test.sh` → `All checks passed.`

### Task 6: Claude adapter

**Writes:** `packages/cli/src/adapters/claude.ts`, `packages/cli/test/claude.test.ts`
**Depends on:** Tasks 1, 3
**Executor:** claude
**Complexity:** routine
**Satisfies:** N1 (with others)
**Interfaces:** Consumes `Adapter`, `HOOKS`, `hookCommand`, `isOurs` (Task 1), `parseJsonObject`, `stringifyJson` (Task 3). Produces `export const claude: Adapter`.
- `renderConfig(existing, scripts)`: `o = parseJsonObject(existing, '<settings>')`; `o.hooks ??= {}`; for each event key, drop groups whose `hooks` are all `isOurs`, and drop our entries from mixed groups; then append, per `HOOKS` item, a group `{matcher?, hooks:[{type:'command', command: hookCommand('claude', scripts, h), timeout, async?}]}`; return `stringifyJson(o)`. Other top-level keys untouched.
- `removeConfig`: same removal, drop empty event arrays and an empty `hooks`; return `null` when the result is `{}` and `existing` had nothing else, else the JSON.
- `renderCommands(cmds)`: `[{path:'<name>.md', content: '---\ndescription: …\n[argument-hint: "…"\n]---\n' + body}]` (no `allowed-tools`).
- [ ] **Step 1: failing test** — empty → 9 hook entries across 6 events with correct commands; existing with a foreign `PostToolUse` hook and `"model":"x"` → both preserved, ours appended after; render twice = once; remove → only foreign remains; remove on ours-only → `null`; invalid JSON → `ParseError`; commands output for both.
- [ ] **Step 2: watch it fail** — module not found.
- [ ] **Step 3: implement.**
- [ ] **Step 4: watch it pass** — `# fail 0`.

### Task 7: Codex adapter

**Writes:** `packages/cli/src/adapters/codex.ts`, `packages/cli/test/codex.test.ts`
**Depends on:** Tasks 1, 3
**Executor:** claude
**Complexity:** routine
**Satisfies:** N1, N4 (with 11)
**Interfaces:** Consumes Task 1 + `replaceBlock` (Task 3). Produces `export const codex: Adapter`.
- `renderConfig`: if `existing` has a line matching `/^\s*hooks\s*=/m` or `/^\s*\[hooks\]\s*$/m` outside our block → `throw new ParseError('cannot parse <config.toml>: hooks is defined inline; move it to [[hooks.<Event>]] tables')`. Else `replaceBlock(existing, '# >>> pasadena >>>', '# <<< pasadena <<<', toml)` where `toml` has, per `HOOKS` item mapped to Codex (drop `StopFailure`; `SessionEnd` keeps only the `session-end exit` item, without matcher; `PostToolUse` without matcher):
  ```toml
  [[hooks.<Event>]]
  matcher = "<matcher>"          # line omitted when none
  [[hooks.<Event>.hooks]]
  type = "command"
  command = "<hookCommand('codex', scripts, h) with \" and \\ escaped>"
  timeout = <timeout>
  ```
  (no `async` key: unconfirmed in Codex.)
- `removeConfig`: `replaceBlock(existing, …, null)`; `null` when the result is blank.
- `renderCommands`: `[]`.
- [ ] **Step 1: failing test** — empty → block with 7 hook tables (SessionStart×3, UserPromptSubmit, SubagentStart, PostToolUse, SessionEnd×1); foreign `model = "o3"` line above kept byte-identical; idempotent; remove restores foreign text exactly; inline `hooks = {}` → ParseError; command with a `"` in the path is escaped.
- [ ] **Step 2–4** — as Task 6.

### Task 8: Gemini adapter

**Writes:** `packages/cli/src/adapters/gemini.ts`, `packages/cli/test/gemini.test.ts`
**Depends on:** Tasks 1, 3
**Executor:** claude
**Complexity:** routine
**Satisfies:** N1, N6 (with 11)
**Interfaces:** Consumes Task 1 + Task 3 JSON helpers. Produces `export const gemini: Adapter`.
- Event map: SessionStart→`SessionStart` (matchers: `startup|resume|clear` for journal/reuse, `startup` for sync); UserPromptSubmit→`BeforeAgent`; PostToolUse→`AfterTool` with matcher `run_shell_command`; SessionEnd→`SessionEnd` (only `session-end exit`, no matcher); SubagentStart and StopFailure dropped. Entry: `{matcher?, hooks:[{name:'pasadena-<script without .sh>-<first arg or "run">', type:'command', command: hookCommand('gemini', …), timeout: timeout*1000}]}`. Same merge/remove rules as Task 6 (ours = `isOurs(command)`).
- `renderCommands`: `[{path:'<name>.toml', content}]` with `description = "<escaped>"` and `prompt = """\n<body with $ARGUMENTS and $0 replaced by {{args}}>\n"""`.
- [ ] **Step 1: failing test** — empty → events exactly `SessionStart, BeforeAgent, AfterTool, SessionEnd`, 6 entries, timeouts in ms, names; foreign hooks and `"theme"` preserved; idempotent; remove; issue.toml prompt contains `{{args}}` and no `$0`.
- [ ] **Step 2–4** — as Task 6.

### Task 9: OpenCode adapter

**Writes:** `packages/cli/src/adapters/opencode.ts`, `packages/cli/test/opencode.test.ts`
**Depends on:** Tasks 1, 3
**Executor:** claude
**Complexity:** complex
**Satisfies:** N1, N5 (with 11)
**Interfaces:** Consumes Task 1. Produces `export const opencode: Adapter`. The "config" is the whole plugin file `pasadena.js`, ours entirely.
- `renderConfig(existing, scripts)`: if `existing` non-null and its first line is not `// pasadena — generated by npx pasadena; do not edit` → ParseError (`… exists and was not written by pasadena`). Else return this file with `SCRIPTS` = `JSON.stringify(scripts)`:
  ```js
  // pasadena — generated by npx pasadena; do not edit
  import { spawnSync } from "node:child_process";
  const SCRIPTS = <SCRIPTS>;
  function run(script, args, payload) {
    const r = spawnSync("bash", [`${SCRIPTS}/hooks/${script}`, ...args], {
      input: JSON.stringify(payload), encoding: "utf8",
      env: { ...process.env, PASADENA_PLATFORM: "opencode" }, timeout: 30000,
    });
    try { return JSON.parse(r.stdout || "{}")?.hookSpecificOutput?.additionalContext ?? ""; } catch { return ""; }
  }
  export const Pasadena = async ({ directory }) => {
    const pending = [];
    const add = (c) => { if (c) pending.push(c); };
    return {
      event: async ({ event }) => {
        if (event.type === "session.created") {
          for (const [s, a] of [["journal.sh", ["session-start"]], ["reuse.sh", ["session-start"]], ["sync.sh", ["session-start"]]])
            add(run(s, a, { source: "startup", cwd: directory }));
        }
        if (event.type === "session.deleted") run("journal.sh", ["session-end", "exit"], { cwd: directory });
      },
      "chat.message": async (_input, output) => {
        const text = (output?.parts ?? []).filter((p) => p.type === "text").map((p) => p.text).join("\n");
        add(run("nudge.sh", [], { prompt: text, cwd: directory }));
      },
      "tool.execute.after": async (input) => {
        if (input?.tool === "bash") run("journal.sh", ["commit"], { cwd: directory });
      },
      "experimental.chat.system.transform": async (_input, output) => {
        while (pending.length) output.system.push(pending.shift());
      },
    };
  };
  ```
- `removeConfig(existing)`: `null` if ours, ParseError otherwise, `null` if absent.
- `renderCommands`: `[{path:'<name>.md', content:'---\ndescription: …\n---\n' + body with $0→$1}]`.
- [ ] **Step 1: failing test** — render contains the header, the quoted scripts path, all four hook names; foreign existing file → ParseError; import the rendered file from a temp dir (`await import(pathToFileURL(f))`) with a stub `scripts` dir whose `hooks/nudge.sh` echoes `{"hookSpecificOutput":{"additionalContext":"N"}}` and others echo `{}`; call `chat.message` with `{parts:[]}` then `experimental.chat.system.transform` → `output.system` equals `["N"]`; `tool.execute.after({tool:'read'})` does not call journal (stub writes a marker file only when called).
- [ ] **Step 2–4** — as Task 6.

### Task 10: Cursor adapter (experimental)

**Writes:** `packages/cli/src/adapters/cursor.ts`, `packages/cli/test/cursor.test.ts`
**Depends on:** Tasks 1, 3
**Executor:** claude
**Complexity:** routine
**Satisfies:** N1
**Interfaces:** Consumes Task 1 + Task 3 JSON helpers. Produces `export const cursor: Adapter`.
- Config `{version: 1, hooks: {sessionStart: [journal session-start, reuse session-start], afterShellExecution: [journal commit]}}`; each entry `{command: hookCommand('cursor', …)}` (sync dropped: Cursor stdin has no `source`; `stop` not mapped). `version` set to 1 only when absent. Merge/remove as Task 6.
- `renderCommands`: same as Claude's.
- [ ] **Step 1: failing test** — empty, foreign preserved, idempotent, remove, commands.
- [ ] **Step 2–4** — as Task 6.

### Task 11: manifest, CLI, skills runner, e2e, README

**Writes:** `packages/cli/src/manifest.ts`, `packages/cli/src/args.ts`, `packages/cli/src/install.ts`, `packages/cli/src/cli.ts`, `packages/cli/test/args.test.ts`, `packages/cli/test/install.test.ts`, `packages/cli/README.md`
**Reads:** spec §3.4–3.5
**Depends on:** Tasks 2, 3, 6, 7, 8, 9, 10
**Executor:** claude
**Complexity:** complex
**Satisfies:** N1, N4, N5, N6, N7
**Interfaces:**
- `args.ts`: `parseCli(argv: string[]): Command | {error: string}` where `Command = {cmd:'install'|'uninstall'|'status'; platforms: Platform[] | null; project: boolean; dryRun: boolean; skills: boolean; force: boolean}`; uses `node:util` `parseArgs`; unknown platform → error `unknown platform <x>`.
- `manifest.ts`: `Entry = {platform, scope:'global'|'project', projectDir: string|null, version, files: string[], configs: string[]}`; `readManifest(path)`, `writeManifest(path, entries)`, `upsert`, `removeWhere`.
- `install.ts`: `export async function run(cmd: Command, deps: {env: Env; cwd: string; version: string; assets: string; runner: (bin: string, args: string[]) => Promise<number>; out: (line: string) => void; isTTY: boolean; ask: (q: string) => Promise<string>}): Promise<number>` implementing spec §3.4–3.5 exactly:
  - platforms null → TTY: numbered list via `ask`, else `--platform is required`, return 2.
  - install: copy `assets/hooks`, `assets/proto` → `paths.scripts` (chmod +x `*.sh`); per platform: claude-plugin check (`<home>/.claude/plugins/installed_plugins.json` text contains `"pasadena@`) → skip claude with `pasadena plugin already installed; hooks would run twice` unless `force`; read config → `adapter.renderConfig` → `writeAtomic`; commands → `writeAtomic` each; record manifest entry; remove previous version dir from manifest when no entry still references it. Output block per spec §3.5. `ParseError` → print message, skip that platform, final code 1.
  - skills: unless `!skills || dryRun`: `runner('npx', ['--yes','skills','add',`dmytro-rudenko/pasadena#v${version}`, ...agents.flatMap(a=>['-a',a]), ...(project?[]:['-g'])])`, agents map claude→`claude-code`, codex→`codex`, gemini→`gemini-cli`, opencode→`opencode`, cursor→`cursor`. Non-zero → print error and the manual command, final code 1.
  - reminders: codex/gemini `approve the hooks once with /hooks`; cursor `experimental: hook format not verified`; project → list files that contain absolute paths.
  - dryRun: print `would create <path>` / `would modify <path>`; write nothing; no runner.
  - uninstall: per platform `removeConfig` (null → `removeIfExists`), delete command files from the manifest entry, drop the entry; remove `paths.scripts` dir when no entry is left; print `npx skills remove …` hint. Missing config → no error.
  - status: per manifest entry `<p> <global|project:<dir>> <version> ok|missing <path>`.
- `cli.ts`: reads version from `../package.json`, assets dir `../assets`, real runner (`spawn` with `stdio:'inherit'`), `readline` ask; `process.exitCode = await run(...)`.
- `README.md`: usage, platforms table (from spec §2), `npx skills` relationship, the `vX` tag-before-publish rule, Cursor experimental note.
- [ ] **Step 1: failing tests** — `args.test.ts`: parsing cases incl. aliases, `all`, missing/unknown platform. `install.test.ts` on temp `HOME` with a fake assets dir and a recording runner: `install --platform all` → runner called with exactly `npx --yes skills add dmytro-rudenko/pasadena#v0.32.0 -a claude-code -a codex -a gemini-cli -a opencode -a cursor -g`; `--project` → no `-g`, claude config at `<cwd>/.claude/settings.local.json`; `--no-skills` and `--dry-run` → runner not called, dry-run writes nothing; runner returns 1 → hooks still installed, exit 1; claude plugin fixture → claude skipped without `--force`, installed with it; second install identical files; `status` lines; `uninstall --platform all` → no Pasadena files left under temp HOME, foreign entries in a pre-seeded `~/.claude/settings.json` and `~/.codex/config.toml` intact; uninstall after deleting a config → exit 0; non-TTY without platform → 2.
- [ ] **Step 2: watch them fail** — module not found.
- [ ] **Step 3: implement.**
- [ ] **Step 4: watch them pass** — `npm --prefix packages/cli test` → `# fail 0`; then `bash tools/npm-installer.acceptance.sh` → `All checks passed.`

## Finish (wolowitz)
`bash tools/npm-installer.acceptance.sh` → `All checks passed.`, N8 last; remove `packages/cli/dist`, `packages/cli/assets` if the gitignore did not already keep them out of status.
