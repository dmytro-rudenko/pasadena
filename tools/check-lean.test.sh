#!/usr/bin/env bash
# Self-check for the lean plugin lint. Run: bash tools/check-lean.test.sh
set -uo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
REPO="$(cd "$HERE/.." && pwd)"
SCRIPT="$HERE/check-lean.sh"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
fails=0

ok() { echo "  ok  — $1"; }
fail() { echo "  FAIL — $1"; fails=$((fails + 1)); }

skill() { # skill <file> <name>
  mkdir -p "$(dirname "$1")"
  cat >"$1" <<EOF
---
name: $2
description: d $2
model: sonnet
effort: low
allowed-tools:
  - Read
---

# $2

See pasadena:alpha and pasadena:bazinga.
EOF
}

# fresh: build a clean fixture repo in $T with a lean tree in $L.
fresh() {
  T="$WORK/case$RANDOM$RANDOM"
  L="$T/directory/pasadena"
  mkdir -p "$T/tools" "$T/.claude/commands" "$T/.claude-plugin"
  cp "$SCRIPT" "$T/tools/check-lean.sh" 2>/dev/null || : >"$T/tools/check-lean.sh"
  cp "$REPO/.claude-plugin/icon.png" "$T/.claude-plugin/icon.png"
  printf 'MIT License\n' >"$T/LICENSE"
  printf -- '---\ndescription: alias\n---\n\nUse pasadena.\n' >"$T/.claude/commands/bazinga.md"
  for s in alpha sheldon wolowitz; do skill "$T/skills/$s/SKILL.md" "$s"; done
  for p in implementer reviewer test-writer; do printf '# %s\n' "$p" >"$T/skills/wolowitz/$p-prompt.md"; done
  printf '# builder\n' >"$T/skills/sheldon/builder-check-prompt.md"

  mkdir -p "$L/.claude-plugin" "$L/commands"
  printf '{"name":"pasadena","version":"0.32.0"}\n' >"$L/.claude-plugin/plugin.json"
  cp "$T/.claude-plugin/icon.png" "$L/.claude-plugin/icon.png"
  cp "$T/LICENSE" "$L/LICENSE"
  cp "$T/.claude/commands/bazinga.md" "$L/commands/bazinga.md"
  cp -R "$T/skills" "$L/skills"
}

# check <name> <expected exit> [substring] — runs the fixture's script.
check() {
  local name="$1" want="$2" sub="${3:-}" out code
  out="$(cd "$T" && bash tools/check-lean.sh "${ARGS[@]}" 2>&1)"
  code=$?
  if [ "$code" != "$want" ]; then
    fail "$name: exit $code, expected $want"
    printf '%s\n' "$out" | head -5 | sed 's/^/        /'
  elif [ -n "$sub" ] && [[ "$out" != *"$sub"* ]]; then
    fail "$name: output lacks '$sub'"
    printf '%s\n' "$out" | head -5 | sed 's/^/        /'
  else
    ok "$name"
  fi
}

ARGS=()

fresh; check "clean tree passes" 0 "check-lean: ok"
fresh; ARGS=(nope); check "missing lean dir" 2 "check-lean: no such directory nope"; ARGS=()

fresh; printf 'echo\n' >"$L/x.sh"
check "1 file type" 1 "directory/pasadena/x.sh: file type not allowed"

fresh; printf '#!/bin/sh\necho\n' >"$L/n.md"
check "2 shebang" 1 "directory/pasadena/n.md: starts with #!"
fresh; printf 'a\0b\n' >"$L/b.md"
check "2 NUL byte" 1 "directory/pasadena/b.md: contains NUL"
fresh; printf 'caf\xe9\n' >"$L/c.md"
check "2 not UTF-8" 1 "directory/pasadena/c.md: not UTF-8"

