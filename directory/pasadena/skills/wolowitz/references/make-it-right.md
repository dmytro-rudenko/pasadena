# Make it right

Runs in **Finish**, after the last wave closes and before the whole-branch
and security reviews.

1. **Files.** `git diff --name-only $(git merge-base origin/<trunk> HEAD)..HEAD`,
   keeping files that still exist and are not tests.
2. **Duplicates.** Grep those files for duplicated blocks by name and role —
   the same function or component name, the same shape of helper, layout or
   handler. Collect each near-copy as `<file:lines> ↔ <file:lines>`.
3. **Refactor wave.** When there is any, run one fix wave per
   `references/two-dispatch.md` through `pasadena:amy`: it merges the copies
   while the tests stay green and the behaviour stays unchanged. Its
   `**Writes:**` is the files the pairs name plus their test files. Commit
   `refactor(<scope>): merge duplicated code`. No pairs, no wave. In a session
   without subagents, run it yourself through `pasadena:amy`.
4. One round, no loop. Record the result in the final PR comment: the pairs
   found and what was merged. When no pairs are found, put
   `make it right: no duplicates found` there. Pairs left unmerged after the
   one wave go there with their `file:line`. Then start the reviews.
