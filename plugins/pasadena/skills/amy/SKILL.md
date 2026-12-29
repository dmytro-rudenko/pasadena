---
name: amy
description: Use when the user asks to run a failing test first, write the failing test first, use TDD, implement a feature, fix a bug, or cover existing code with tests. Writes the task's acceptance tests first and watches them fail, then takes each step through its own failing test and the minimum that passes
---

# Test-driven development

Write the test first. Watch it fail. Write the minimum that passes.

**Core principle:** watching the test fail for the predicted reason proves that
it tests the right thing.

This skill declares no tool rules. It is a technique applied inside whichever
skill, task agent or test writer is already running, and its writes are that
caller's writes; a scope declared here would narrow theirs for the rest of the
turn.

Following the full sequence preserves both the letter and the spirit of these
rules.

## The Iron Law

```
A FAILING TEST ALWAYS PRECEDES PRODUCTION CODE
```

Production code written before its test is discarded, and the cycle starts
again with the failing test. A fresh start keeps the test independent of the
implementation and preserves the tests-first sequence.

## When it applies

**Always:** new features, bug fixes, refactors, behaviour changes, and tests
added to code that already exists.

**Exceptions are always stated out loud:**

- **Prototypes.** A `penny` variant is thrown away by design — it
  exists to answer a question and remains outside the maintained product. TDD
  begins from scratch when a prototype's *behaviour* graduates into the real
  implementation.
- **Generated code and configuration.** Tests cover the code that consumes
  them.

Only the stated exceptions alter the TDD sequence.

## Codex mode `full` on a bounded change

This section applies only when `sheldon` handed you an approved Bounded design
with the effective Codex mode `full` — explicit, or resolved from `auto` — and
`codex.sh available` (beside `journal.sh` (the path the session-start digest names on its `Plugin scripts live beside …` line)) exits 0. A task agent, test writer
or implementer dispatched by `wolowitz` skips it: there the builder runs Codex.
Invoked directly, with no classification, `auto` works as `explore` and this
section does not apply.

1. **Budget guard.** Run `codex.sh budget` and
   `codex.sh cost estimate routine`. Go on when `weekly_left` − 10 ≥ estimate
   and `five_hour_left` ≥ estimate, or when `codex.sh budget` exits 1.
   Otherwise say in one line that the Codex budget is short and do the change
   yourself.
2. **Writes.** The file paths listed in the approved design, the test file
   included, are the change's `**Writes:**`; the verification command is the
   one you would run for these tests.
3. **The cycle.** Follow `skills/wolowitz/references/codex-tasks.md` under the
   plugin root: `codex.sh red`, Gate red, `codex.sh green` with `routine`,
   Gate green, fix rounds 1–2 through `codex.sh green`. The prompt file holds this skill's full
   text, then the approved design, in place of `implementer-prompt-codex.md`.
   After round 2, or when any `codex.sh` call exits non-zero, finish the change
   yourself through this skill; on exit `75` tell the user once that Codex is
   off and Claude usage is no longer being saved.
4. **Review.** After Gate green, dispatch a reviewer on `opus` at `effort: "low"` with
   `skills/wolowitz/reviewer-prompt.md`: the commit before the change as
   `BASE`, the approved design in place of the plan and the spec, `-` for task
   numbers and waves. Fix its findings yourself through this skill. Without
   the Agent tool, review the diff yourself. Before it, run
   `mode.sh get model` and `mode.sh get effort` beside `journal.sh`; on
   `inherit`, leave that parameter out.
5. **Cost.** Run `codex.sh cost add routine <delta>`, `<delta>` being
   `weekly_used` from a fresh `codex.sh budget` minus the one from step 1. Skip
   it when negative or when either run exited 1.

Then **Verify before claiming**, as always.

## Any runner counts

TDD is a sequence that works with any framework. Use whatever the repo already
runs. If it has yet to adopt a test framework, a script that exits non-zero on
a failed assertion is a test — `hooks/journal.test.sh` in this repo is exactly
that, and it counts equally. The repository's existing runner remains in use;
a new test framework enters through an explicit dependency decision in the
plan.

## Two loops

TDD runs at two scales: an outer loop over the whole task and an inner loop
over each step inside it.

