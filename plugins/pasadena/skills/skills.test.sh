#!/usr/bin/env bash
# Self-check for skill frontmatter. Run: bash plugins/pasadena/skills/skills.test.sh
set -uo pipefail

SKILLS="$(cd "$(dirname "$0")" && pwd)"
fails=0

fail() {
  echo "  FAIL — $1"
  fails=$((fails + 1))
}

ok() { echo "  ok  — $1"; }

# Routing skills invoke another skill in the same turn, where a disallowed-tools
# entry would still be in force and would restrict the skill they route into.
routers="pasadena journal leonard amy leslie bernie"
invoked="raj penny"

for dir in "$SKILLS"/*/; do
  name="$(basename "$dir")"
  file="$dir/SKILL.md"
  [ -f "$file" ] || continue
  echo "$name"

  if [ "$(sed -n '1p' "$file")" != "---" ]; then
    fail "$name: frontmatter does not open with ---"
    continue
  fi

  end="$(awk 'NR > 1 && /^---$/ { print NR; exit }' "$file")"
  if [ -z "$end" ]; then
    fail "$name: frontmatter has no closing --- (a dashed setext line is not one)"
    continue
  fi
  ok "$name: frontmatter delimiters"

  fm="$(sed -n "2,$((end - 1))p" "$file")"

  grep -q "^name: $name$" <<<"$fm" ||
    fail "$name: frontmatter name does not match the directory"

  # Path rules are only ever consulted for Edit() and Read(); a Write() path
  # rule is silently ignored and warns at startup.
  if grep -qE '^\s*-?\s*(Write|NotebookEdit|Glob|MultiEdit)\([^)]' <<<"$fm"; then
    fail "$name: path rule on a tool that is never consulted — use Edit() or Read()"
  else
    ok "$name: no ignored path rules"
  fi

  if grep -q '^disallowed-tools:' <<<"$fm"; then
    case " $routers " in
      *" $name "*) fail "$name: routes into another skill, so it must not set disallowed-tools" ;;
      *) ok "$name: disallowed-tools on a leaf skill" ;;
    esac
  fi

  case " $invoked " in
    *" $name "*)
      if sed -n '/^disallowed-tools:/,/^[^[:space:]#]/p' <<<"$fm" |
        grep -qE '^[[:blank:]]+-[[:blank:]]+Agent([[:blank:]]+#.*)?[[:blank:]]*$'; then
        fail "$name: Agent under disallowed-tools would stay in force for the rest of the turn and block later subagent dispatches"
      else
        ok "$name: disallowed-tools leaves Agent available"
      fi
      ;;
  esac
done

PLUGIN="$(cd "$SKILLS/.." && pwd)"
ROOT="$(cd "$PLUGIN/../.." && pwd)"
entrypoints="pasadena journal"
adapted="leslie bernie stuart"

echo "README tables"
for dir in "$SKILLS"/*/; do
  name="$(basename "$dir")"
  case " $entrypoints " in *" $name "*) continue ;; esac
  for readme in README.md README.uk.md; do
    grep -q "^| \`$name\` |" "$ROOT/$readme" ||
      fail "$name: no row in $readme skills table"
  done
done
ok "README tables checked"

echo "Third-party notices"
for name in $adapted; do
  grep -q "skills/$name/SKILL.md" "$ROOT/THIRD_PARTY_NOTICES.md" ||
    fail "$name: not credited in THIRD_PARTY_NOTICES.md"
done
ok "notices checked"

echo "Workflow rules"
require() {
  grep -qF -- "$2" "$SKILLS/$1/SKILL.md" || fail "$1: missing \"$2\""
}
require_ref() {
  grep -qF -- "$2" "$SKILLS/wolowitz/references/$1" 2>/dev/null || fail "references/$1: missing \"$2\""
}
before=$fails
require amy "## Two loops"
require amy "acceptance tests"
require amy "**Tests for existing code.**"
require amy "mutation"
for skill in amy wolowitz; do
  require "$skill" "The final message reports only what was done."
  require "$skill" "no Out of scope or follow-ups section"
done
require leonard "### Task 0: acceptance tests"
require leonard "Wave 0"
require wolowitz "Wave 0"
require wolowitz "never grows"
require sheldon "pasadena:amy"
[ "$fails" -eq "$before" ] && ok "workflow rules checked"

echo "Claude Code only"
before=$fails
for path in .codex-plugin .agents/plugins/marketplace.json plugins/pasadena/hooks/hooks.json plugins/pasadena/.codex-plugin; do
  [ ! -e "$ROOT/$path" ] || fail "$path: Codex artifact still present"
