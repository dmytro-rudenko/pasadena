# Lean directory plugin — implementation plan

**Goal:** `directory/pasadena/` holds a skills-only copy of Pasadena (Markdown, JSON, PNG only) that the Claude plugin directory can accept from a non-Verified organization, plus `tools/check-lean.sh` that guards it. The root plugin is untouched.
**Spec:** docs/sdd/specs/2026-11-28-lean-directory-plugin.md
**Verification:** `bash tools/lean.acceptance.sh` → last line `All checks passed.`

## Waves
| Wave | Tasks | Why together |
|---|---|---|
| 0 | 0 | alone — acceptance tests, red until the last wave |
| 1 | 1 | alone — every later task verifies itself with `tools/check-lean.sh` |
| 2 | 2, 3, 4, 5, 6, 7, 8, 9 | disjoint write sets: plugin shell vs. one skill folder (or pair) each |

Serialized: Tasks 2–9 all consume `tools/check-lean.sh` (Task 1) for their own check, so they wait for wave 1. Nothing else is shared — each owns a distinct path under `directory/pasadena/`.

## Global constraints
- Root plugin unchanged: `git diff main -- .claude-plugin hooks proto skills .claude` is empty. No task writes outside `directory/pasadena/` and `tools/`.
- `directory/pasadena/` holds exactly the 27 files listed in spec §3.1, nothing else (end state).
- Every `allowed-tools` in `directory/pasadena/` is absent or only `Read`, `Grep`, `Glob`, `LS`, no paths. `disallowed-tools` blocks are kept as in root.
- No text under `directory/pasadena/` contains `journal.sh`, `codex.sh`, `ub-tools`, `CLAUDE_PLUGIN_ROOT`, `$PWD`, `$HOME`, `npx `, `npm install`, `curl `, `wget `.
- `SKILL.md` frontmatter `name`, `description`, `model`, `effort` identical to root.
- Verbatim copies (byte-identical to root): `commands/bazinga.md` (← `.claude/commands/bazinga.md`), `.claude-plugin/icon.png`, `LICENSE`, `skills/wolowitz/{implementer,reviewer,test-writer}-prompt.md`, `skills/sheldon/builder-check-prompt.md`.
- Skill prose stays English (as in root); journal headings `## Goal`, `## Now`, `## Timeline` verbatim.
- Lean journal timeline line format: `- ✎ <text>` under `### YYYY-MM-DD`, no time.
Environment limits: not found (no build; not relevant).

Constraint check: 8 constraints, end state covered by Task 0: `A4 root unchanged`, `A5 exact file list`.

## Review Focus
1. Stale references a grep misses: "session-start digest", "the hook writes…", "`Codex: available`", "`↳` fallback", "beside journal.sh" — each lean skill reads as if no hook exists.
2. `allowed-tools` given inline (`allowed-tools: Read, Bash(x)`) as well as YAML list — check 6 parses both; the word in body text is not frontmatter.
3. `pasadena:<name>` inside a code span or a slash command (`/pasadena:issue`) — check 9 must resolve commands too (`bazinga`, `issue`).
4. A file whose root counterpart is missing (verbatim list) is a violation, not a skip.
5. Lean `raj` still tells Claude how to *create* the journal dir without Bash: Write the file directly (Write creates parents).

---

### Task 0: acceptance tests

**Writes:** `tools/lean.acceptance.sh`
**Executor:** claude
**Covers:**
- "`bash tools/check-lean.test.sh` завершується з кодом `0`" → A1
- "`bash tools/check-lean.sh` завершується з кодом `0`" → A2
- "`claude plugin validate directory/pasadena` не показує помилок" → A3
- "`git diff main -- .claude-plugin hooks proto skills .claude` порожній" → A4 (end state)
- "`find directory/pasadena -type f | sort` збігається з ним [переліком 3.1]" → A5 (end state, run last)

