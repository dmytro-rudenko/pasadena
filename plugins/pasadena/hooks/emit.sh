# Shared by the hooks: print context in the format of the platform that runs
# them. Source it as `. "$(dirname "$0")/emit.sh"`.
# PASADENA_PLATFORM is claude (default), codex, gemini, opencode or cursor.
#   pasadena_emit <claude-event> <ctx>

pasadena_emit() {
  local event="$1" ctx="$2"
  case "${PASADENA_PLATFORM:-claude}" in
    gemini)
      case "$event" in
        UserPromptSubmit) event=BeforeAgent ;;
        PostToolUse) event=AfterTool ;;
      esac
      ;;
    cursor)
      jq -n --arg c "$ctx" '{additional_context:$c}'
      return
      ;;
  esac
  jq -n --arg e "$event" --arg c "$ctx" '{hookSpecificOutput:{hookEventName:$e,additionalContext:$c}}'
}