1. **Outer — acceptance tests first.** Before the first step, write the
   acceptance tests for the whole task: one per completion criterion, taken
   from the spec's Verification section, the bounded design approved in chat,
   or the issue's acceptance criteria. Test what is observable at the task's
   boundary — a public function, an endpoint, a rendered component — rather
   than the steps. Run them and watch each fail for the predicted reason: the
   behaviour is missing. For a criterion with a numeric bound, the test
   computes the value under every reading the spec lists and asserts the
   spec's target with its margin for each, not only the bound under the
   reading the build chose. For a task the spec marks adversarial, the payloads
   come from the public corpus the spec names, fetched or vendored into the
   fixtures with their source recorded, and the output is judged by the
   consumer the threat targets — a headless browser that reports whether any
   script ran, the real shell, the real database — not by a regex over the
   output. A second set checks that clean input comes through unchanged. When
   the real consumer cannot run in the environment, say so in the report and
   judge with its reference parser (html5lib for HTML).
   When the corpus cannot be fetched, say so and rebuild its evasion classes from memory — broken
   tags, control characters, encodings, parser differentials — never only the
   obvious payloads.
   For every task, whatever its kind: for each placeholder the spec lists, test with
   a value other than the example's and with the domain's conventional value
   (the `git` user for a git server, `localhost` for `server`). For a part the
   user sets up, test the way an outside checker would: for login, another
   user and password authentication, not the agent's own key. After the test's
   own clean-up, verify that the state the checker relies on is still in place.
   For each constraint on the end state — from the spec, the plan's
   `## Global constraints` or the approved design — write a test that checks
   it the way an outside checker would, run after every other command,
   including the builds and checks the other tests run; a test that builds
   removes what it built.
2. **Inner — one cycle per step.** Each step takes its own failing test and
   the minimum that passes, as below. After each step, run the acceptance
   tests again: the number failing never grows, and only the ones this step
   was meant to satisfy turn green.
3. **Done when the outer loop is green.** The task ends when every acceptance
   test passes. One still red after the last step means a step is missing; add
   it through its own cycle.

Under `wolowitz`, `leonard` plans the outer loop as Task 0 in Wave 0. For every
later task a task agent runs your red steps and stops on red; after the
controller's checkpoint, the same agent writes the code under the implementer's
rules. Working alone, you run both.

## Red → Green → Refactor

### RED — write one failing test

One behaviour. A name that describes that behaviour. Use real code, with mocks
reserved for unavoidable boundaries.

**Before you write it, name the production change that would make this test
fail.** Say it in one sentence. A valid test always names a production change
that could make it fail; this keeps the assertion tied to behaviour the code
can get wrong.

Three more rules that keep a test honest:

- **Assert on real behaviour.** `expect(attempts).toBe(3)` tests the code;
  `expect(mock).toHaveBeenCalledTimes(3)` describes the substitute.
- **Test-only helpers live in test utilities.** Production classes remain free
  of test hooks and flags, so their behaviour stays identical in every
  environment.
- **Understand a dependency's side effects before mocking it.** A faithful mock
  reproduces the write, retry and throw that affect the behaviour under test.

### Verify RED — watch it fail

**Mandatory. Always run it and read the output.**

- The missing behaviour must produce a **failure**. Runtime and syntax errors
  are corrected first so the test reaches its assertion.
- The failure message must be the one you predicted.
- An initial pass proves that the behaviour already exists. Choose a test that
  exposes the missing behaviour while production code remains unchanged.
- **Tests for existing code.** When the task is to cover behaviour that
  already exists, the test passes on arrival, so prove it by mutation: make
  the production change you named, watch the test fail with the predicted
  message, revert the change, and watch it pass. A test that survives the
  mutation checks nothing and is rewritten. The mutation never reaches the
  diff.

### GREEN — the minimum that passes

The simplest thing that makes this test pass. The change includes only the
parameters, options and error paths the current test demands. Later tests can
expand that scope when the behaviour requires it.

### Verify GREEN — watch it pass

Run it again. The new test passes, every other test still passes, and the
output is clean and expected.

If the test still fails, continue changing the production code while the test
remains fixed. If another test breaks, restore the full suite immediately.

### REFACTOR

Only once green. Improve names, extract helpers, and keep each decision in one
place. Duplication is measured, not eyeballed: `ub-tools.sh dryer <files you
touched>` (beside `journal.sh`) lists the pairs at 0.8 or above; merge them.
Refactor as pin, change, prove: a test pins what the code does, the structure
changes, the same tests prove nothing else did. Then the next failing test.

## What a test is worth

- **Behaviour, not implementation.** A test calls the code the way its user
  does and checks what that user would see. A test that would still pass if
  every function returned nothing is thrown out.
- **An honest test or none.** When an honest test is impractical, say so out
  loud, like the exceptions in `## When it applies`, and write none rather
  than one that checks nothing.
