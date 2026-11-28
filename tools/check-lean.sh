#!/usr/bin/env bash
# Lint the skills-only plugin against the Claude plugin directory policy
# and against drift from the full plugin at the repository root.
# Usage: bash tools/check-lean.sh [lean-dir]   (default: directory/pasadena)
# Prints "<path>: <reason>" per violation and exits 1; exits 0 when clean.
# Requires bash >= 4.4, GNU coreutils/findutils, file, jq.
set -uo pipefail

if ! command -v jq >/dev/null 2>&1; then
  echo "check-lean: jq is required"
  exit 2
fi

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
# The full plugin the lean copy is checked against.
FULL="$ROOT/plugins/pasadena"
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
rel() { realpath -m -s --relative-to="$ROOT" "$1"; }
report() { echo "$(rel "$1"): $2"; violations=$((violations + 1)); }

is_image() { case "${1,,}" in *.png | *.jpg | *.jpeg | *.gif | *.webp | *.ico) return 0 ;; esac; return 1; }

# frontmatter <file>: lines between the opening --- and the next ---,
# after dropping a leading UTF-8 BOM and CR line endings.
frontmatter() {
  LC_ALL=C awk -v bom="$(printf '\357\273\277')" '
    { sub(/\r$/, "") }
    NR == 1 { if (index($0, bom) == 1) $0 = substr($0, 4); if ($0 != "---") exit; next }
    $0 == "---" { exit }
    { print }' "$1"
}

# allowed_tools <file>: one value per line. Accepts a plain or quoted key,
# an inline comma list, a flow list [a, "b"], or "- X" items (indented or
# not) with blank and # comment lines between the key and its items.
allowed_tools() {
  frontmatter "$1" | awk -v sq="'" '
    function emit(v) {
      gsub(/^[ \t]+|[ \t]+$/, "", v)
      if (length(v) >= 2 && (substr(v, 1, 1) == "\"" || substr(v, 1, 1) == sq) && substr(v, length(v), 1) == substr(v, 1, 1))
        v = substr(v, 2, length(v) - 2)
      if (v != "") print v
    }
    {
      key = $0; sub(/[ \t]*:.*/, "", key)
      if (index($0, ":") && (key == "allowed-tools" || key == "\"allowed-tools\"" || key == sq "allowed-tools" sq)) {
        v = $0; sub(/^[^:]*:[ \t]*/, "", v); gsub(/[ \t]+$/, "", v)
        if (v != "") {
          if (substr(v, 1, 1) == "[") { v = substr(v, 2); sub(/\][ \t]*$/, "", v) }
          n = split(v, a, ","); for (i = 1; i <= n; i++) emit(a[i])
          exit
        }
        inlist = 1; next
      }
    }
    inlist && /^[ \t]*$/ { next }
    inlist && /^[ \t]*#/ { next }
    inlist && /^[ \t]*-/ { v = $0; sub(/^[ \t]*-[ \t]*/, "", v); emit(v); next }
    inlist { exit }'
}

# known_ref <name>: a lean skill dir or command file by that name exists.
known_ref() { [ -n "$1" ] && { [ -d "$LEAN/skills/$1" ] || [ -f "$LEAN/commands/$1.md" ]; }; }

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

  if is_image "$base"; then
    case "$(file -b --mime-type "$f")" in
      image/*) ;;
      *) report "$f" "not a valid image" ;;
    esac
    continue
  fi

  # 2. text content
  if [ "$(head -c 2 "$f")" = "#!" ]; then report "$f" "starts with #!"; fi
  if [ "$(tr -d '\000' <"$f" | wc -c)" != "$(wc -c <"$f")" ]; then
    report "$f" "contains NUL"
  elif [ -s "$f" ]; then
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

  # 9. pasadena:<name> resolves to a lean skill or command. When the full
  # name is unknown, trailing -segment parts are dropped one at a time
  # (pasadena:amy-style -> amy); it is reported when no prefix resolves.
  while IFS= read -r ref; do
    name="${ref#pasadena:}"
    n="$name"
    while ! known_ref "$n"; do
      case "$n" in *-*) n="${n%-*}" ;; *) n="" ; break ;; esac
    done
    [ -n "$n" ] || report "$f" "unknown skill pasadena:$name"
  done < <(grep -oE 'pasadena:[a-z][a-z-]*' "$f" | sort -u)
done < <(find "$LEAN" -type f -print0 | sort -z)

# symlinks are never allowed anywhere in the lean tree
while IFS= read -r -d '' f; do
  report "$f" "symlink not allowed"
done < <(find "$LEAN" -type l -print0 | sort -z)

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
done < <(diff <(skill_set "$FULL/skills") <(skill_set "$LEAN/skills"))

# 10. frontmatter fields identical to the root skill
for lf in "$LEAN"/skills/*/SKILL.md; do
  [ -f "$lf" ] || continue
  s="$(basename "$(dirname "$lf")")"
  rf="$FULL/skills/$s/SKILL.md"
  [ -f "$rf" ] || continue
  for field in name description model effort; do
    if [ "$(frontmatter "$lf" | grep -m1 "^$field:")" != "$(frontmatter "$rf" | grep -m1 "^$field:")" ]; then
      report "$lf" "frontmatter $field differs from root"
    fi
  done
done

# 11. verbatim copies
VERBATIM=(
  "commands/bazinga.md=plugins/pasadena/.claude/commands/bazinga.md"
  ".claude-plugin/icon.png=plugins/pasadena/.claude-plugin/icon.png"
  "LICENSE=LICENSE"
  "skills/wolowitz/implementer-prompt.md=plugins/pasadena/skills/wolowitz/implementer-prompt.md"
  "skills/wolowitz/reviewer-prompt.md=plugins/pasadena/skills/wolowitz/reviewer-prompt.md"
  "skills/wolowitz/test-writer-prompt.md=plugins/pasadena/skills/wolowitz/test-writer-prompt.md"
  "skills/sheldon/builder-check-prompt.md=plugins/pasadena/skills/sheldon/builder-check-prompt.md"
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
