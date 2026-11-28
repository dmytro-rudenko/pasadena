#!/usr/bin/env bash
set -uo pipefail

DRYER_SHA=ad371d460854b937039410d2c3889a4da94a753a
CRAPPER_SHA=17287cf15a9baa399e498101509f763d6e615995
MUTATOR_SHA=b9cca1c38d2e614224908d711839d8319a5d486d
UB_REPO=https://github.com/dmytro-rudenko
# codemaster languages a pinned tool may not read. A pin bump changes the SHA
# and the tool's *_READS line in the same commit.
LANGS=(JavaScript Kotlin "C#" PHP Ruby C "C++")
DRYER_READS=""
CRAPPER_READS="JavaScript"
# mutator finds files via crapper but has own per-language code; pin bumps check it.
MUTATOR_READS="$CRAPPER_READS"
KCOV_SHA=a39874f938ce13f7a65f253120d1ec946b349ffe
# kcov names its build version with git describe, so the tag is fetched too.
KCOV_TAG=v43
KCOV_REPO=https://github.com/SimonKagstrom/kcov.git
KCOV_ENV=()
UB_HOME="${XDG_DATA_HOME:-${HOME:-}/.local/share}/pasadena/ub-tools"

TOOL_ARGS=()
PATHS=()
CMD=""
RUN=()

python_ok() {
  command -v python3 >/dev/null 2>&1 &&
    python3 -c 'import sys; sys.exit(sys.version_info < (3, 11))' 2>/dev/null
}

resolve() {
  local tool="$1" var exe
  var="PASADENA_$(tr '[:lower:]' '[:upper:]' <<<"$tool")"
  exe="${!var:-}"
  if [ -n "$exe" ]; then
    [ -x "$exe" ] || { echo "$tool: unavailable ($var is not executable)"; return 1; }
    RUN=("$exe")
    return 0
  fi
  if exe="$(command -v "$tool" 2>/dev/null)"; then
    RUN=("$exe")
    return 0
  fi
  if [ -d "$UB_HOME/lib/$tool" ]; then
    python_ok || { echo "$tool: unavailable (python3 >= 3.11 not found)"; return 1; }
    RUN=(env "PYTHONPATH=$UB_HOME/lib${PYTHONPATH:+:$PYTHONPATH}" python3 -m "$tool")
    return 0
  fi
  echo "$tool: unavailable (not installed; run ub-tools.sh install)"
  return 1
}

resolve_kcov() {
  local exe="${PASADENA_KCOV:-}"
  KCOV_ENV=()
  if [ -n "$exe" ]; then
    if [ -x "$exe" ]; then KCOV_ENV=("KCOV=$exe"); else echo "kcov: unavailable (PASADENA_KCOV is not executable)"; fi
    return 0
  fi
  if exe="$(command -v kcov 2>/dev/null)"; then KCOV_ENV=("KCOV=$exe"); return 0; fi
  [ -x "$UB_HOME/kcov/bin/kcov" ] && KCOV_ENV=("KCOV=$UB_HOME/kcov/bin/kcov")
  return 0
}