- [x] **Step 1: write the acceptance tests** — `tools/lean.acceptance.sh`, same assert style as `hooks/journal.test.sh` (`ok`/`FAIL` lines, `fails` counter, final `FAILED: N` + exit 1 or `All checks passed.`):
  ```bash
  #!/usr/bin/env bash
  # Acceptance for the lean directory plugin. Run: bash tools/lean.acceptance.sh
  set -uo pipefail
  ROOT="$(cd "$(dirname "$0")/.." && pwd)"; cd "$ROOT"
  fails=0
  pass(){ echo "  ok  — $1"; }; fail(){ echo "  FAIL — $1"; fails=$((fails+1)); }
  run(){ local name="$1"; shift; if out="$("$@" 2>&1)"; then pass "$name"; else fail "$name"; printf '%s\n' "$out" | tail -5 | sed 's/^/        /'; fi; }
  run "A1 check-lean self-test"  bash tools/check-lean.test.sh
  run "A2 check-lean on directory/pasadena" bash tools/check-lean.sh
  if [ -d directory/pasadena ] && out="$(timeout 120 claude plugin validate directory/pasadena 2>&1)" && printf '%s' "$out" | tail -1 | grep -q 'Validation passed'; then pass "A3 claude plugin validate"; else fail "A3 claude plugin validate"; fi
  if [ -z "$(git diff main -- .claude-plugin hooks proto skills .claude)" ]; then pass "A4 root unchanged"; else fail "A4 root unchanged"; fi
  expected='directory/pasadena/.claude-plugin/icon.png
  directory/pasadena/.claude-plugin/plugin.json
  directory/pasadena/LICENSE
  directory/pasadena/PRIVACY.md
  directory/pasadena/README.md
  directory/pasadena/THIRD_PARTY_NOTICES.md
  directory/pasadena/commands/bazinga.md
  directory/pasadena/commands/issue.md
  directory/pasadena/skills/amy/SKILL.md
  directory/pasadena/skills/bernie/SKILL.md
  directory/pasadena/skills/journal/SKILL.md
  directory/pasadena/skills/leonard/SKILL.md
  directory/pasadena/skills/leslie/SKILL.md
  directory/pasadena/skills/pasadena/SKILL.md
  directory/pasadena/skills/penny/SKILL.md
  directory/pasadena/skills/raj/SKILL.md
  directory/pasadena/skills/sheldon/SKILL.md
  directory/pasadena/skills/sheldon/builder-check-prompt.md
  directory/pasadena/skills/stuart/SKILL.md
  directory/pasadena/skills/wolowitz/SKILL.md
  directory/pasadena/skills/wolowitz/implementer-prompt.md
  directory/pasadena/skills/wolowitz/references/finish.md
  directory/pasadena/skills/wolowitz/references/grouped-review.md
  directory/pasadena/skills/wolowitz/references/make-it-right.md
  directory/pasadena/skills/wolowitz/references/two-dispatch.md
  directory/pasadena/skills/wolowitz/reviewer-prompt.md
  directory/pasadena/skills/wolowitz/test-writer-prompt.md'
  actual="$(find directory/pasadena -type f 2>/dev/null | LC_ALL=C sort)"
  if [ "$actual" = "$(printf '%s\n' "$expected" | sed 's/^  //' | LC_ALL=C sort)" ]; then pass "A5 exact file list"; else fail "A5 exact file list"; diff <(printf '%s\n' "$expected" | sed 's/^  //' | LC_ALL=C sort) <(printf '%s\n' "$actual") | sed 's/^/        /'; fi
  echo; if [ "$fails" -gt 0 ]; then echo "FAILED: $fails"; exit 1; fi; echo "All checks passed."
  ```
  (The heredoc-free `expected` list must have no leading spaces in the real file; the `sed` guards against indentation either way. 27 lines = spec §3.1.)
- [x] **Step 2: run them, watch them fail** — `bash tools/lean.acceptance.sh`, expect `FAILED: 4` (A1, A2, A3, A5 fail: nothing exists; A4 passes on arrival).

### Task 1: `tools/check-lean.sh` and its self-test

**Writes:** `tools/check-lean.sh`, `tools/check-lean.test.sh`
**Reads:** spec §3.4, `hooks/journal.test.sh` (assert style), `skills/skills.test.sh` (frontmatter parsing style)
**Depends on:** Task 0
**Executor:** claude
**Complexity:** routine
**Satisfies:** A1
**Interfaces:**
- Produces: `tools/check-lean.sh [lean-dir]`. Default lean-dir `directory/pasadena` relative to ROOT; ROOT = `$(cd "$(dirname "$0")/.." && pwd)`. Prints one line per violation `<path relative to ROOT>: <reason>`; exit 1 if any, else prints `check-lean: ok (<n> files)` and exit 0. Exit 2 with `check-lean: no such directory <dir>` when lean-dir is missing.

