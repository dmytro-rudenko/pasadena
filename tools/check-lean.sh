#!/usr/bin/env bash
# Lint the skills-only plugin against the Claude plugin directory policy
# and against drift from the full plugin at the repository root.
# Usage: bash tools/check-lean.sh [lean-dir]   (default: directory/pasadena)
# Prints "<path>: <reason>" per violation and exits 1; exits 0 when clean.
set -uo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
arg="${1:-directory/pasadena}"
case "$arg" in
  /*) LEAN="$arg" ;;
  *) LEAN="$ROOT/$arg" ;;
esac
if [ ! -d "$LEAN" ]; then
  echo "check-lean: no such directory $arg"
  exit 2
fi
LEAN="$(cd "$LEAN" && pwd)"

violations=0
rel() { realpath -m --relative-to="$ROOT" "$1"; }
report() { echo "$(rel "$1"): $2"; violations=$((violations + 1)); }

is_image() { case "${1,,}" in *.png | *.jpg | *.jpeg | *.gif | *.webp | *.ico) return 0 ;; esac; return 1; }

# frontmatter <file>: lines between the opening --- and the next ---.
frontmatter() { awk 'NR == 1 { if ($0 != "---") exit; next } $0 == "---" { exit } { print }' "$1"; }

# allowed_tools <file>: one value per line, inline comma list or "  - X" items.
allowed_tools() {
  frontmatter "$1" | awk '
    /^allowed-tools:/ {
      v = $0; sub(/^allowed-tools:[ \t]*/, "", v)
      if (v != "") { n = split(v, a, ","); for (i = 1; i <= n; i++) { gsub(/^[ \t]+|[ \t]+$/, "", a[i]); if (a[i] != "") print a[i] } ; exit }
      inlist = 1; next
    }
    inlist && /^[ \t]+-[ \t]*/ { v = $0; sub(/^[ \t]+-[ \t]*/, "", v); gsub(/[ \t]+$/, "", v); print v; next }
    inlist { exit }'
}

FORBIDDEN_TEXT=(journal.sh codex.sh ub-tools CLAUDE_PLUGIN_ROOT '$PWD' '$HOME' 'npx ' 'npm install' 'curl ' 'wget ')