split_args() {
  local seen=0 arg rest=()
  for arg in "$@"; do
    if [ "$seen" = 1 ]; then
      rest+=("$arg")
    elif [ "$arg" = "--" ]; then
      seen=1
    elif [ -e "$arg" ]; then
      case "$arg" in
        /*) ;;
        *) arg="$PWD/$arg" ;;
      esac
      TOOL_ARGS+=("$arg")
      PATHS+=("$arg")
    else
      TOOL_ARGS+=("$arg")
    fi
  done
  if [ "${#rest[@]}" -eq 1 ]; then
    CMD="${rest[0]}"
  elif [ "${#rest[@]}" -gt 1 ]; then
    CMD="$(printf '%q ' "${rest[@]}")"
    CMD="${CMD% }"
  fi
}

project_root() {
  git rev-parse --show-toplevel 2>/dev/null || echo "$PWD"
}

warn_ignored() {
  local root="$1" dir
  git -C "$root" rev-parse --is-inside-work-tree >/dev/null 2>&1 || return 0
  for dir in .metrics target coverage; do
    git -C "$root" check-ignore -q "$dir/.probe" ||
      echo "warning: $dir is not gitignored; do not commit it"
  done
}

lang_exts() {
  case "$1" in
    JavaScript) echo "js jsx mjs cjs" ;;
    Kotlin) echo "kt kts" ;;
    "C#") echo "cs" ;;
    PHP) echo "php" ;;
    Ruby) echo "rb" ;;
    C) echo "c h" ;;
    "C++") echo "cc cpp cxx hpp hh hxx" ;;
  esac
}

lang_count() {
  local lang="$1" p ext names=()
  shift
  for ext in $(lang_exts "$lang"); do
    [ "${#names[@]}" -gt 0 ] && names+=(-o)
    names+=(-iname "*.$ext")
  done
  local files=(-type f \( "${names[@]}" \)
    ! -name '*.test.*' ! -name '*.spec.*' ! -name 'test_*' ! -name '*_test.*'
    ! -name '*_tests.*' ! -name '*_spec.*' ! -name '*Test.*' ! -name '*Tests.*'
    ! -name '*IT.*' ! -iname '*.min.js' -print)
  for p in "$@"; do
    find "$p" -maxdepth 0 "${files[@]}"
    find "$p" -mindepth 1 \
      \( -type d \( -name node_modules -o -name dist -o -name build -o -name out \
      -o -name coverage -o -name target -o -name .git -o -name vendor \
      -o -name __pycache__ -o -name .venv -o -name venv -o -name obj \
      -o -name test -o -name tests -o -name spec -o -name specs \
      -o -name __tests__ \) -prune \) -o "${files[@]}"
  done 2>/dev/null | wc -l | tr -d ' '
}

unchecked_report() {
  local tool="$1" var reads lang count
  shift
  var="$(tr '[:lower:]' '[:upper:]' <<<"$tool")_READS"
  reads=" ${!var} "
  for lang in "${LANGS[@]}"; do
    case "$reads" in *" $lang "*) continue ;; esac
    count="$(lang_count "$lang" "$@")"
    [ "$count" -gt 0 ] && echo "unchecked: $count $lang files ($tool does not read $lang)"
  done
  return 0
}

cmd_dryer() {
  resolve dryer || return 0
  if [ "${#PATHS[@]}" -eq 0 ]; then
    PATHS=("$PWD")
    TOOL_ARGS+=("$PWD")
  fi
  local scratch rc
  scratch="$(mktemp -d)"
  "${RUN[@]}" --root "$scratch" --threshold 0.8 "${TOOL_ARGS[@]}"
  rc=$?
  rm -rf "$scratch"
  echo "dryer exit: $rc"
  unchecked_report dryer "${PATHS[@]}"
  return 0
}

cmd_crapper() {
  resolve crapper || return 0
  local root
  root="$(project_root)"
  warn_ignored "$root"
  resolve_kcov
  env ${KCOV_ENV[@]+"${KCOV_ENV[@]}"} "${RUN[@]}" --root "$root" --threshold 10 ${TOOL_ARGS[@]+"${TOOL_ARGS[@]}"}
  echo "crapper exit: $?"
  local scope=("$root")
  [ "${#PATHS[@]}" -gt 0 ] && scope=("${PATHS[@]}")
  unchecked_report crapper "${scope[@]}"
}

cmd_mutator() {
  resolve mutator || return 0
  local root extra=()
  root="$(project_root)"
  warn_ignored "$root"
  [ -n "$CMD" ] && extra=(--test-command "$CMD")
  case " ${TOOL_ARGS[*]-} " in
    *" --scan "*) ;;
    *) extra+=(--max-workers 3) ;;
  esac
  resolve_kcov
  env ${KCOV_ENV[@]+"${KCOV_ENV[@]}"} "${RUN[@]}" --root "$root" ${extra[@]+"${extra[@]}"} ${TOOL_ARGS[@]+"${TOOL_ARGS[@]}"}
  echo "mutator exit: $?"
  local scope=("$root")
  [ "${#PATHS[@]}" -gt 0 ] && scope=("${PATHS[@]}")
  unchecked_report mutator "${scope[@]}"
}

# fetch_pinned <src> <repo> <sha> [extra refspec]: a fresh checkout of <sha>.
fetch_pinned() {
  local src="$1" repo="$2" sha="$3" ref=FETCH_HEAD
  rm -rf "$src" && mkdir -p "$src" && git -C "$src" init -q &&
    git -C "$src" fetch -q --depth 1 "$repo" "$sha" || return 1
  if [ "$#" -gt 3 ]; then
    git -C "$src" fetch -q --depth 1 "$repo" "$4" || return 1
    ref="$sha"
  fi
  git -C "$src" checkout -q "$ref"
}

# first_missing <tool>...: prints the first tool not on PATH; fails when all are there.
first_missing() {
  local tool
  for tool in "$@"; do
    command -v "$tool" >/dev/null 2>&1 || { echo "$tool"; return 0; }
  done
  return 1
}

build_kcov() {
  local src="$1" dir="$2"
  fetch_pinned "$src" "$KCOV_REPO" "$KCOV_SHA" "refs/tags/$KCOV_TAG:refs/tags/$KCOV_TAG" &&
    cmake -S "$src" -B "$src/build" -DCMAKE_BUILD_TYPE=Release &&
    make -C "$src/build" -j2 &&
    cp "$src/build/src/kcov" "$dir/bin/kcov" &&
    chmod +x "$dir/bin/kcov"
}

install_kcov() {
  local dir="$UB_HOME/kcov" src="$UB_HOME/src/kcov" tool
  if [ -x "$dir/bin/kcov" ] && [ "$("$dir/bin/kcov" --version 2>/dev/null)" = "kcov $KCOV_TAG" ]; then
    echo "installed: kcov in $dir/bin"; return 0
  fi
  if tool="$(first_missing cmake c++ make)"; then
    echo "install: kcov skipped ($tool not found)"; return 0
  fi
  mkdir -p "$dir/bin"
  build_kcov "$src" "$dir" >"$dir/build.log" 2>&1 ||
    { echo "install: kcov build failed (see $dir/build.log)"; return 0; }
  echo "installed: kcov in $dir/bin"
}

fetch_tools() {
  local tool sha
  for tool in dryer crapper mutator; do
    case "$tool" in
      dryer) sha="$DRYER_SHA" ;;
      crapper) sha="$CRAPPER_SHA" ;;
      mutator) sha="$MUTATOR_SHA" ;;
    esac
    fetch_pinned "$UB_HOME/src/$tool" "$UB_REPO/$tool.git" "$sha" ||
      { echo "install: failed to fetch $tool@$sha"; return 1; }
  done
}

cmd_install() {
  command -v git >/dev/null 2>&1 || { echo "install: unavailable (git not found)"; return 0; }
  python_ok || { echo "install: unavailable (python3 >= 3.11 not found)"; return 0; }
  fetch_tools || return 0
  python3 -m pip install --quiet --upgrade --target "$UB_HOME/lib" \
    "$UB_HOME/src/dryer" "$UB_HOME/src/crapper" "$UB_HOME/src/mutator" ||
    { echo "install: pip failed"; return 0; }
  echo "installed: dryer crapper mutator in $UB_HOME"
  install_kcov
}

sub="${1:-}"
[ "$#" -gt 0 ] && shift
split_args "$@"
case "$sub" in
  install) cmd_install ;;
  dryer) cmd_dryer ;;
  crapper) cmd_crapper ;;
  mutator) cmd_mutator ;;
  *) echo "usage: ub-tools.sh install | dryer|crapper [path...] | mutator [path...] [-- <test command>]" ;;
esac
exit 0