done
hosted="$(git -C "$ROOT" grep -l -E '\.codex-plugin|Codex plan mode|Codex workflow' -- ':!docs/sdd' ':!plugins/pasadena/skills/skills.test.sh')"
[ -z "$hosted" ] || fail "Codex host support mentioned in: $(tr '\n' ' ' <<<"$hosted")"
hosts="$(git -C "$ROOT" grep -l 'host does not prefix' -- plugins/pasadena/skills ':!plugins/pasadena/skills/skills.test.sh')"
[ -z "$hosts" ] || fail "host-neutral skill wording remains in: $(tr '\n' ' ' <<<"$hosts")"
[ "$fails" -eq "$before" ] && ok "no Codex host support left"

echo "Codex delegation"
before=$fails
require leonard "**Executor:** codex | claude"
require leonard "codex.sh available"
require leonard "codex.sh explore"
require leslie "codex.sh explore"
require sheldon "codex.sh explore"
require sheldon "Codex: available"
require leonard "Codex: available"
require leslie "Codex: available"
require wolowitz "codex.sh explore"
require_ref codex-tasks.md "codex.sh red"
require_ref codex-tasks.md "codex.sh green"
require wolowitz "codex.sh review"
require_ref codex-tasks.md "Gate red"
require_ref codex-tasks.md "Gate green"
require_ref codex-tasks.md "implementer-prompt-codex.md"
codex_prompt="$SKILLS/wolowitz/implementer-prompt-codex.md"
if [ -f "$codex_prompt" ]; then
  ! grep -q "Skill tool" "$codex_prompt" || fail "implementer-prompt-codex.md: tells Codex to use the Skill tool"
  grep -qF "only the tests" "$codex_prompt" || fail "implementer-prompt-codex.md: missing \"only the tests\""
else
  fail "skills/wolowitz/implementer-prompt-codex.md: missing"
fi
for readme in README.md README.uk.md; do
  for needle in PASADENA_CODEX_IDLE PASADENA_CODEX_CMD_IDLE PASADENA_CODEX_MODEL "bash plugins/pasadena/hooks/codex.test.sh"; do
    grep -qF -- "$needle" "$ROOT/$readme" || fail "$readme: missing \"$needle\""
  done
done
[ "$fails" -eq "$before" ] && ok "codex delegation documented"

echo "Reuse hook"
before=$fails
for readme in README.md README.uk.md; do
  for needle in PASADENA_REUSE= PASADENA_REUSE_HINT PASADENA_REUSE_SKIP "bash plugins/pasadena/hooks/reuse.test.sh" '`SubagentStart`'; do
    grep -qF -- "$needle" "$ROOT/$readme" || fail "$readme: missing \"$needle\""
  done
done
grep -qF 'Pasadena uses six hooks' "$ROOT/README.md" || fail "README.md: hook count is not six"
grep -qF "Pasadena використовує шість hooks" "$ROOT/README.uk.md" || fail "README.uk.md: hook count is not six"
[ "$fails" -eq "$before" ] && ok "reuse hook documented"

echo "Sync hook"
before=$fails
for readme in README.md README.uk.md; do
  for needle in PASADENA_SYNC=0 "bash plugins/pasadena/hooks/sync.test.sh"; do
    grep -qF -- "$needle" "$ROOT/$readme" || fail "$readme: missing \"$needle\""
  done
done
[ "$fails" -eq "$before" ] && ok "sync hook documented"

echo "Codex mode"
before=$fails
require sheldon "Codex mode: auto"
require sheldon "journal.sh codex-mode"
require sheldon "codex.sh mode get"
require raj "journal.sh codex-mode"
require leonard "Codex mode: full"
require leonard "Codex budget:"
require leonard "codex.sh budget"
require leonard "codex.sh cost estimate"
require wolowitz "Codex mode: full"
require wolowitz "codex budget: exhausted"
require wolowitz "codex.sh cost add"
require wolowitz "codex review: skipped (codex-mode full)"
require amy "codex.sh red"
require amy "codex.sh budget"
mode_cmd="$PLUGIN/.claude/commands/codex-mode.md"
if [ -f "$mode_cmd" ]; then
  for needle in "argument-hint:" "codex.sh mode set" "journal.sh codex-mode" "--branch"; do
    grep -qF -- "$needle" "$mode_cmd" || fail ".claude/commands/codex-mode.md: missing \"$needle\""
  done
else
  fail ".claude/commands/codex-mode.md: missing"
fi
for readme in README.md README.uk.md; do
  for needle in "/codex-mode" "codex.sh budget" "codex-cost.tsv"; do
    grep -qF -- "$needle" "$ROOT/$readme" || fail "$readme: missing \"$needle\""
  done
done
[ "$fails" -eq "$before" ] && ok "codex mode documented"

