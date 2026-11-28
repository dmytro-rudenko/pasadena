# Make it right

Runs in **Finish**, after the last wave closes and before the whole-branch,
Codex and security reviews. `ub-tools.sh` sits beside `journal.sh` (the path the session-start digest names on its `Plugin scripts live beside …` line). It always
exits 0 and prints a `<tool> exit: <code>` line, followed by any `unchecked:`
lines, so the exit line is not always the last line.

**Files.** `git diff --name-only $(git merge-base origin/<trunk> HEAD)..HEAD`,
keeping files that still exist and are not tests. The plan's
**Verification** command is mutator's test command. It goes after `--` as one
quoted argument: `ub-tools.sh mutator <files> -- "<test command>"`. crapper
takes none: it runs the project's own tests under its coverage tool, and a
command that writes no coverage report would score every function at 0%.

**Not installed.** When a run prints `unavailable (not installed`, ask the
user once through `AskUserQuestion` whether to run `ub-tools.sh install`: it
downloads the dmytro-rudenko forks of unclebob's dryer, crapper and mutator
at pinned commits and runs them on this machine, and builds kcov from source
with cmake and make, which takes minutes. On no, or on any other
`unavailable`, skip that step and put `<tool>: skipped (<reason>)` in the
final PR comment.

1. **Structure.** Run `ub-tools.sh crapper <files>` and
   `ub-tools.sh dryer <files>`. Findings: every function with CRAP 10 or
   above, every pair at 0.8 or above. A `warning: … is not gitignored` line
   means that folder stays out of every commit. The `unchecked:` lines of
   crapper, dryer and mutator go in the final PR comment as one line per
   language, naming the tools that do not read it. A
   `bash coverage: unavailable (kcov not found)` line, or Bash rows showing
   `N/A`, goes in the final PR comment as one line.
   The findings go to one fix wave per `references/two-dispatch.md`, through
   `amy` (`pasadena:amy` in the Claude plugin) as pin, change, prove: one task agent, who invokes amy,
   pins the current behaviour of every function the findings name in its
   test half; after the checkpoint, its green splits the high-CRAP functions
   and merges the duplicates under Gate green; the unchanged suite proves
   nothing else changed. Its `**Writes:**` is the files the tools named plus
   their test files. Commit
   `refactor(<scope>): crapper and dryer findings`. No findings, no wave.
2. **Tests.** Run `ub-tools.sh mutator --scan <files>` and leave out every
   file with more than 50 sites — mutator's `--mutation-warning` default —
   naming it in the final PR comment. Its `unchecked:` lines join the Structure
   report. Run `ub-tools.sh mutator <the rest> -- "<test command>"`.
   `mutator exit: 3` means survivors: one task agent kills them and covers
   the uncovered lines in its test half, then, after the checkpoint, deletes
   the code no test can reach.
   Commit `test(<scope>): mutator survivors`. `mutator exit: 2` means the
   baseline tests failed: invoke `leslie` (`pasadena:leslie` in the Claude plugin) before anything else.
3. In a session without subagents, run both fix waves yourself through
   `amy` (`pasadena:amy` in the Claude plugin).
4. One round each, no loop. What remains goes in the final PR comment with its
   `file:line`. Then start the reviews.