files=0
while IFS= read -r -d '' f; do
  files=$((files + 1))
  r="${f#"$LEAN"/}"
  base="$(basename "$f")"

  # 1. file type
  if [ "$r" != "LICENSE" ]; then
    case "${base,,}" in
      *.md | *.json | *.yaml | *.yml | *.txt | *.png | *.jpg | *.jpeg | *.gif | *.webp | *.ico) ;;
      *) report "$f" "file type not allowed" ;;
    esac
  fi

  # 3. forbidden names and folders
  case "${base,,}" in
    claude.md | agents.md | claude.local.md | hooks.json | .mcp.json | .lsp.json | monitors.json | package.json | package-lock.json)
      report "$f" "forbidden name" ;;
    *) case "/$r" in */node_modules/* | */.claude/*) report "$f" "forbidden name" ;; esac ;;
  esac

  # 4. .claude-plugin holds plugin.json and images only
  case "$r" in
    .claude-plugin/*)
      if [ "$r" != ".claude-plugin/plugin.json" ] && ! is_image "$base"; then
        report "$f" "not allowed in .claude-plugin"
      fi ;;
  esac

  is_image "$base" && continue

  # 2. text content
  if [ "$(head -c 2 "$f")" = "#!" ]; then report "$f" "starts with #!"; fi
  if [ "$(tr -d '\000' <"$f" | wc -c)" != "$(wc -c <"$f")" ]; then
    report "$f" "contains NUL"
  else
    case "$(file -b --mime-encoding "$f")" in
      utf-8 | us-ascii) ;;
      *) report "$f" "not UTF-8" ;;
    esac
  fi

  # 6. allowed-tools in Markdown frontmatter
  case "$base" in
    *.md)
      while IFS= read -r tool; do
        case "$tool" in Read | Grep | Glob | LS) ;; *) report "$f" "allowed-tools grants $tool" ;; esac
      done < <(allowed_tools "$f") ;;
  esac

  # 7. forbidden text
  for s in "${FORBIDDEN_TEXT[@]}"; do
    grep -qF -- "$s" "$f" && report "$f" "forbidden text: $s"
  done

  # 9. pasadena:<name> resolves to a lean skill or command
  while IFS= read -r ref; do
    name="${ref#pasadena:}"
    [ -d "$LEAN/skills/$name" ] || [ -f "$LEAN/commands/$name.md" ] || report "$f" "unknown skill pasadena:$name"
  done < <(grep -oE 'pasadena:[a-z][a-z-]*' "$f" | sort -u)
done < <(find "$LEAN" -type f -not -path '*/.git/*' -print0 | sort -z)

# 5. plugin.json declarations
pj="$LEAN/.claude-plugin/plugin.json"
if [ -f "$pj" ]; then
  if ! jq -e . "$pj" >/dev/null 2>&1; then
    report "$pj" "plugin.json is not valid JSON"
  else
    for key in hooks mcpServers lspServers; do
      jq -e --arg k "$key" 'has($k)' "$pj" >/dev/null && report "$pj" "plugin.json declares $key"
    done
    jq -e '(.commands // "") | tostring | contains(".claude/")' "$pj" >/dev/null && report "$pj" "plugin.json declares commands"
  fi
fi

# 8. same set of skills as the root
skill_set() { [ -d "$1" ] && find "$1" -mindepth 1 -maxdepth 1 -type d -printf '%f\n' | sort; }
while IFS= read -r line; do
  case "$line" in
    "< "*) report "$LEAN/skills" "skill missing: ${line#< }" ;;
    "> "*) report "$LEAN/skills" "skill extra: ${line#> }" ;;
  esac
done < <(diff <(skill_set "$ROOT/skills") <(skill_set "$LEAN/skills"))

# 10. frontmatter fields identical to the root skill
for lf in "$LEAN"/skills/*/SKILL.md; do
  [ -f "$lf" ] || continue
  s="$(basename "$(dirname "$lf")")"
  rf="$ROOT/skills/$s/SKILL.md"
  [ -f "$rf" ] || continue
  for field in name description model effort; do
    if [ "$(frontmatter "$lf" | grep -m1 "^$field:")" != "$(frontmatter "$rf" | grep -m1 "^$field:")" ]; then
      report "$lf" "frontmatter $field differs from root"
    fi
  done
done

# 11. verbatim copies
VERBATIM=(
  "commands/bazinga.md=.claude/commands/bazinga.md"
  ".claude-plugin/icon.png=.claude-plugin/icon.png"
  "LICENSE=LICENSE"
  "skills/wolowitz/implementer-prompt.md=skills/wolowitz/implementer-prompt.md"
  "skills/wolowitz/reviewer-prompt.md=skills/wolowitz/reviewer-prompt.md"
  "skills/wolowitz/test-writer-prompt.md=skills/wolowitz/test-writer-prompt.md"
  "skills/sheldon/builder-check-prompt.md=skills/sheldon/builder-check-prompt.md"
)
for pair in "${VERBATIM[@]}"; do
  lp="${pair%%=*}"
  rp="${pair#*=}"
  [ -f "$LEAN/$lp" ] || continue
  if [ ! -f "$ROOT/$rp" ]; then
    report "$LEAN/$lp" "root counterpart missing: $rp"
  elif ! cmp -s "$LEAN/$lp" "$ROOT/$rp"; then
    report "$LEAN/$lp" "differs from root $rp"
  fi
done

if [ "$violations" -gt 0 ]; then
  exit 1
fi
echo "check-lean: ok ($files files)"