echo "Issue command"
before=$fails
issue_cmd="$PLUGIN/.claude/commands/issue.md"
if [ -f "$issue_cmd" ]; then
  for needle in "argument-hint:" "gh issue view" "\$0" "pasadena"; do
    grep -qF -- "$needle" "$issue_cmd" || fail ".claude/commands/issue.md: missing \"$needle\""
  done
else
  fail ".claude/commands/issue.md: missing"
fi
for readme in README.md README.uk.md; do
  grep -qF -- "/issue" "$ROOT/$readme" || fail "$readme: missing \"/issue\""
done
[ "$fails" -eq "$before" ] && ok "issue command documented"

echo "Model modes"
before=$fails
for file in "$SKILLS"/*/SKILL.md "$ROOT"/directory/pasadena/skills/*/SKILL.md; do
  ! awk 'NR > 1 && /^---$/ { exit } NR > 1' "$file" | grep -qE '^(model|effort):' ||
    fail "$file: model or effort in frontmatter, the mod sets them"
done
for name in model effort; do
  command="$ROOT/plugins/pasadena/.claude/commands/$name.md"
  grep -qF "hooks/mode.sh set $name" "$command" 2>/dev/null || fail "commands/$name.md: does not set the mode"
  for readme in README.md README.uk.md; do
    grep -qF "/pasadena:$name auto|inherit" "$ROOT/$readme" || fail "$readme: no /pasadena:$name"
  done
done
jq -e '.modules == ["./route.ts"]' "$ROOT/plugins/pasadena/hooks/claude-hooks.json" >/dev/null ||
  fail "claude-hooks.json: route.ts is not a module"
for skill in wolowitz amy; do require "$skill" '`mode.sh get model` and `mode.sh get effort`'; done
require sheldon '`mode.sh get <name>`'
while IFS= read -r file; do
  stale="$(tr '\n' ' ' <"$file" | tr -s ' ' |
    grep -oE 'on `sonnet` at `effort|`sonnet` (reviewer|dispatch|verdict|finding)|`sonnet` \| `x?high`|`opus`/`high` rows|Opus at high effort')"
  [ -z "$stale" ] || fail "$file: stale model text: $(tr '\n' ';' <<<"$stale")"
done < <(find "$SKILLS" "$ROOT/directory/pasadena/skills" -name '*.md')
for readme in README.md README.uk.md; do
  [ "$(grep -c '`sonnet`' "$ROOT/$readme")" -eq 1 ] || fail "$readme: only the Explore row may name sonnet"
done
for file in "$SKILLS"/wolowitz/SKILL.md "$ROOT"/directory/pasadena/skills/wolowitz/SKILL.md {"$SKILLS","$ROOT/directory/pasadena/skills"}/wolowitz/references/grouped-review.md; do
  ! grep -qE 'effort: "' "$file" || fail "$file: a dispatch repeats the level instead of naming Models"
done
require wolowitz 'Before any dispatch run'
grep -qF '.e2e.sh' "$ROOT/packages/cli/scripts/copy-assets.mjs" || fail "copy-assets.mjs: ships the billed live check"
lean_wolowitz="$ROOT/directory/pasadena/skills/wolowitz/SKILL.md"
while IFS= read -r row; do
  grep -qxF -- "$row" "$lean_wolowitz" || fail "lean wolowitz: missing \"$row\""
done < <(grep -E '^\| .* \| `opus` \| `(low|medium|high)` \|$' "$SKILLS/wolowitz/SKILL.md")
[ -z "$(git -C "$ROOT" ls-files .pasadena)" ] || fail ".pasadena is tracked in a public repository"
[ "$fails" -eq "$before" ] && ok "model modes checked"

