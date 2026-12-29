---
description: Show or set who picks the model for Pasadena skills — auto or inherit
argument-hint: "[auto|inherit]"
allowed-tools: Bash(bash ${CLAUDE_PLUGIN_ROOT}/hooks/mode.sh *)
---

Arguments: `$ARGUMENTS`

- `auto` — Pasadena picks the model for its skills and subagents.
- `inherit` — Pasadena sets no model; the session's model stays.

Do exactly one of these, by the arguments:

1. **No arguments.** Run `bash ${CLAUDE_PLUGIN_ROOT}/hooks/mode.sh get model`
   and reply with one line: `model: <mode>`.
2. **`auto` or `inherit`.** Run
   `bash ${CLAUDE_PLUGIN_ROOT}/hooks/mode.sh set model <mode>` and reply with
   `model: <mode>`, adding that it applies to every project from the next
   request on.
3. **Anything else.** Name the two valid values; run nothing.
