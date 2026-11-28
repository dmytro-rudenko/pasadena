#!/usr/bin/env bash
# Session journal mechanics. Invoked by Claude Code hooks, JSON arrives on stdin.
# Design: docs/design.md
set -uo pipefail

sub="${1:-}"
arg="${2:-}"

# Hook subcommands get JSON on stdin. `note` and `codex-mode` are invoked by hand and would block on it.
case "$sub" in
  note | codex-mode) input='{}' ;;
  *) input="$(cat)" ;;
esac

# Branches that never get a journal. Override per project or per user.
: "${PASADENA_TRUNK:=main master dev develop trunk}"

. "$(dirname "$0")/emit.sh"

# Where the plugin lives. Claude Code sets it for hooks; tests and hand calls fall back to this file's folder.
: "${CLAUDE_PLUGIN_ROOT:=$(cd "$(dirname "$0")/.." && pwd)}"

# Read a field from the stdin JSON; empty string when absent
jf() { printf '%s' "$input" | jq -r "$1 // empty" 2>/dev/null; }

cwd="$(jf '.cwd')"
[ -n "$cwd" ] || cwd="$PWD"

root="$(git -C "$cwd" rev-parse --show-toplevel 2>/dev/null || true)"
[ -n "$root" ] || exit 0

branch="$(git -C "$root" rev-parse --abbrev-ref HEAD 2>/dev/null || true)"
[ -n "$branch" ] || exit 0
[ "$branch" = "HEAD" ] && exit 0 # detached HEAD: no branch to hang a journal on

slug="${branch//\//-}"
canonical_file="$root/.pasadena/journal/$slug.md"
legacy_file="$root/.claude/journal/$slug.md"

# Journals from before the move to .pasadena/ stay readable so an in-progress
# task is never stranded.
if [ -f "$canonical_file" ]; then
  file="$canonical_file"
elif [ -f "$legacy_file" ]; then
  file="$legacy_file"
else
  file="$canonical_file"
fi
journal_rel="${file#"$root"/}"

is_trunk() { [[ " $PASADENA_TRUNK " == *" $branch "* ]]; }

# Body of section "## <title>" up to the next level-2 heading
extract_section() {
  awk -v hdr="## $1" '
    $0 == hdr { inside = 1; next }
    inside && /^## / { exit }
    inside { print }
  ' "$file"
}

# A frontmatter field. "-" is the file's way of writing "not set", so it comes
# back empty and callers do not have to know the convention.
frontmatter() {
  awk -v k="$1" '
    NR == 1 && $0 == "---" { inside = 1; next }
    inside && $0 == "---" { exit }
    inside && index($0, k ": ") == 1 { print substr($0, length(k) + 3); exit }
  ' "$file" | sed 's/^ *//; s/ *$//; s/^-$//'
}

# Newest sha anchor in the journal: a commit line (●) or a session start line (@)
journal_last_sha() {
  grep -oE '[●@] [0-9a-f]{7,40}' "$file" | tail -1 | awk '{print $2}'
}

# Where this branch left the trunk — the oldest commit a journal can be responsible for
branch_point() {
  local t base
  for t in $PASADENA_TRUNK; do
    base="$(git -C "$root" merge-base HEAD "$t" 2>/dev/null)" || continue
    [ -n "$base" ] && printf '%s' "$base" && return
  done
}

# Timeline notes written since the newest session start: ✎ by the model, ↳ by the fallback
notes_since_start() {
  awk '/▶ start/ { buf = ""; next } /✎|↳/ { buf = buf $0 "\n" } END { printf "%s", buf }' "$file"
}

# ## Now squeezed onto one line. Bash substring expansion is character-based;
# `cut -c` slices bytes and would split a Cyrillic character in half.
now_snippet() {
  local s
  s="$(extract_section 'Now' | tr '\n' ' ' | tr -s ' ' | sed 's/^ *//; s/ *$//')"
  case "$s" in '' | '('*')') return ;; esac
  printf '%s' "${s:0:200}"
}

# The model's ✎ is the good version of this line; this is the stand-in for a
# session that ended before one was written. Appended raw — a continuation line
# must not create its own ### day heading.
append_now_fallback() {
  local snip
  [ -n "$(notes_since_start)" ] && return
  snip="$(now_snippet)"
  [ -n "$snip" ] || return
  printf '  ↳ %s\n' "$snip" >>"$file"
}