echo "Model routing"
before=$fails
require leonard '**Complexity:** routine | complex'
require leonard '- the task is `**Complexity:** routine`;'
require leonard 'When in doubt, write `complex`.'
require wolowitz '| Task agent, `routine` | `opus` | `low` |'
require wolowitz '| Task agent, `complex` | `opus` | `medium` |'
require wolowitz '| Task agent or test writer: round 3, Finish | `opus` | `high` |'
require wolowitz '| Test writer alone: Task 0, covering existing code | `opus` | `medium` |'
require wolowitz '| Implementer alone, `routine` | `opus` | `low` |'
require wolowitz '| Implementer alone, `complex` | `opus` | `medium` |'
require wolowitz '| Wave 0 review and grouped wave review | `opus` | `low` |'
require wolowitz '| Whole-branch review | `opus` | `medium` |'
require wolowitz '| `Explore`, when `codex.sh available` exits non-zero | `sonnet` | `low` |'
require wolowitz '## Task agent'
require wolowitz 'test-writer-prompt.md'
require wolowitz 'references/two-dispatch.md'
require wolowitz '- for a task agent or a test writer, the instruction to invoke the `amy` skill'
wolowitz_flat="$(tr '\n' ' ' <"$SKILLS/wolowitz/SKILL.md")"
grep -qF 'A task with no `**Complexity:**` line is `complex`.' <<<"$wolowitz_flat" || fail "wolowitz: missing \"A task with no **Complexity:** line is complex.\""
! grep -qF 'whole `amy` cycle' <<<"$wolowitz_flat" || fail "wolowitz: a routine task still runs the whole amy cycle"
! grep -qF '## Complex tasks' "$SKILLS/wolowitz/SKILL.md" || fail "wolowitz: still has ## Complex tasks"
! grep -qF 'on Fable' "$SKILLS/wolowitz/SKILL.md" || fail "wolowitz: implementers still follow a Fable session"
! grep -qF "session's model" <<<"$wolowitz_flat" || fail "wolowitz: a dispatch still follows the session's model"
! grep -rqF --exclude=skills.test.sh 'complex-tasks.md' "$SKILLS" || fail "wolowitz: complex-tasks.md still referenced"
! grep -rqE '(Red|Green) dispatch' "$SKILLS/wolowitz" || fail "wolowitz: a Red or Green dispatch is still named"
test_writer="$SKILLS/wolowitz/test-writer-prompt.md"
if [ -f "$test_writer" ]; then
  grep -qF 'pasadena:amy' "$test_writer" || fail "test-writer-prompt.md: does not invoke pasadena:amy"
  grep -qF 'only the tests' "$test_writer" || fail "test-writer-prompt.md: missing \"only the tests\""
else
  fail "test-writer-prompt.md: missing"
fi
implementer="$SKILLS/wolowitz/implementer-prompt.md"
! grep -qiw 'amy' "$implementer" || fail "implementer-prompt.md: still mentions amy"
for block in "Red dispatch" "Green dispatch"; do
  ! grep -qF "## $block" "$implementer" || fail "implementer-prompt.md: still has \"$block\""
done
grep -qF 'checksums are recorded' "$implementer" || fail "implementer-prompt.md: does not protect the tests"
require_ref two-dispatch.md 'Gate red'
require_ref two-dispatch.md 'Gate green'
require_ref two-dispatch.md 'test-writer-prompt.md'
[ ! -e "$SKILLS/wolowitz/references/complex-tasks.md" ] || fail "references/complex-tasks.md: still present"
for readme in README.md README.uk.md; do
  grep -qF '| `sheldon`, `leonard`, `leslie`, `amy` | `opus` | `medium` |' "$ROOT/$readme" || fail "$readme: no skill model table"
  grep -qF -- '--advisor' "$ROOT/$readme" || fail "$readme: no advisor note"
done
grep -qF '| Task agent, `complex` task | `opus` | `medium` |' "$ROOT/README.md" || fail "README.md: no task agent row"
grep -qF '| Task agent, `complex`-задача | `opus` | `medium` |' "$ROOT/README.uk.md" || fail "README.uk.md: no task agent row"
! grep -qF 'stays on your own settings' "$ROOT/README.md" || fail "README.md: the main session still stays on the user's settings"
! grep -qF 'лишається на ваших налаштуваннях' "$ROOT/README.uk.md" || fail "README.uk.md: the main session still stays on the user's settings"
for manifest in plugins/pasadena/.claude-plugin/plugin.json .claude-plugin/marketplace.json; do
  grep -qF '"version": "0.35.0"' "$ROOT/$manifest" || fail "$manifest: not on 0.35.0"
done
grep -qF '2026-12-29-model-effort-modes.md' "$ROOT/docs/sdd/specs/2026-11-02-skill-frontmatter-models.md" ||
  fail "docs/sdd/specs/2026-11-02-skill-frontmatter-models.md: no link to the spec that supersedes it"
grep -qF '2026-11-02-skill-frontmatter-models.md' "$ROOT/docs/sdd/specs/2026-11-01-skill-model-routing.md" ||
  fail "docs/sdd/specs/2026-11-01-skill-model-routing.md: no link to the spec that supersedes it"
[ "$fails" -eq "$before" ] && ok "model routing checked"

