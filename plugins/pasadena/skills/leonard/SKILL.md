---
name: leonard
description: Use when the user asks to plan the implementation, write an implementation plan, break an agreed spec into tasks, or identify parallel work. Runs native plan mode, declares file sets, and computes parallel waves
model: opus
effort: high
allowed-tools:
  - EnterPlanMode
  - ExitPlanMode
  - ToolSearch
  - Read
  - Grep
  - Glob
  - AskUserQuestion
  - TodoWrite
  - Skill(pasadena:wolowitz)
  - Skill(pasadena:raj)
  - Skill(pasadena:amy)
  - Edit(docs/sdd/plans/**)
  - Bash(git status *)
  - Bash(git log *)
  - Bash(git diff *)
  - Bash(git show *)
  - Bash(git add *)
  - Bash(git commit *)
  - Bash(ls *)
  - Bash(rg *)
  - Bash(wc *)
  - Bash(bash ${CLAUDE_PLUGIN_ROOT}/hooks/codex.sh *)
  - Bash(bash ${CLAUDE_PLUGIN_ROOT}/hooks/ub-tools.sh dryer *)
---

# Planning

Turn an agreed spec into self-contained tasks a subagent can execute, and
declare which of them can run at the same time.

## Tools

Read anything. **The only file this skill writes is the plan**,
`docs/sdd/plans/YYYY-MM-DD-<slug>.md`. Step 5's journal update goes through
`raj`, which owns that file. No production code changes here — the plan
describes them and `wolowitz` makes them.

This skill deliberately carries no `disallowed-tools`: step 5 invokes
`wolowitz` inside the same turn, and a restriction declared here would still
be in force when the builder's first wave starts.

Two things make this different from writing a plan by hand: the approval gate
always uses **native plan mode** when it is available, and every task declares
the files it writes. Those declarations let the builder run independent tasks
in parallel.

## Before you start

Begin with an agreed spec. Work that still needs an agreed spec returns to
`sheldon` first. The shaping classifier routes *bounded* work directly from an
approved in-chat design to implementation, while a *spike* produces an answer;
both paths remain outside the plan-document flow.

## 1. Use plan mode

Enter plan mode as the first action of this skill: call the `EnterPlanMode`
tool — when it is deferred, load it first with
`ToolSearch("select:EnterPlanMode")`. Plan mode keeps exploration read-only and
puts the implementation plan in front of the user as the approval gate. Fall
back to chat only when the session exposes no `EnterPlanMode` at all: present
the same plan there and wait for explicit approval before making changes.

A location for workflow files named by the user or the task — "keep the plan
under /tmp/x" — is where step 5 copies the approved plan. It
does not replace plan mode: enter it all the same and write the plan into the
native plan file.

Explore before decomposing — this is where a plan's quality is won or lost.
Gather context deliberately, so every task carries what an implementer needs:

- **Read the stack.** Framework and versions, the test runner, the naming and
  folder conventions, and the existing helpers and abstractions the tasks
  should reuse. Name them by path in the tasks — every task reuses the relevant
  utilities already present in the repository.
- **Restate the goal of each task** in actionable terms: what exists or changes
  once that task is done.
- **Enumerate every file** each task creates, modifies, or reads. This is what
  becomes the task's `**Writes:**` and `**Reads:**` lines below, and what the
  wave computation keys on — so getting it exact here is what makes the parallel
  waves safe.
- **Reuse what is already duplicated.** Run `ub-tools.sh dryer <paths>` —
  the script sits beside `journal.sh` (the path the session-start digest names on its `Plugin scripts live beside …` line) — on every file and folder the spec
  says the work touches. Each pair it reports at 0.8 or above becomes an
  instruction in the task that touches it: reuse or merge `<file:lines>` and
  `<file:lines>`, do not copy them a third time. When it prints
  `unavailable (not installed`, ask the user once through `AskUserQuestion`
  whether to run `ub-tools.sh install` (it downloads the dmytro-rudenko forks
  of unclebob's tools and runs them, and builds kcov from source with
  cmake and make, which takes minutes). Any other `unavailable` goes in the
  plan header as one line. The `unchecked:` lines go there as one line too,
  each language once with the tools that do not read it. Planning goes on.
- **Foundational thinking.** Get the data shape right first: the task that
  fixes a type, schema or data structure comes before the logic that uses it,
  and whatever helps every later task goes in the earliest wave.
- **Verifiable units.** Each task ends in a state one command can check; a
  task that cannot be checked on its own is split or merged.
- **Margin, not the edge.** When Verification holds a number near a bound, the
  task that produces it gets a step to pick the solution with margin: generate
  candidates, score each under every reading the spec lists, and keep the one
  whose worst reading sits farthest inside the bound. A step that only checks
  "≤ bound" does not stand in for it.
- **Allowlist through a real parser.** For a task the spec marks adversarial,
  the plan parses the input with the parser the consumer uses or its reference
  implementation (html5lib for HTML, a shell lexer, parameterised queries),
  keeps only the elements, attributes and URL schemes on an explicit
  allowlist, and serialises the result again. A plan that
  strips known bad patterns with regexes is rejected: every pattern it misses
  is a bypass. Fetching or vendoring the attack corpus is a task in the
  earliest wave.
- **Placeholders stay open.** The plan leaves every placeholder in the spec open
  to substitution. For a part the user sets up, the tasks keep every common
  setup working. Treat login with the agent's own key and user as one possible
  setup.
- **Build the lever.** When one change repeats across many places and is not
  obvious at a glance, plan one task that does a single unit by hand and one
  that builds the tool doing the rest, matched against that unit.

When the session-start digest says `Codex: available` (no digest: run
`codex.sh available` beside `journal.sh` once), the reading past two or three
pinpoint lookups — everything you would otherwise read file by file or send to
`Explore` or a read-only fork — goes to `codex.sh explore <prompt-file>`: ask for the stack,
conventions, reusable helpers and the files each task touches, as facts with
`file:line`. You draw the conclusions. Confirm with one `Read` or `grep` every
fact a task will rely on — a signature, a name, a path — before it goes into
the plan. When `codex.sh explore` exits non-zero, do the reading yourself; on
exit `75` also tell the user once that Codex is off and Claude usage is no
longer being saved.

## 2. Write the plan into the native plan file

**The file contains only the decomposition.** Plan mode normally asks "what
will you do once I approve?" The user approves the task list `wolowitz` will
execute. Step 5 handles persistence, journal updates, and the commit as
bookkeeping after approval.

**Write for an implementer whose repository context comes entirely from their
own task.** The plan provides every value needed for implementation, even when
that makes it longer than a plan written for the user to skim.

Header:

```markdown
# <Feature> — implementation plan

**Goal:** what exists when this is done.
**Spec:** docs/sdd/specs/YYYY-MM-DD-<slug>.md
**Prototype:** docs/sdd/proto/<slug>/decision.md   (when there was one)
**Verification:** the exact command that must pass, and its expected last line.

## Global constraints
Project-wide rules, with exact values copied verbatim from the spec. Every
task's requirements implicitly include this section.
Environment limits: <nproc, memory limit, timeout — copied from the spec, or `not found`>

## Review Focus
Up to five inputs or failure modes the spec implies but no task's tests exercise,
one line each: the condition and what a reasonable person would expect, most
likely first. Add a test for each line to the task that owns the code.
```

When the spec records environment limits, every step that runs into them gets
concrete parameters: `make -j1` on one CPU, fewer iterations or a smaller batch
to fit the timeout. Its first step is a guard that checks free memory with
`free -m`. A heavy task runs alone in its wave: tasks of one wave share one
memory limit.

**Constraints bind.** Each line of `## Global constraints` binds every task.
A step may add work to meet a constraint; it never makes it optional or
conditional, never leaves it to the user, and never argues it away as
harmless or as a product of the user's own command. A constraint on the end
state — which files exist and which do not, a port, a size — gets its own
test in Task 0, run after every other command, so leftovers of the build and
of the agent's own checks fail it. The `Environment limits:` line is an input
to the steps, not an end-state constraint.

Then one block per task:

```markdown
### Task 3: `↳` fallback at end of session

**Writes:** `hooks/journal.sh`, `hooks/journal.test.sh`
**Reads:** `docs/design.md`
**Depends on:** Task 1
**Executor:** codex
**Complexity:** routine
**Interfaces:**
- Consumes: the `✎` marker written by `cmd_note` (Task 1).
- Produces: `append_now_fallback` — appends `  ↳ <one line, ≤200 chars>`;
  silent when a `✎` already follows the newest `▶ start`.

- [ ] **Step 1: write the failing test** — <the actual test code>
- [ ] **Step 2: run it, watch it fail** — `bash hooks/journal.test.sh`,
      expect `FAILED: 2`
- [ ] **Step 3: implement** — <the actual code>
- [ ] **Step 4: run it, watch it pass** — expect `All checks passed.`
```

`**Writes:**` is load-bearing: the wave computation and the builder's staging
both key on it. Each task writes only the files it declares.

`**Executor:** codex | claude` says who implements the task. Write `codex`
only when all of these hold:

- `**Writes:**` names at most 3 files, one of them a test;
- no other task names it in `**Depends on:**`;
- every name, string, number and signature is given in the task text;
- the task is `**Complexity:** routine`;
- `codex.sh available` exits 0 while you plan.

Otherwise write `claude`. Task 0 is always `**Executor:** claude`. The user
sees the split when approving the plan.

**Codex mode `full`.** The effective mode is the branch journal's
`codex-mode:` line when present, else `codex.sh mode get`; read it when you
plan, since the digest's `Codex mode:` line is only the value at session start.
When the effective mode is `full` (`Codex mode: full`) and `codex.sh available`
exits 0, the five
conditions above do not apply: every task except Task 0 is a candidate for
`codex`, and the budget below decides which candidates get it. Write each
candidate's text so it stands alone — Codex sees only its prompt, never the
conversation or the spec. `**Complexity:**` is written as usual; it picks the
model of a Claude fallback. An effective mode of `auto` (no journal line and
`codex.sh mode get` prints `auto`) means `sheldon` left no resolution: plan as
in `explore`.

Budget, once every task has its `**Complexity:**`: run `codex.sh budget`,
`codex.sh cost estimate routine` and `codex.sh cost estimate complex` once
each.

1. `headroom` = `weekly_left` − 10; the 10 is the reserve.
2. Order the candidates: `routine` first, then `complex`, each group by task
   number.
3. Walk that order and give a candidate `codex` while its estimate plus the
   estimates already given fits in `headroom`; every candidate that does not
   fit is `claude`.
4. Under the plan header write one line:
   `Codex budget: weekly <left>% left, reserve 10%, <k>/<n> tasks to codex (estimate <sum>%)`.
5. When `codex.sh budget` exits 1 the budget is unknown: every candidate gets
   `codex` and the line reads `Codex budget: unknown, all <n> tasks to codex`.
   The build-time guard and exit `75` stay as protection.

In `explore`, none of this applies and no `Codex budget:` line is written.

`**Complexity:** routine | complex` decides which models build the task. Write
`complex` when at least one of these holds:

- the task touches concurrency, persisted state or migrations, or security;
- it produces a contract named in another task's `**Depends on:**`, and the task
  text does not give that contract's full shape;
- the repository has no example to model its test on.

Otherwise write `routine`. When in doubt, write `complex`. Task 0 carries no
`**Complexity:**` line: it always runs on Opus at high effort.

`**Interfaces:**` exists because an implementer sees only their own task. It is
how they learn the names and signatures their neighbours produce.

**Task 0 is always the acceptance tests** — the outer loop of `amy`, one test
per completion criterion in the spec's Verification section, and
one per end-state line of `## Global constraints`:

```markdown
### Task 0: acceptance tests

**Writes:** `<the acceptance test files only>`
**Executor:** claude
**Covers:** <each completion criterion and end-state constraint, quoted from the spec>

- [ ] **Step 1: write the acceptance tests** — <the actual test code>
- [ ] **Step 2: run them, watch them fail** — `<command>`, expect `<line>`:
      the behaviour is missing
```

Task 0 writes no production code and has no green step. Every later task names
the acceptance tests it turns green in a `**Satisfies:**` line, and together
those lines cover every test Task 0 wrote. An end-state constraint test may
pass on arrival: it needs no red step and no `**Satisfies:**` owner, since
`wolowitz` runs it last, in Finish.

Steps follow `amy`: failing test, watch it fail, minimum that passes, watch it
pass. One action per step, with the literal command and its expected output.

**Every field has a final value.** Replace "TBD", "add appropriate error
handling", "write tests for the above", and "similar to Task 2" with the exact
decision or code. Repeat the code because agents read tasks out of order.

## 3. Compute the waves

Task B must come after task A when any of these hold:

1. B declares `**Depends on:** A`;
2. their `**Writes:**` sets intersect, so one agent at a time owns that file in
   the shared worktree;
3. B's `Consumes:` names something A's `Produces:` defines.

Everything else can run together. Group by topological level and put the table
at the top of the plan:

```markdown
## Waves
| Wave | Tasks | Why together |
|---|---|---|
| 0 | 0 | alone — acceptance tests, red until the last wave |
| 1 | 1 | alone — everything reads its output |
| 2 | 2, 7 | disjoint: proto/ vs skills/amy/ |
| 3 | 3, 5, 9 | disjoint: three separate files |
```

Wave 0 holds Task 0 alone, and every other task depends on it.

A wave of one is normal and is exactly the old sequential flow. Group tasks
only when the dependency rules above prove that they can run together.

**Say what you had to serialize and why.** "Tasks 1–3 all write
`hooks/journal.sh`, so they are three waves" is information the builder and
the reader both want.

## 4. Present the plan for approval

**Constraint check.** Before `ExitPlanMode`, read every step against every
line of `## Global constraints`. A step that weakens one — `optionally`, `if
the user wants`, `harmless`, `leave it` — is rewritten as required work.
Under that section write one line:
`Constraint check: <n> constraints, end state covered by Task 0: <test names>`.

Present the plan through the plan-mode approval control (`ExitPlanMode`);
use chat as the fallback approval surface. If the user asks for changes, revise
the plan and present it again. User feedback directly produces the next
revision.

**This is the only approval gate in planning, and it is the start of
building.** Approval authorizes execution of the decomposition, including its
immediate persistence and the start of wave 1. One plan and one gate cover this
transition.

## 5. Persist it, then build

Approval unblocks writing, so do all of this in the turn right after it — it
is bookkeeping rather than a checkpoint. Continue directly through all four
steps:

1. copy the approved plan to `docs/sdd/plans/YYYY-MM-DD-<slug>.md`;
2. have `raj` set `plan:` in the journal frontmatter to that path — this is
   what tells the next session the stage is *building*, and it is what
   `wolowitz` reads in its setup;
3. commit both;
4. `✎` note: the execution state enabled by the decomposition.

Then invoke `wolowitz` and start Wave 0. `wolowitz` runs every wave through to
the finish in this session — its code work is in subagents, so it does not stop
at wave boundaries; the user's next say is the finished branch or a genuine
ruling that forces a halt.

## Decision and acceptance rules

| Situation | Rule |
|---|---|
| Plan content | The approved file contains the executable decomposition; step 5 persists it after approval. |
| Approval transition | Approval immediately persists the plan and starts wave 1. `wolowitz` then runs every wave through to the finish. |
| Plan-mode gate | Planning opens by calling `EnterPlanMode`, with one-keystroke UI approval as the gate. |
| Workflow-file location | A given folder for the plan is where step 5 copies it; planning still opens in plan mode. |
| File ownership | Every `Writes:` set names the exact files the builder stages and the wave computation uses. |
| Wave independence | Tasks share a wave only when their write sets and interfaces satisfy the dependency rules above. |
| Task context | Each task supplies exact values and complete steps for an implementer seeing that task in isolation. |
| Repeated work | Each task repeats the full instruction because agents read tasks out of order. |
| Context gathering | The stack scan and file enumeration happen up front, so every task rests on a verified convention. |
| Global constraint | Binds every task: a step adds work to meet it and never makes it optional. Each end-state constraint has a Task 0 test. |