# Append a line to the end of the file; the day heading is created on demand
append_line() {
  local today
  today="$(date +%F)"
  grep -q "^### $today\$" "$file" || printf '\n### %s\n' "$today" >>"$file"
  printf '%s\n' "$1" >>"$file"
}

# Hand context back to the session
emit_context() {
  pasadena_emit SessionStart "$1"
}

codex_line() {
  local sh m="" src=global
  sh="${CLAUDE_PLUGIN_ROOT}/hooks/codex.sh"
  if bash "${CLAUDE_PLUGIN_ROOT}/hooks/codex.sh" available >/dev/null 2>&1; then
    printf 'Codex: available — send read-only code lookups to `bash %s explore <prompt-file>` instead of Explore or a read-only fork.' "$sh"
  else
    printf 'Codex: off — do code lookups yourself.'
  fi
  [ -f "$file" ] && m="$(frontmatter codex-mode)"
  case "$m" in
    explore | full) src=branch ;;
    *) m="$(bash "${CLAUDE_PLUGIN_ROOT}/hooks/codex.sh" mode get 2>/dev/null)"; [ -n "$m" ] || m=explore ;;
  esac
  printf '\nCodex mode: %s (%s).' "$m" "$src"
}

# The Codex lines, with their leading newline, on Claude only: handing work to
# Codex from inside Codex makes no sense, and the other platforms are unchecked.
codex_suffix() {
  [ "${PASADENA_PLATFORM:-claude}" = claude ] || return 0
  printf '\n%s' "$(codex_line)"
}

