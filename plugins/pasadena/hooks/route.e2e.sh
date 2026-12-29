#!/usr/bin/env bash
# Paid check: three claude -p calls. Run: bash hooks/route.e2e.sh
set -uo pipefail

PLUGIN="$(cd "$(dirname "$0")/.." && pwd)"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
export XDG_STATE_HOME="$tmp/state"
export CLAUDE_CODE_PLUGIN_DIRS= CLAUDE_CODE_DEBUG_LOG_LEVEL=verbose
unset CLAUDE_CODE_EFFORT_LEVEL
cd "$tmp" || exit 1
fails=0

check() {
  local want_model="$1" want_effort="$2" label="$3" last
  rm -f d.log
  timeout 150 claude -p 'Invoke the pasadena:raj skill with the Skill tool, then reply DONE without any other tool.' \
    --plugin-dir "$PLUGIN" --setting-sources project,local --model sonnet --effort high \
    --allowedTools Skill --debug-file d.log </dev/null >/dev/null 2>&1
  last="$(grep 'API REQUEST DETAIL' d.log | tail -1)"
  if [[ "$last" == *"\"model\":\"claude-$want_model"* && "$last" == *"\"output_config\":{\"effort\":\"$want_effort\""* ]]; then
    echo "  ok  — $label"
  else
    echo "  FAIL — $label: $(grep -oE '"(model|effort)":"[^"]+"' <<<"$last" | tr '\n' ' ')"
    fails=$((fails + 1))
  fi
}

check opus low "auto, auto"
bash "$PLUGIN/hooks/mode.sh" set model inherit
check sonnet low "model inherit"
bash "$PLUGIN/hooks/mode.sh" set effort inherit
check sonnet high "both inherit"

if [ "$fails" -gt 0 ]; then echo "FAILED: $fails"; exit 1; fi
echo "All checks passed."