- **The smallest edit.** Ship the smallest change that solves the problem.

## Decision rules

| Situation | Rule |
|---|---|
| The behaviour looks simple | Write the small test; simple code still benefits from a thirty-second regression check. |
| Implementation exists before its test | Discard the implementation and restart with the failing test so the test proves it can catch the bug. |
| Tests-after appears equivalent | Tests-first answers "what should this do?" before implementation can bias which cases are covered. |
| A manual check already passed | Add a repeatable automated record that runs consistently under pressure. |
| Significant implementation time is already spent | Treat that time as sunk cost and choose the trustworthy TDD rewrite. |
| Early code seems useful as a reference | Discard it so the test remains independent of the implementation. |
| Exploration is needed first | Explore freely, discard the exploration, and begin maintained work with TDD. |
| The behaviour is hard to test | Simplify the interface; test difficulty exposes design difficulty. |
| TDD appears slower | Use the fast path that catches bugs before commit, prevents regressions and supports safe refactoring. |
| The existing area lacks tests | Add the test for the part being changed. |

## Sequence acceptance gate

A valid cycle has a test written first, an initial failure for the predicted
reason, a clear explanation of that failure, and only then the minimum
production change. Every test remains part of the maintained suite. When any
part of this sequence is missing, discard the production change and restart
with the test.

## When stuck

| Problem | What it means |
|---|---|
| The test shape is unclear | Write the API you wish existed, then the assertion. |
| The test is complicated | The design is complicated. Simplify the interface. |
| The test requires mocks for every dependency | The code is too coupled. Inject the dependency. |
| The setup is enormous | Extract helpers. If it stays enormous, simplify the design. |
| The test fails for a reason you did not predict | Stop changing code and invoke the `leslie` skill with the Skill tool (`pasadena:leslie` in the Claude plugin). |

## Bug fixes

When the cause is not yet known, invoke the `leslie` skill with the Skill tool
(`pasadena:leslie` in the Claude plugin), first; the reproducing test below is leslie's Phase 4.

Every bug fix begins with a test that reproduces it. Watch it fail — that
failure proves you found the actual bug rather than a neighbouring one — then
fix it. The test now also prevents the regression.

## Verify before claiming

Every claim that something passes, is fixed or is done rests on a command run
**in this same message**, with its output shown rather than paraphrased.

```
IDENTIFY the command that proves the claim → RUN it in full → READ the output and exit code → only then STATE the claim, with the evidence
```

If the output contradicts the claim, state the actual status with that output
instead.

These are not evidence: "should work", "probably", "looks right", the result of
an earlier run, and a subagent's report that carries no output. A delegated
task is checked through its diff and a fresh run of its verification.

**Heavy commands.** A build, training run or other memory-heavy command runs
under a cap, so its failure ends the command and not the agent's session:
`(ulimit -v <budget_kb>; timeout <seconds> make -j1) > build.log 2>&1`. The
budget is the memory limit from the spec or the plan's `## Global constraints`
minus 512 MB for the agent, in KB; when the limit is `not found` or `max`,
start from the `available` column of `free -m`. `ulimit -v` bounds one
process's virtual memory, not the whole cgroup: keep the build to one job, and
for toolchains that reserve a large address space (JVM, Go, Node, ASan) use
`systemd-run --user --scope -p MemoryMax=<budget>` where it works. Before a
full build, compile the heaviest single file under the same cap. When the
capped command fails, read `tail -n 50 build.log`; it is a failed
verification, and that output is its evidence.

| Claim | Requires | Not sufficient |
|---|---|---|
| Tests pass | Test output with 0 failures | A previous run, "should pass" |
| Bug fixed | The reproducing test now passes | Code changed, assumed fixed |
| Build succeeds | Build exit 0 | Linter passing |
| Delegated task done | The diff and its verification output | The agent's "success" report |

## Before calling the work done

- [ ] The task's acceptance tests were written first, watched failing, and now pass
- [ ] After the last command, every end-state constraint test passes: your own builds and checks left nothing a constraint rules out
- [ ] Every new behaviour has a test
- [ ] You watched each one fail, and the failure was the expected one
- [ ] You wrote the minimum that passed
- [ ] Everything is green and the output is clean
- [ ] Tests assert on real behaviour
- [ ] The output of the latest run is shown, not summarised
- [ ] Edge cases and error paths are covered

Completion begins after every box is ticked. Otherwise, restart with the test.

The final message reports only what was done. Work the future depends on is
done inside the task, not handed back as a next step; anything merely adjacent
goes unmentioned — no Out of scope or follow-ups section.
