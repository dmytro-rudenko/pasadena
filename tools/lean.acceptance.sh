#!/usr/bin/env bash
# Acceptance for the lean directory plugin. Run: bash tools/lean.acceptance.sh
set -uo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT" || exit 1
fails=0

pass() { echo "  ok  — $1"; }
fail() { echo "  FAIL — $1"; fails=$((fails + 1)); }
run() {
  local name="$1" out
  shift
  if out="$("$@" 2>&1)"; then
    pass "$name"
  else
    fail "$name"
    printf '%s\n' "$out" | tail -5 | sed 's/^/        /'
  fi
}

run "A1 check-lean self-test" bash tools/check-lean.test.sh
run "A2 check-lean on directory/pasadena" bash tools/check-lean.sh

a3_out="no directory/pasadena"
if [ -d directory/pasadena ] &&
  a3_out="$(timeout 120 claude plugin validate directory/pasadena 2>&1)" &&
  printf '%s\n' "$a3_out" | tail -1 | grep -q 'Validation passed'; then
  pass "A3 claude plugin validate"
else
  fail "A3 claude plugin validate"
  printf '%s\n' "$a3_out" | tail -5 | sed 's/^/        /'
fi

trunk=main
git rev-parse -q --verify "$trunk" >/dev/null || trunk=origin/main
if ! git rev-parse -q --verify "$trunk" >/dev/null; then
  fail "A4 root unchanged — neither main nor origin/main resolves"
elif ! a4_out="$(git diff --stat "$trunk" -- .claude-plugin hooks proto skills .claude 2>&1)"; then
  fail "A4 root unchanged — git diff failed"
  printf '%s\n' "$a4_out" | tail -5 | sed 's/^/        /'
elif [ -z "$a4_out" ]; then
  pass "A4 root unchanged (vs $trunk)"
else
  fail "A4 root unchanged (vs $trunk)"
  printf '%s\n' "$a4_out" | tail -10 | sed 's/^/        /'
fi

expected="$(LC_ALL=C sort <<'LIST'
directory/pasadena/.claude-plugin/icon.png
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
directory/pasadena/skills/wolowitz/test-writer-prompt.md
LIST
)"
actual="$(find directory/pasadena -type f 2>/dev/null | LC_ALL=C sort)"
if [ "$actual" = "$expected" ]; then
  pass "A5 exact file list"
else
  fail "A5 exact file list"
  diff <(printf '%s\n' "$expected") <(printf '%s\n' "$actual") | head -10 | sed 's/^/        /'
fi

echo
if [ "$fails" -gt 0 ]; then
  echo "FAILED: $fails"
  exit 1
fi
echo "All checks passed."
