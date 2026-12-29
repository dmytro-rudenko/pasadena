---
description: Show or set who picks the effort for Pasadena skills — auto or inherit
argument-hint: "[auto|inherit]"
allowed-tools: Bash(bash ${CLAUDE_PLUGIN_ROOT}/hooks/mode.sh *)
---

Arguments: `$ARGUMENTS`

- `auto` — Pasadena picks the effort for its skills and subagents.
- `inherit` — Pasadena sets no effort; the session's effort stays.

Do exactly one of these, by the arguments:

1. **No arguments.** Run `bash ${CLAUDE_PLUGIN_ROOT}/hooks/mode.sh get effort`
   and reply with one line: `effort: <mode>`.
2. **`auto` or `inherit`.** Run
   `bash ${CLAUDE_PLUGIN_ROOT}/hooks/mode.sh set effort <mode>` and reply with
   `effort: <mode>`, adding that it applies to every project from the next
   request on. When `CLAUDE_CODE_EFFORT_LEVEL` is set in the environment, add
   that it wins over `auto` in the main session.
3. **Anything else.** Name the two valid values; run nothing.