Violations and exact reason strings (numbering = spec §3.4):
1. extension not in `md json yaml yml txt png jpg jpeg gif webp ico`, except a file named `LICENSE` at lean root → `file type not allowed`
2. text file (not png/jpg/jpeg/gif/webp/ico): first two bytes `#!` → `starts with #!`; `file -b --mime-encoding` not `utf-8`/`us-ascii` → `not UTF-8`; NUL byte (compare `wc -c` with `tr -d '\000' | wc -c`) → `contains NUL`
3. basename (case-insensitive) `claude.md agents.md claude.local.md hooks.json .mcp.json .lsp.json monitors.json package.json package-lock.json`, or any path component `node_modules` or `.claude` → `forbidden name`
4. file in `.claude-plugin/` other than `plugin.json` or an image → `not allowed in .claude-plugin`
5. `plugin.json` has top-level key `hooks`, `mcpServers`, `lspServers` (use `jq -e 'has("hooks")'`), or `commands` whose value contains `.claude/` → `plugin.json declares <key>`
6. in each `.md` frontmatter (lines between line 1 `---` and the next `---`): `allowed-tools:` inline comma list, or following `  - X` items; every value not exactly `Read|Grep|Glob|LS` → `allowed-tools grants <value>`
7. fixed strings (grep -F) in any text file: `journal.sh`, `codex.sh`, `ub-tools`, `CLAUDE_PLUGIN_ROOT`, `$PWD`, `$HOME`, `npx `, `npm install`, `curl `, `wget ` → `forbidden text: <string>` (one line per file+string)
8. set of directory names in `<lean>/skills/` vs `ROOT/skills/` (dirs only) → path `<lean>/skills`, reason `skill missing: <name>` or `skill extra: <name>`
9. every `pasadena:<name>` (regex `pasadena:[a-z][a-z-]*`) in text files where `<name>` is neither a dir in `<lean>/skills/` nor a file `<lean>/commands/<name>.md` → `unknown skill pasadena:<name>`
10. for each `<lean>/skills/<s>/SKILL.md` with `ROOT/skills/<s>/SKILL.md`: frontmatter lines starting `name:`, `description:`, `model:`, `effort:` differ → `frontmatter <field> differs from root`
11. verbatim map (lean → root): `commands/bazinga.md`→`.claude/commands/bazinga.md`, `.claude-plugin/icon.png`→`.claude-plugin/icon.png`, `LICENSE`→`LICENSE`, `skills/wolowitz/implementer-prompt.md`, `skills/wolowitz/reviewer-prompt.md`, `skills/wolowitz/test-writer-prompt.md`, `skills/sheldon/builder-check-prompt.md` (same path). Lean file absent → skip (A5 owns presence). Root file absent → `root counterpart missing: <rootpath>`. `cmp -s` fails → `differs from root <rootpath>`.