fresh; printf 'x\n' >"$L/skills/alpha/CLAUDE.md"
check "3 forbidden name" 1 "directory/pasadena/skills/alpha/CLAUDE.md: forbidden name"
fresh; mkdir -p "$L/.claude/commands"; printf 'x\n' >"$L/.claude/commands/a.md"
check "3 .claude folder" 1 "directory/pasadena/.claude/commands/a.md: forbidden name"

fresh; printf '{}\n' >"$L/.claude-plugin/extra.json"
check "4 extra file in .claude-plugin" 1 "directory/pasadena/.claude-plugin/extra.json: not allowed in .claude-plugin"

fresh; printf '{"name":"pasadena","hooks":"./h.json"}\n' >"$L/.claude-plugin/plugin.json"
check "5 plugin.json hooks" 1 "directory/pasadena/.claude-plugin/plugin.json: plugin.json declares hooks"
fresh; printf '{"name":"pasadena","commands":"./.claude/commands"}\n' >"$L/.claude-plugin/plugin.json"
check "5 plugin.json commands in .claude" 1 "plugin.json declares commands"

fresh; sed -i 's/^  - Read$/  - Read\n  - Bash(git *)/' "$L/skills/alpha/SKILL.md"
check "6a list grant" 1 "directory/pasadena/skills/alpha/SKILL.md: allowed-tools grants Bash(git *)"
fresh; sed -i '/^  - Read$/d; s/^allowed-tools:$/allowed-tools: Read, Skill(x)/' "$L/skills/alpha/SKILL.md"
check "6b inline grant" 1 "directory/pasadena/skills/alpha/SKILL.md: allowed-tools grants Skill(x)"
fresh; printf '\nallowed-tools: Bash\n' >>"$L/skills/alpha/SKILL.md"
check "6c body text is not frontmatter" 0 "check-lean: ok"
fresh; printf -- '---\ndescription: c\nallowed-tools: Bash(gh *)\n---\n\nx\n' >"$L/commands/issue.md"
check "6d command grant" 1 "directory/pasadena/commands/issue.md: allowed-tools grants Bash(gh *)"

fresh; printf '\nrun journal.sh note\n' >>"$L/skills/alpha/SKILL.md"
check "7 forbidden text journal.sh" 1 "directory/pasadena/skills/alpha/SKILL.md: forbidden text: journal.sh"
fresh; printf '\nuse $HOME here\n' >>"$L/skills/alpha/SKILL.md"
check "7 forbidden text \$HOME" 1 'directory/pasadena/skills/alpha/SKILL.md: forbidden text: $HOME'

fresh; rm -r "$L/skills/alpha"
check "8 skill missing" 1 "directory/pasadena/skills: skill missing: alpha"
fresh; skill "$L/skills/omega/SKILL.md" omega
check "8 skill extra" 1 "directory/pasadena/skills: skill extra: omega"

fresh; printf '\nsee pasadena:ghost\n' >>"$L/skills/alpha/SKILL.md"
check "9 unknown skill" 1 "directory/pasadena/skills/alpha/SKILL.md: unknown skill pasadena:ghost"

fresh; sed -i 's/^description: d alpha$/description: changed/' "$L/skills/alpha/SKILL.md"
check "10 frontmatter differs" 1 "directory/pasadena/skills/alpha/SKILL.md: frontmatter description differs from root"

fresh; printf 'extra\n' >>"$L/commands/bazinga.md"
check "11 verbatim copy differs" 1 "directory/pasadena/commands/bazinga.md: differs from root .claude/commands/bazinga.md"
fresh; printf '# builder\n' >"$L/skills/sheldon/builder-check-prompt.md"; rm "$T/skills/sheldon/builder-check-prompt.md"
check "11 root counterpart missing" 1 "directory/pasadena/skills/sheldon/builder-check-prompt.md: root counterpart missing: skills/sheldon/builder-check-prompt.md"

echo
if [ "$fails" -gt 0 ]; then
  echo "FAILED: $fails"
  exit 1
fi
echo "All checks passed."