echo "Grouped review"
before=$fails
! grep -qF '| Wave reviewer and whole-branch review |' "$SKILLS/wolowitz/SKILL.md" || fail "wolowitz: one review row still covers waves and the whole branch"
flat() { cat -- "$1" 2>/dev/null | tr '\n' ' ' | tr -s ' '; }
require_flat() {
  grep -qF -- "$2" <<<"$(flat "$SKILLS/$1/SKILL.md")" || fail "$1: missing \"$2\""
}
require_ref_flat() {
  grep -qF -- "$2" <<<"$(flat "$SKILLS/wolowitz/references/$1")" || fail "references/$1: missing \"$2\""
}
require_flat wolowitz 'one review for every third wave'
require wolowitz 'references/grouped-review.md'
require_flat wolowitz 'while the reviews run'
require_flat wolowitz 'fix(<scope>): whole-branch and security review findings'
require_flat wolowitz 'k mod 3 = 0'
require_flat wolowitz "not the plan's last wave"
require_flat wolowitz 'so uncommitted work is in the diff'
require_ref_flat grouped-review.md 'GROUP_BASE: <sha>'
require_ref_flat grouped-review.md 'git add -N'
require_ref_flat grouped-review.md 'fix(<scope>): review findings for task N'
for ref in two-dispatch.md codex-tasks.md; do
  require_ref_flat "$ref" 'review when the schedule has one'
done
reviewer="$SKILLS/wolowitz/reviewer-prompt.md"
grep -qF 'Review waves `<a>`–`<b>`' "$reviewer" || fail "reviewer-prompt.md: does not review a range of waves"
grep -qF '**The diff:** `git diff <BASE>` —' "$reviewer" || fail "reviewer-prompt.md: the diff misses the working tree"
grep -qF 'reviews every third wave' "$ROOT/README.md" || fail "README.md: wolowitz row does not name the review schedule"
grep -qF 'кожну третю хвилю' "$ROOT/README.uk.md" || fail "README.uk.md: wolowitz row does not name the review schedule"
grep -qF '| Wave 0 and grouped wave reviews, builder check | `opus` | `low` |' "$ROOT/README.md" || fail "README.md: no grouped review row"
grep -qF '| Whole-branch review | `opus` | `medium` |' "$ROOT/README.md" || fail "README.md: no whole-branch review row"
grep -qF '| Ревʼю Wave 0 і груп хвиль, builder check | `opus` | `low` |' "$ROOT/README.uk.md" || fail "README.uk.md: no grouped review row"
grep -qF '| Ревʼю всієї гілки | `opus` | `medium` |' "$ROOT/README.uk.md" || fail "README.uk.md: no whole-branch review row"
! grep -qF '| Reviews, `Explore` fallback |' "$ROOT/README.md" || fail "README.md: old review row still present"
! grep -qF '| Ревʼю, fallback `Explore` |' "$ROOT/README.uk.md" || fail "README.uk.md: old review row still present"
require_flat wolowitz 'A wave closing a group before the last wave'
require wolowitz '| A wave after Wave 0 closes no group, or closes the last one |'
require_ref_flat grouped-review.md 'Without subagents'
require_ref_flat grouped-review.md 'the counter carries on'
require_ref_flat grouped-review.md 'one at a time'
require_ref_flat grouped-review.md 'at step 8 of every wave in the group'
[ "$fails" -eq "$before" ] && ok "grouped review checked"

