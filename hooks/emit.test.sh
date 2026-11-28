#!/usr/bin/env bash
# Self-check for the platform-aware emitter. Run: bash hooks/emit.test.sh
set -uo pipefail

DIR="$(cd "$(dirname "$0")" && pwd)"
fails=0

assert_eq() {
  if [ "$1" = "$2" ]; then
    echo "  ok  — $3"
  else
    echo "  FAIL — $3"
    echo "        expected: $2"
    echo "        got: $1"
    fails=$((fails + 1))
  fi
}

# shellcheck source=emit.sh
. "$DIR/emit.sh"

# Output of pasadena_emit for one platform, as compact JSON. "-" leaves
# PASADENA_PLATFORM unset; any other value is exported as given (empty included).
emit_as() {
  local platform="$1" event="$2" ctx="$3"
  if [ "$platform" = "-" ]; then
    (unset PASADENA_PLATFORM; pasadena_emit "$event" "$ctx") | jq -c . 2>/dev/null
  else
    (PASADENA_PLATFORM="$platform" pasadena_emit "$event" "$ctx") | jq -c . 2>/dev/null
  fi
}

echo "== claude, codex, opencode: the shape Claude Code gets today =="
assert_eq "$(emit_as claude SessionStart 'hello')" \
  '{"hookSpecificOutput":{"hookEventName":"SessionStart","additionalContext":"hello"}}' "claude: SessionStart"
assert_eq "$(emit_as claude UserPromptSubmit 'hello')" \
  '{"hookSpecificOutput":{"hookEventName":"UserPromptSubmit","additionalContext":"hello"}}' "claude: UserPromptSubmit keeps its name"
assert_eq "$(emit_as claude PostToolUse 'hello')" \
  '{"hookSpecificOutput":{"hookEventName":"PostToolUse","additionalContext":"hello"}}' "claude: PostToolUse keeps its name"
assert_eq "$(emit_as codex SessionStart 'hello')" \
  '{"hookSpecificOutput":{"hookEventName":"SessionStart","additionalContext":"hello"}}' "codex: SessionStart"
assert_eq "$(emit_as codex UserPromptSubmit 'hello')" \
  '{"hookSpecificOutput":{"hookEventName":"UserPromptSubmit","additionalContext":"hello"}}' "codex: UserPromptSubmit keeps its name"
assert_eq "$(emit_as opencode SessionStart 'hello')" \
  '{"hookSpecificOutput":{"hookEventName":"SessionStart","additionalContext":"hello"}}' "opencode: SessionStart"
assert_eq "$(emit_as opencode PostToolUse 'hello')" \
  '{"hookSpecificOutput":{"hookEventName":"PostToolUse","additionalContext":"hello"}}' "opencode: PostToolUse keeps its name"

echo "== byte-identical to the jq call the hooks make today =="
ctx=$'first line\nsecond "quoted" line — Кириличний текст\ttab \\ backslash'
want="$(jq -n --arg e "SessionStart" --arg c "$ctx" '{hookSpecificOutput:{hookEventName:$e,additionalContext:$c}}')"
got="$(unset PASADENA_PLATFORM; pasadena_emit SessionStart "$ctx")"
assert_eq "$got" "$want" "unset: output equals the current jq output byte for byte"
got="$(PASADENA_PLATFORM=claude pasadena_emit SessionStart "$ctx")"
assert_eq "$got" "$want" "claude: output equals the current jq output byte for byte"
got="$(PASADENA_PLATFORM=codex pasadena_emit SessionStart "$ctx")"
assert_eq "$got" "$want" "codex: output equals the current jq output byte for byte"
got="$(PASADENA_PLATFORM=opencode pasadena_emit SessionStart "$ctx")"
assert_eq "$got" "$want" "opencode: output equals the current jq output byte for byte"
assert_eq "$(emit_as claude SessionStart "$ctx" | jq -r '.hookSpecificOutput.additionalContext')" "$ctx" \
  "claude: newlines, quotes, tabs and backslashes survive the round trip"

echo "== gemini: events renamed =="
assert_eq "$(emit_as gemini UserPromptSubmit 'hello')" \
  '{"hookSpecificOutput":{"hookEventName":"BeforeAgent","additionalContext":"hello"}}' "gemini: UserPromptSubmit becomes BeforeAgent"
assert_eq "$(emit_as gemini PostToolUse 'hello')" \
  '{"hookSpecificOutput":{"hookEventName":"AfterTool","additionalContext":"hello"}}' "gemini: PostToolUse becomes AfterTool"
assert_eq "$(emit_as gemini SessionStart 'hello')" \
  '{"hookSpecificOutput":{"hookEventName":"SessionStart","additionalContext":"hello"}}' "gemini: SessionStart unchanged"
assert_eq "$(emit_as gemini SomethingElse 'hello')" \
  '{"hookSpecificOutput":{"hookEventName":"SomethingElse","additionalContext":"hello"}}' "gemini: any other event unchanged"
assert_eq "$(emit_as gemini UserPromptSubmit "$ctx" | jq -r '.hookSpecificOutput.additionalContext')" "$ctx" \
  "gemini: the context survives unchanged"

echo "== cursor: flat additional_context =="
assert_eq "$(emit_as cursor SessionStart 'hello')" '{"additional_context":"hello"}' "cursor: SessionStart"
assert_eq "$(emit_as cursor UserPromptSubmit 'hello')" '{"additional_context":"hello"}' "cursor: the event name is not printed"
assert_eq "$(emit_as cursor PostToolUse "$ctx" | jq -r '.additional_context')" "$ctx" \
  "cursor: the context survives unchanged"

echo "== unset or unknown platform: as claude =="
assert_eq "$(emit_as - SessionStart 'hello')" \
  '{"hookSpecificOutput":{"hookEventName":"SessionStart","additionalContext":"hello"}}' "unset: as claude"
assert_eq "$(emit_as - UserPromptSubmit 'hello')" \
  '{"hookSpecificOutput":{"hookEventName":"UserPromptSubmit","additionalContext":"hello"}}' "unset: UserPromptSubmit keeps its name"
assert_eq "$(emit_as '' PostToolUse 'hello')" \
  '{"hookSpecificOutput":{"hookEventName":"PostToolUse","additionalContext":"hello"}}' "empty value: as claude"
assert_eq "$(emit_as windsurf UserPromptSubmit 'hello')" \
  '{"hookSpecificOutput":{"hookEventName":"UserPromptSubmit","additionalContext":"hello"}}' "unknown value: as claude, no renaming"

echo
if [ "$fails" -gt 0 ]; then
  echo "FAILED: $fails"
  exit 1
fi
echo "All checks passed."