- [ ] **Step 1: write the failing test** — `tools/check-lean.test.sh`: builds a fixture in `mktemp -d`: `$T/tools/check-lean.sh` (copy of the real script), `$T/skills/alpha/SKILL.md` (frontmatter `name: alpha`, `description: d`, `model: sonnet`, `effort: low`, `allowed-tools:` + `  - Read`; body `see pasadena:alpha and pasadena:bazinga`), `$T/.claude/commands/bazinga.md`, `$T/LICENSE`, `$T/.claude-plugin/icon.png` (copied from the real repo's icon), `$T/skills/wolowitz/{implementer,reviewer,test-writer}-prompt.md`, `$T/skills/sheldon/builder-check-prompt.md` (both root and lean need `wolowitz`/`sheldon` dirs: give each a SKILL.md with identical frontmatter). Lean `$T/directory/pasadena/` = copies of all those at their lean paths plus `.claude-plugin/plugin.json` `{"name":"pasadena","version":"0.32.0"}`. Helper `fresh()` recreates `$T` per case. Cases (each asserts exit 1 and output contains the given substring):
  - clean → exit 0, output contains `check-lean: ok`
  - missing dir arg `nope` → exit 2
  - 1 add `x.sh` → `directory/pasadena/x.sh: file type not allowed`
  - 2 add `n.md` with content `#!/bin/sh` → `starts with #!`; add `b.md` with `printf 'a\0b'` → `contains NUL`
  - 3 add `skills/alpha/CLAUDE.md` → `forbidden name`
  - 4 add `.claude-plugin/extra.json` → `not allowed in .claude-plugin`
  - 5 plugin.json with `"hooks":"./h.json"` → `plugin.json declares hooks`
  - 6a list item `  - Bash(git *)` → `allowed-tools grants Bash(git *)`; 6b inline `allowed-tools: Read, Skill(x)` → `allowed-tools grants Skill(x)`; 6c body line `allowed-tools: Bash` after frontmatter → exit 0
  - 7 append `run journal.sh` → `forbidden text: journal.sh`; append `$HOME` → `forbidden text: $HOME`
  - 8 `rm -r` lean `skills/alpha` → `skill missing: alpha`
  - 9 append `pasadena:ghost` → `unknown skill pasadena:ghost`
  - 10 change lean `description:` → `frontmatter description differs from root`
  - 11 append a line to lean `commands/bazinga.md` → `differs from root .claude/commands/bazinga.md`
  End: `FAILED: N`/exit 1 or `All checks passed.`
- [ ] **Step 2: run it, watch it fail** — `bash tools/check-lean.test.sh`, expect `FAILED:` (script absent).
- [ ] **Step 3: implement** `tools/check-lean.sh` per the interface above (bash, `set -uo pipefail`, `find "$LEAN" -type f`, accumulate into a `violations` counter; `jq` for check 5 — present in this environment).
- [ ] **Step 4: run it, watch it pass** — `bash tools/check-lean.test.sh`, expect `All checks passed.`

### Shared rules for Tasks 2–9 (repeated in each task's brief)

Each task copies its root files to the lean path, then edits them per spec §3.3. Self-check after editing: `bash tools/check-lean.sh 2>&1 | grep -E '^directory/pasadena/<own paths>'` prints nothing (other tasks' missing files may still show; only own-path lines count), and `grep -nE 'digest|session-start|SessionStart|hook|Codex|codex|ub-tools|proto server|start\.sh' <own files>` shows only lines that make sense without hooks (e.g. "Claude Code hooks" generally is fine; "the hook writes…" is not).

### Task 2: plugin shell, commands, notices

**Writes:** `directory/pasadena/.claude-plugin/plugin.json`, `directory/pasadena/.claude-plugin/icon.png`, `directory/pasadena/LICENSE`, `directory/pasadena/PRIVACY.md`, `directory/pasadena/THIRD_PARTY_NOTICES.md`, `directory/pasadena/README.md`, `directory/pasadena/commands/bazinga.md`, `directory/pasadena/commands/issue.md`, `directory/pasadena/skills/sheldon/builder-check-prompt.md`, `directory/pasadena/skills/wolowitz/implementer-prompt.md`, `directory/pasadena/skills/wolowitz/reviewer-prompt.md`, `directory/pasadena/skills/wolowitz/test-writer-prompt.md`
**Reads:** `.claude-plugin/plugin.json`, `PRIVACY.md`, `THIRD_PARTY_NOTICES.md`, `README.md`, `.claude/commands/*.md`, spec §3.2, §3.3 items 7–9
**Depends on:** Task 1
**Executor:** claude
**Complexity:** routine
**Satisfies:** A3 (with 3–9), A2/A5 (with 3–9)

- [ ] **Step 1:** `cp` byte-for-byte: `.claude-plugin/icon.png`, `LICENSE`, `.claude/commands/bazinga.md`→`commands/bazinga.md`, the three `skills/wolowitz/*-prompt.md` (not `-codex`), `skills/sheldon/builder-check-prompt.md`.
- [ ] **Step 2:** `plugin.json` = root fields, then: delete `hooks` and `commands`; `"version": "0.32.0"`; `description`: "Spec-driven development run by nine skills named after the Big Bang Theory cast: sheldon shapes the spec through questions, penny builds browser prototype variants before it is written, leonard plans in native plan mode, wolowitz builds the plan's independent tasks in parallel waves behind a draft PR, amy writes the failing test first and demands proof before done, leslie finds the root cause before any fix, bernie checks features end-to-end in the browser, stuart catches broken layouts, and raj keeps the session journal that holds the state between them. Skills only: no hooks or scripts."; `keywords`: root list minus `"hooks"`, `"worktree"`; `privacyPolicyUrl` `https://github.com/dmytro-rudenko/pasadena/blob/main/directory/pasadena/PRIVACY.md`; `termsOfServiceUrl` `https://github.com/dmytro-rudenko/pasadena/blob/main/directory/pasadena/LICENSE`; `homepage` `https://github.com/dmytro-rudenko/pasadena/tree/main/directory/pasadena`. Keep `name`, `author`, `repository`, `documentationUrl`, `supportUrl`, `license`.
- [ ] **Step 3:** `commands/issue.md` = root copy with the `allowed-tools:` line removed; body unchanged.
- [ ] **Step 4:** `PRIVACY.md`: rewrite for skills only — no hooks, scripts, prototype server, Codex log or telemetry; the plugin writes only files in the user's project (`.pasadena/journal/`, `docs/sdd/specs/`, `docs/sdd/plans/`, `docs/sdd/proto/`); optional third-party tools the skills may call if the user has them (GitHub `gh`, Playwright, Claude in Chrome) run under their own terms. Keep root's tone/structure.
- [ ] **Step 5:** `THIRD_PARTY_NOTICES.md`: root copy minus every section about `ub-tools` / unclebob tools (the block around root line 350 "downloads and runs these tools") and any entry for files not shipped (`hooks/`, `proto/`); keep obra/superpowers and other skill-text notices verbatim.
- [ ] **Step 6:** `README.md`: title, one paragraph "Skills-only edition of Pasadena for the Claude plugin directory", the list of the nine skills plus `journal` and commands `/pasadena:bazinga`, `/pasadena:issue` (one line each, from root README), section "Differences from the full plugin" (no automatic journal updates or session-start digest; no Codex delegation; no ub-tools quality gates; no live prototype server; tools are not pre-approved, so expect permission prompts), link to the repository for the full plugin. No install commands.
- [ ] **Step 7: verify** — `bash tools/check-lean.sh 2>&1 | grep -E '^directory/pasadena/(\.claude-plugin|LICENSE|PRIVACY|THIRD|README|commands|skills/sheldon/builder|skills/wolowitz/[a-z-]+-prompt)'` prints nothing; `jq . directory/pasadena/.claude-plugin/plugin.json` parses.

### Task 3: `pasadena`, `journal`, `raj` skills

**Writes:** `directory/pasadena/skills/pasadena/SKILL.md`, `directory/pasadena/skills/journal/SKILL.md`, `directory/pasadena/skills/raj/SKILL.md`
**Reads:** `skills/{pasadena,journal,raj}/SKILL.md`, `hooks/nudge.sh` (routing words), spec §3.3 items 1, 2, 4, 6
**Depends on:** Task 1
**Executor:** claude
**Complexity:** routine
**Satisfies:** A2/A3/A5 (with 2, 4–9)

- [ ] **Step 1:** copy the three root files.
- [ ] **Step 2: frontmatter** — remove `allowed-tools` entries other than `Read`, `Grep`, `Glob` (delete the key if empty). Keep `disallowed-tools` (raj) and every other key unchanged.
- [ ] **Step 3: `pasadena`** — add after the routing list: "Before routing a request with no journal: if it reads as a bug, a failing test or a red check, invoke `pasadena:leslie` first (root cause before any fix); if it reads as new behaviour, invoke `pasadena:amy` first (failing test before code)." Remove any mention of hooks or digests.
- [ ] **Step 4: `raj`** — rewrite per spec §3.3.4: remove "mechanics are written by the hooks", every `journal.sh` call (`note`, `codex-mode`), the `codex-mode:` frontmatter field, "session-start digest/hook injects", the `SessionEnd` `↳` fallback paragraph, and `mkdir -p` (Write creates the folder). Timeline lines: Claude appends with Edit at the end of the file under `### YYYY-MM-DD` (today's date; create the heading when absent) as `- ✎ <text>`, no time. Resume: read the journal frontmatter and `## Now`, then `git log --since=<date of last ### heading>`; reconcile. `## Now` updated at every phase boundary and before every deliberate stop — "nothing writes it for you". Keep Create template, Close steps (gh steps unchanged), language rule, state table.
- [ ] **Step 5: `journal`** — `note` line: "append a `✎` line to `## Timeline` as `raj` describes"; drop "bundled journal script".
- [ ] **Step 6: verify** — shared self-check for `skills/(pasadena|journal|raj)/`.

### Task 4: `sheldon`

**Writes:** `directory/pasadena/skills/sheldon/SKILL.md`
**Reads:** `skills/sheldon/SKILL.md`, spec §3.3 items 1–3, 6
**Depends on:** Task 1
**Executor:** claude
**Complexity:** routine
**Satisfies:** A2/A3/A5 (with 2, 3, 5–9)

- [ ] **Step 1:** copy root. **Step 2:** trim `allowed-tools` to Read/Grep/Glob.
- [ ] **Step 3:** delete the whole "## Codex mode" section, the `Codex: available` / `codex.sh explore` paragraph in "Understand the idea", "have it record the mode with `journal.sh codex-mode`", and Bounded-path mentions of the effective mode / `full` Writes list. Reading the code is Claude's own work.
- [ ] **Step 4:** in "Present the design" add: "Reuse before you write: before designing a new component, helper, hook, layout or page, find the closest existing one (grep by role and by the name you would give it), read it, and extend it; propose new code only when nothing fits, and say what you checked."
- [ ] **Step 5: verify** — shared self-check for `skills/sheldon/SKILL.md`.

### Task 5: `leonard`

**Writes:** `directory/pasadena/skills/leonard/SKILL.md`
**Reads:** `skills/leonard/SKILL.md`, spec §3.3 items 1–3, 3a
**Depends on:** Task 1
**Executor:** claude
**Complexity:** routine
**Satisfies:** A2/A3/A5 (with 2–4, 6–9)

- [ ] **Step 1:** copy root. **Step 2:** trim `allowed-tools` (drop `EnterPlanMode`, `ExitPlanMode`, `ToolSearch`, `AskUserQuestion`, `TodoWrite`, `Bash(...)`).
- [ ] **Step 3:** replace "Reuse what is already duplicated" bullet with: "**Reuse what is already duplicated.** Grep the files the spec touches for code by name and role; each near-copy you find becomes an instruction in the task that touches it: reuse or merge `<file:lines>`, do not copy it a third time."
- [ ] **Step 4:** delete the Codex paragraph (`Codex: available`), `**Executor:**` rules for codex, "Codex mode `full`" subsection, Budget subsection; `**Executor:**` line in templates becomes always `claude` — remove the field from the task template entirely and from Task 0 template, plus the table row/text referring to it.
- [ ] **Step 5: verify** — shared self-check for `skills/leonard/SKILL.md`.

### Task 6: `wolowitz` and its references

**Writes:** `directory/pasadena/skills/wolowitz/SKILL.md`, `directory/pasadena/skills/wolowitz/references/finish.md`, `directory/pasadena/skills/wolowitz/references/grouped-review.md`, `directory/pasadena/skills/wolowitz/references/make-it-right.md`, `directory/pasadena/skills/wolowitz/references/two-dispatch.md`
**Reads:** `skills/wolowitz/**`, spec §3.3 items 1–3, 3a, 6
**Depends on:** Task 1
**Executor:** claude
**Complexity:** complex
**Satisfies:** A2/A3/A5 (with 2–5, 7–9)

- [ ] **Step 1:** copy the five root files. **Step 2:** trim `allowed-tools`.
- [ ] **Step 3: Codex out** — remove every branch on `**Executor:** codex`, `codex.sh`, `implementer-prompt-codex.md`, `codex-tasks.md`, Codex review in `finish.md` (keep the Claude review path), Codex rules in `grouped-review.md` (lines ~34–35, ~50–52). Every task is implemented by a Claude subagent with `implementer-prompt.md`.
- [ ] **Step 4: ub-tools out** — `two-dispatch.md` delete the "the mutation check" bullet (root ~73–84) and fix the list it sat in; `SKILL.md` delete crapper/dryer/mutator steps; `make-it-right.md` rewrite (≤20 lines): after the last wave, Grep the changed files for duplicated blocks by name and role; collect each near-copy as `<file:lines> ↔ <file:lines>`; if any, run one refactor wave through `pasadena:amy` (tests stay green, behaviour unchanged); record the result in the wave's `✎` note. Finish step in `SKILL.md` keeps pointing to `references/make-it-right.md`.
- [ ] **Step 5: journal/hook mentions** — replace "the commit hook records…", "digest", `journal.sh note` with "append a `✎` line to the journal (`raj`)".
- [ ] **Step 6:** in the implementer brief section add the reuse sentence: "Before creating a component, helper, layout or page, find the closest existing one, read it and extend it; write new code only when nothing fits, and say what you checked." (in `SKILL.md`, not in the verbatim `implementer-prompt.md`).
- [ ] **Step 7: verify** — shared self-check for `skills/wolowitz/(SKILL|references)`; `grep -rn 'codex\|Codex' directory/pasadena/skills/wolowitz` prints nothing.

### Task 7: `amy`, `leslie`

**Writes:** `directory/pasadena/skills/amy/SKILL.md`, `directory/pasadena/skills/leslie/SKILL.md`
**Reads:** `skills/amy/SKILL.md`, `skills/leslie/SKILL.md`, spec §3.3 items 1–3, 3a
**Depends on:** Task 1
**Executor:** claude
**Complexity:** routine
**Satisfies:** A2/A3/A5 (with 2–6, 8, 9)

- [ ] **Step 1:** copy root. **Step 2:** trim `allowed-tools` (leslie's `Bash(...codex.sh...)` → key removed).
- [ ] **Step 3:** remove Codex branches in both (10 lines amy, 4 leslie per grep); amy's "Duplication is measured, not eyeballed: `ub-tools.sh dryer …`" → "Look for duplication with Grep by name and role in the files you touched; merge near-copies before calling the step done."
- [ ] **Step 4: verify** — shared self-check for `skills/(amy|leslie)/`.

### Task 8: `penny`

**Writes:** `directory/pasadena/skills/penny/SKILL.md`
**Reads:** `skills/penny/SKILL.md`, spec §3.3 items 1, 2, 5
**Depends on:** Task 1
**Executor:** claude
**Complexity:** routine
**Satisfies:** A2/A3/A5 (with 2–7, 9)

- [ ] **Step 1:** copy root. **Step 2:** trim `allowed-tools` (drop `Artifact`, `Skill(...)`, `AskUserQuestion`, `TodoWrite`, `Bash`).
- [ ] **Step 3:** keep paths `docs/sdd/proto/<slug>/variants/<x>/index.html`, `screens/<name>.html`, `shared/`, copies like `c2`, and the default of publishing through `Artifact` + `artifact-design`. Fallback when no Artifact tool: the user opens the files, or Claude opens them with Playwright / Claude in Chrome when available. Delete "Start the server" section, `start.sh`/`stop.sh`, `.sdd/` runtime, session key, `<link … /_sdd/frame.css>`, frame.css class list, click-event reading. Choice screens carry their own inline CSS; the user names the choice in chat. Keep `decision.md` and the sign-off loop.
- [ ] **Step 4: verify** — shared self-check; `grep -n 'frame.css\|_sdd\|server' directory/pasadena/skills/penny/SKILL.md` shows no server instructions.

### Task 9: `bernie`, `stuart`

**Writes:** `directory/pasadena/skills/bernie/SKILL.md`, `directory/pasadena/skills/stuart/SKILL.md`
**Reads:** `skills/bernie/SKILL.md`, `skills/stuart/SKILL.md`, spec §3.3 items 1, 3b
**Depends on:** Task 1
**Executor:** claude
**Complexity:** routine
**Satisfies:** A2/A3/A5 (with 2–8)

- [ ] **Step 1:** copy root. **Step 2:** trim `allowed-tools` (drop `Skill`, `AskUserQuestion`, `TodoWrite`, `mcp__*`, `Bash(...)`).
- [ ] **Step 3: bernie** — `npx playwright test <file>` (line ~95) → "the project's own e2e command (the script its config or docs name) on `<file>`"; no word `npx`.
- [ ] **Step 4: verify** — shared self-check for `skills/(bernie|stuart)/`.

## Finish (wolowitz)
Run `bash tools/lean.acceptance.sh` → `All checks passed.` A5 and A4 run last. Then PR #64 comment and `raj` close per the full workflow.