echo "Upstream adoption"
before=$fails
for file in "$SKILLS"/*/SKILL.md; do
  [ "$(wc -c <"$file")" -lt 20000 ] || fail "$file: 20000 bytes or more, compaction cuts it off"
done
require wolowitz 'references/codex-tasks.md'
require wolowitz 'git merge-base origin/<trunk> HEAD'
! grep -qF 'git merge-base <trunk>' "$SKILLS/wolowitz/SKILL.md" || fail "wolowitz: merge-base on a local trunk"
require wolowitz 'Declined to judge'
require sheldon '## Builder check'
require sheldon '**Who owns the technical choices.**'
[ -f "$SKILLS/sheldon/builder-check-prompt.md" ] || fail "sheldon: builder-check-prompt.md missing"
grep -qF 'skills/sheldon/builder-check-prompt.md' "$ROOT/THIRD_PARTY_NOTICES.md" || fail "builder check: not credited"
require leonard '## Review Focus'
grep -qF 'reasonable person' "$SKILLS/wolowitz/reviewer-prompt.md" || fail "reviewer-prompt.md: missing reasonable person rule"
grep -qF '## Declined to judge' "$SKILLS/wolowitz/reviewer-prompt.md" || fail "reviewer-prompt.md: missing Declined to judge"
[ "$fails" -eq "$before" ] && ok "upstream adoption checked"

echo "Inline design"
before=$fails
! grep -qF 'one subagent per section' "$SKILLS/sheldon/SKILL.md" || fail "sheldon: still fans the design out to subagents"
! grep -qF 'section outline' "$SKILLS/sheldon/SKILL.md" || fail "sheldon: still writes a section outline"
! grep -qF 'without the fan-out' "$SKILLS/sheldon/SKILL.md" || fail "sheldon: still mentions the fan-out"
require sheldon 'Write every section yourself'
require sheldon 'open questions'
require sheldon 'one message through the `AskUserQuestion` tool'
require sheldon 'one approval'
! grep -qF 'After each section, ask whether everything looks right' "$SKILLS/sheldon/SKILL.md" || fail "sheldon: still asks after each section"
grep -qF 'one approval' "$ROOT/README.md" || fail "README.md: sheldon row lacks one approval"
grep -qF 'drafted inline' "$ROOT/README.md" || fail "README.md: sheldon row does not say drafted inline"
! grep -qF 'drafted in parallel' "$ROOT/README.md" || fail "README.md: sheldon row still says drafted in parallel"
grep -qF 'одне погодження' "$ROOT/README.uk.md" || fail "README.uk.md: sheldon row lacks одне погодження"
! grep -qF 'пишуться паралельно' "$ROOT/README.uk.md" || fail "README.uk.md: sheldon row still says пишуться паралельно"
[ "$fails" -eq "$before" ] && ok "inline design checked"

echo "ub-mode quality gates"
before=$fails
require leonard 'ub-tools.sh dryer'
require leonard '**Foundational thinking.**'
require leonard '**Verifiable units.**'
require leonard '**Build the lever.**'
require wolowitz 'references/make-it-right.md'
require wolowitz 'references/finish.md'
require wolowitz 'how it was proved'
require_ref make-it-right.md 'ub-tools.sh crapper'
require_ref make-it-right.md 'ub-tools.sh dryer'
require_ref make-it-right.md 'ub-tools.sh mutator'
require_ref make-it-right.md 'refactor(<scope>): crapper and dryer findings'
require_ref make-it-right.md 'test(<scope>): mutator survivors'
require_ref make-it-right.md 'ub-tools.sh install'
require_ref make-it-right.md '--mutation-warning'
require_ref finish.md 'reviewer-prompt.md'
require amy 'ub-tools.sh dryer'
require amy 'pin, change, prove'
require amy '**Behaviour, not implementation.**'
require amy '**An honest test or none.**'
! grep -qF 'Remove duplication' "$SKILLS/amy/SKILL.md" || fail "amy: still says Remove duplication"
require sheldon '**Attack the premise.**'
require sheldon '**Model the domain.**'
require sheldon '**Subtract before you add.**'
require leslie '**Attack the premise.**'
require leslie 'A guard that only hides'
for prompt in implementer-prompt.md implementer-prompt-codex.md; do
  grep -qF 'Subtract before you add' "$SKILLS/wolowitz/$prompt" || fail "$prompt: missing Subtract before you add"
done
grep -qF 'unclebob/ub-mode' "$ROOT/THIRD_PARTY_NOTICES.md" || fail "ub-mode: not credited"
grep -qF 'unclebob/dryer' "$ROOT/THIRD_PARTY_NOTICES.md" || fail "dryer: not credited"
for readme in README.md README.uk.md; do
  grep -qF 'ub-tools.sh install' "$ROOT/$readme" || fail "$readme: no ub-tools.sh install"
  grep -qF 'PASADENA_DRYER' "$ROOT/$readme" || fail "$readme: no PASADENA_DRYER"
  grep -qF 'bash plugins/pasadena/hooks/ub-tools.test.sh' "$ROOT/$readme" || fail "$readme: no ub-tools check"
done
grep -qF '"version": "0.35.0"' "$PLUGIN/.claude-plugin/plugin.json" || fail "plugin.json: not 0.35.0"
[ "$fails" -eq "$before" ] && ok "ub-mode quality gates checked"

echo "ub-tools codemaster languages"
before=$fails
! grep -rqF 'unchecked: N ''JS' "$SKILLS" || fail "skills: still name the old JS-only unchecked line"
require_flat leonard 'dmytro-rudenko forks'
require_flat leonard 'each language once'
require_ref_flat make-it-right.md 'dmytro-rudenko forks'
require_ref_flat make-it-right.md 'one line per language'
require_ref_flat make-it-right.md 'join the Structure report'
require_ref_flat two-dispatch.md 'Finish reports them'
for tool in dryer crapper mutator; do
  grep -qF "https://github.com/dmytro-rudenko/$tool" "$ROOT/THIRD_PARTY_NOTICES.md" || fail "THIRD_PARTY_NOTICES.md: no $tool fork"
done
for readme in README.md README.uk.md; do
  grep -qF 'github.com/dmytro-rudenko/dryer' "$ROOT/$readme" || fail "$readme: no dryer fork"
  grep -qF 'C++' "$ROOT/$readme" || fail "$readme: no codemaster language list"
done
! grep -qF 'the JS count' "$ROOT/README.md" || fail "README.md: still says the JS count"
for manifest in plugins/pasadena/.claude-plugin/plugin.json .claude-plugin/marketplace.json; do
  grep -qF '"version": "0.35.0"' "$ROOT/$manifest" || fail "$manifest: not on 0.35.0"
done
[ "$fails" -eq "$before" ] && ok "ub-tools codemaster languages checked"

echo "bash and kcov"
before=$fails
grep -qF 'SimonKagstrom/kcov' "$ROOT/THIRD_PARTY_NOTICES.md" || fail "THIRD_PARTY_NOTICES.md: no kcov"
for readme in README.md README.uk.md; do
  grep -qF 'kcov' "$ROOT/$readme" || fail "$readme: no kcov"
  grep -qF 'PASADENA_KCOV' "$ROOT/$readme" || fail "$readme: no PASADENA_KCOV"
done
for manifest in plugins/pasadena/.claude-plugin/plugin.json .claude-plugin/marketplace.json; do
  grep -qF '"version": "0.35.0"' "$ROOT/$manifest" || fail "$manifest: not on 0.35.0"
done
[ "$fails" -eq "$before" ] && ok "bash and kcov checked"

echo "Folded subagents"
before=$fails
require_ref_flat two-dispatch.md 'Send the same agent, through `SendMessage`,'
require_ref_flat two-dispatch.md 'ub-tools.sh mutator'
require_ref_flat two-dispatch.md 'mutator exit: 3'
require_ref_flat two-dispatch.md 'Run mutation checks one at a time'
require_ref_flat two-dispatch.md 'A wave whose only task is not'
require_ref_flat two-dispatch.md '**The checkpoint.**'
! grep -qF 'send every paired implementer' "$SKILLS/wolowitz/references/two-dispatch.md" || fail "references/two-dispatch.md: still sends paired implementers"
require_flat wolowitz 'A wave of one task runs without a subagent'
! grep -qF 'a fresh pair' "$SKILLS/wolowitz/SKILL.md" || fail "wolowitz: round 3 is still a fresh pair"
grep -qF 'implementation half' "$SKILLS/wolowitz/test-writer-prompt.md" || fail "test-writer-prompt.md: no implementation half"
! grep -qF 'separate implementer writes the code' "$SKILLS/wolowitz/test-writer-prompt.md" || fail "test-writer-prompt.md: still names a separate implementer"
grep -qF 'even when you wrote them yourself' "$SKILLS/wolowitz/implementer-prompt.md" || fail "implementer-prompt.md: tests not frozen for a task agent"
require amy 'a task agent runs your red steps'
! grep -qF 'implementer who does not load you' "$SKILLS/amy/SKILL.md" || fail "amy: still names an implementer who does not load her"
require leslie 'both halves run in the task agent'
require_ref_flat grouped-review.md 'to its task agent'
require_ref_flat make-it-right.md 'one task agent'
require_ref codex-tasks.md '**Task agent**'
[ "$fails" -eq "$before" ] && ok "folded subagents checked"

echo "Public interface from the wording"
before=$fails
require sheldon '**Public interface from the wording.**'
require sheldon 'alternative reading'
require sheldon '### Public interface'
grep -qF '<the original task statement' "$SKILLS/sheldon/builder-check-prompt.md" || fail "builder-check-prompt.md: no task statement slot"
grep -qF 'convention' "$SKILLS/sheldon/builder-check-prompt.md" || fail "builder-check-prompt.md: no wording-vs-convention check"
[ "$fails" -eq "$before" ] && ok "public interface from the wording checked"

echo "Environment limits"
before=$fails
require sheldon '**Environment limits.**'
require sheldon 'memory.max'
require sheldon 'not found'
require leonard 'make -j1'
require leonard 'free -m'
require amy '**Heavy commands.**'
require amy 'ulimit -v'
require leonard 'runs alone in its wave'
require leonard 'Environment limits:'
for heavy in 'minus 512 MB' 'systemd-run --user --scope -p MemoryMax=' 'tail -n 50 build.log'; do
  require amy "$heavy"
done
for prompt in implementer-prompt.md implementer-prompt-codex.md; do
  grep -qF '**Heavy commands.**' "$SKILLS/wolowitz/$prompt" || fail "$prompt: missing **Heavy commands.**"
  grep -qF 'ulimit -v' "$SKILLS/wolowitz/$prompt" || fail "$prompt: missing ulimit -v"
  grep -qF 'minus 512 MB' "$SKILLS/wolowitz/$prompt" || fail "$prompt: no memory budget formula"
done
[ "$fails" -eq "$before" ] && ok "environment limits checked"

echo "Numeric bounds with margin"
before=$fails
require sheldon '**Numeric bounds.**'
require sheldon 'strictest reading'
require sheldon '20 % of the allowed range'
require amy 'every reading the spec lists'
require leonard 'pick the solution with margin'
require leonard 'does not replace plan mode'
grep -qF '| Workflow-file location |' "$SKILLS/leonard/SKILL.md" || fail "leonard: no workflow-file location rule"
[ "$fails" -eq "$before" ] && ok "numeric bounds checked"

echo "Adversarial input"
before=$fails
require sheldon '**Adversarial input.**'
require sheldon 'threat model'
require sheldon 'OWASP XSS Filter Evasion Cheat Sheet'
require sheldon 'PayloadsAllTheThings'
require amy 'the spec marks adversarial'
require amy 'headless browser'
require amy 'clean input comes through unchanged'
require leonard '**Allowlist through a real parser.**'
require leonard 'strips known bad patterns with regexes is rejected'
require sheldon 'marks it adversarial'
require amy 'When the corpus cannot be fetched'
[ "$fails" -eq "$before" ] && ok "adversarial input checked"

echo "Placeholders in examples"
before=$fails
require sheldon '**Placeholders in examples.**'
require sheldon '**Parts the user sets up.**'
require sheldon 'contract (path, port, branch)'
require sheldon 'none disabled'
require amy 'For every task, whatever its kind'
require sheldon 'the `git` user for a git server'
require sheldon 'I'"'"'ll set up X'
require leonard '**Placeholders stay open.**'
require amy 'the way an outside checker would'
require amy 'a value other than the example'"'"'s'
[ "$fails" -eq "$before" ] && ok "placeholders in examples checked"

echo "Global constraints bind"
before=$fails
require leonard '**Constraints bind.**'
require leonard 'never makes it optional'
require leonard 'one per end-state line of `## Global constraints`'
require leonard '**Constraint check.**'
require leonard 'Constraint check: <n> constraints'
require leonard '| Global constraint |'
require wolowitz '**Constraints last.**'
require wolowitz "Task 0's end-state constraint tests as the last command"
require sheldon '**Constraints on the end state.**'
require amy 'For each constraint on the end state'
require amy 'every end-state constraint test passes'
[ "$fails" -eq "$before" ] && ok "global constraints checked"

echo "Manifest versions"
manifests="plugins/pasadena/.claude-plugin/plugin.json .claude-plugin/marketplace.json packages/cli/package.json"
before=$fails
for manifest in $manifests; do
  count="$(grep -c '"version"' "$ROOT/$manifest")"
  [ "$count" -eq 1 ] || fail "$manifest: expected one \"version\" line, found $count"
done
versions="$(for manifest in $manifests; do grep -h '"version"' "$ROOT/$manifest"; done | sed 's/[^0-9.]//g' | sort -u)"
if [ -z "$versions" ] || [ "$(wc -l <<<"$versions")" -ne 1 ]; then
  fail "manifest versions differ: $(tr '\n' ' ' <<<"$versions")"
fi
[ "$fails" -eq "$before" ] && ok "manifest versions checked"

echo "skill names"
before=$fails
# Outside the Claude plugin a skill has no `pasadena:` prefix, so every body
# line that names `pasadena:<name>` must also say `in the Claude plugin`.
# Skipped: frontmatter, fenced code blocks, and the literal line below.
name_files=()
while IFS= read -r f; do name_files+=("$f"); done < <(find "$SKILLS" -type f -name '*.md' | sort)
commands=0
for f in "$PLUGIN"/.claude/commands/*.md; do
  [ -f "$f" ] && name_files+=("$f") && commands=$((commands + 1))
done
[ "$commands" -gt 0 ] || fail "skill names: no command files found in $PLUGIN/.claude/commands"
[ "${#name_files[@]}" -gt 0 ] || fail "skill names: no Markdown files found to scan"
for f in "${name_files[@]}"; do
  rel="${f#"$ROOT"/}"
  while IFS= read -r hit; do
    [ -n "$hit" ] || continue
    fail "$hit without a bare-name hint"
  done < <(awk -v rel="$rel" '
    FNR == 1 && $0 == "---" { fm = 1; next }
    fm { if ($0 == "---") fm = 0; next }
    /^[[:space:]]*```/ { fence = !fence; next }
    fence { next }
    $0 == "Review for pasadena:wolowitz" { next }
    index($0, "in the Claude plugin") { next }
    match($0, /pasadena:[a-z][a-z-]*/) { print rel ":" FNR ": " substr($0, RSTART, RLENGTH) }
  ' "$f")
done
[ "$fails" -eq "$before" ] && ok "skill names work outside the plugin"

echo
if [ "$fails" -gt 0 ]; then
  echo "FAILED: $fails"
  exit 1
fi
echo "All checks passed."