cmd_session_start() {
  if [ ! -f "$file" ]; then
    is_trunk && exit 0
    # The path goes out even with no journal: it is how the skills locate the
    # plugin's own scripts (proto/start.sh sits beside hooks/), and a session
    # that starts one mid-conversation never sees a second digest.
    emit_context "No session journal for branch \`$branch\`. If this task will span more than one session, offer to start one (skill raj). Skip it for a small fix.
Plugin scripts live beside \`$0\`.$(codex_suffix)"
    exit 0
  fi

  local state timeline notes spec plan anchor newlog ctx
  state="$(extract_section 'Now')"
  timeline="$(extract_section 'Timeline' | grep -v '^[[:space:]]*$' | tail -8)"
  # Separate from the 8-line tail: a burst of ● commits would otherwise push
  # every note out of the window. Overlap is cheaper than deduplicating.
  notes="$(grep -E '✎|↳' "$file" | tail -3)"

  # Commits made since the last journal entry — i.e. outside this journal's sight
  anchor="$(journal_last_sha)"
  newlog=""
  if [ -n "$anchor" ] && git -C "$root" cat-file -e "${anchor}^{commit}" 2>/dev/null; then
    newlog="$(git -C "$root" log --oneline "${anchor}..HEAD" 2>/dev/null | head -20)"
  fi

  # The SDD stage follows from these two: no spec means shaping, a spec without
  # a plan means planning, both means building. Cheaper to hand over than to
  # make the next session open the file and look.
  spec="$(frontmatter spec)"
  plan="$(frontmatter plan)"

  ctx="Session journal: \`$journal_rel\` (branch \`$branch\`)."

  if [ -n "$spec" ] || [ -n "$plan" ]; then
    ctx="$ctx

## Artifacts
spec: ${spec:--}
plan: ${plan:--}"
  fi

  ctx="$ctx

## Now
$state
## Recent entries
$timeline"

  if [ -n "$newlog" ]; then
    ctx="$ctx

## Commits since the last journal entry
$newlog"
  fi

  if [ -n "$notes" ]; then
    ctx="$ctx

## Recent notes
$notes"
  fi

  ctx="$ctx

Continue from \"Now\". Update that section at phase boundaries and before pausing — skill raj.
Record what happened at each stage boundary: bash \"$0\" note \"<one line>\"
Plugin scripts live beside \`$0\`.$(codex_suffix)"

  # startup/resume/clear — a new session. compact/fork — same session, no second start line.
  case "$(jf '.source')" in
    startup | resume | clear)
      append_line "- $(date +%H:%M) ▶ start · $branch @ $(git -C "$root" rev-parse --short HEAD)"
      ;;
  esac

  emit_context "$ctx"
  exit 0
}

# Record every commit that appeared since the journal's last sha anchor.
# Compares HEAD instead of parsing the command, so commits made by scripts,
# aliases, jj or an MCP git server are caught too.
cmd_commit() {
  [ -f "$file" ] || exit 0

  local head anchor log sha subject
  head="$(git -C "$root" rev-parse --short HEAD 2>/dev/null || true)"
  [ -n "$head" ] || exit 0
  grep -q "● $head" "$file" && exit 0

  anchor="$(journal_last_sha)"
  # Journal just created, no sha in it yet: the branch point off trunk is the boundary
  [ -n "$anchor" ] || anchor="$(branch_point)"

  if [ -n "$anchor" ] && git -C "$root" cat-file -e "${anchor}^{commit}" 2>/dev/null; then
    # ponytail: capped at 10 — a long rebase won't be replayed in full
    log="$(git -C "$root" log --oneline --reverse "${anchor}..HEAD" 2>/dev/null | tail -10)"
  else
    log="$(git -C "$root" log --oneline -1 2>/dev/null)"
  fi
  [ -n "$log" ] || exit 0

  printf '%s\n' "$log" | while read -r sha subject; do
    grep -q "● $sha" "$file" || append_line "- $(date +%H:%M) ● $sha $subject"
  done
  exit 0
}

# The one thing a hook cannot write: what actually happened. Called by the model.
cmd_note() {
  [ -f "$file" ] || exit 0
  local text
  text="$(printf '%s' "$arg" | tr '\n' ' ' | tr -s ' ' | sed 's/^ *//; s/ *$//')"
  [ -n "$text" ] || exit 0
  append_line "- $(date +%H:%M) ✎ $text"
  exit 0
}

cmd_codex_mode() {
  case "$arg" in
    explore | full) ;;
    *) echo "usage: journal.sh codex-mode explore|full" >&2; exit 2 ;;
  esac
  if [ ! -f "$file" ]; then
    echo "no journal for $branch" >&2
    exit 1
  fi
  if [ "$(head -1 "$file")" != "---" ]; then
    echo "journal has no frontmatter" >&2
    exit 1
  fi
  awk -v m="$arg" '
    NR == 1 && $0 == "---" { inside = 1; print; next }
    inside && index($0, "codex-mode: ") == 1 { next }
    inside && index($0, "plan: ") == 1 { print; print "codex-mode: " m; done = 1; next }
    inside && $0 == "---" { if (!done) print "codex-mode: " m; inside = 0; print; next }
    { print }
  ' "$file" >"$file.tmp" && mv "$file.tmp" "$file"
  append_line "- $(date +%H:%M) ✎ codex-mode: $arg"
  exit 0
}

# Never write two stop markers in a row — SessionEnd can follow StopFailure.
# The ↳ continuation sits below the marker, so it is skipped when looking back.
last_is_stop() { grep -v '^  ↳' "$file" | tail -1 | grep -qE '⏸|✖'; }

cmd_session_end() {
  [ -f "$file" ] || exit 0
  last_is_stop && exit 0

  local head dirty line
  head="$(git -C "$root" rev-parse --short HEAD 2>/dev/null || echo '?')"
  dirty="$(git -C "$root" status --porcelain 2>/dev/null |
    grep -vE '\.(claude|pasadena)/journal/' | awk '{print $NF}' | head -3 | paste -sd, -)"

  line="- $(date +%H:%M) ⏸ pause · ${arg:-other} · HEAD=$head"
  [ -n "$dirty" ] && line="$line · dirty: $dirty"
  append_line "$line"
  append_now_fallback
  exit 0
}

cmd_stop_failure() {
  [ -f "$file" ] || exit 0
  last_is_stop && exit 0
  append_line "- $(date +%H:%M) ✖ stopped · $(jf '.error_type')"
  append_now_fallback
  exit 0
}

case "$sub" in
  session-start) cmd_session_start ;;
  commit) cmd_commit ;;
  note) cmd_note ;;
  codex-mode) cmd_codex_mode ;;
  session-end) cmd_session_end ;;
  stop-failure) cmd_stop_failure ;;
  *) exit 0 ;;
esac
