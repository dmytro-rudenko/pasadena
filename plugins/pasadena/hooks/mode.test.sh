#!/usr/bin/env bash
# Self-check for the model and effort modes. Run: bash hooks/mode.test.sh
set -uo pipefail

MODE_SH="$(cd "$(dirname "$0")" && pwd)/mode.sh"
fails=0
assert_eq() {
  if [ "$1" = "$2" ]; then echo "  ok  — $3"; else
    echo "  FAIL — $3 (expected: $2, got: $1)"; fails=$((fails + 1)); fi
}
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
export XDG_STATE_HOME="$tmp/state"

for name in model effort; do
  assert_eq "$(bash "$MODE_SH" get $name)" auto "$name: auto by default"
  bash "$MODE_SH" set $name inherit
  assert_eq "$?" 0 "$name: set exits 0"
  assert_eq "$(bash "$MODE_SH" get $name)" inherit "$name: set is kept"
  assert_eq "$(cat "$tmp/state/pasadena/$name-mode")" inherit "$name: state file"
  bash "$MODE_SH" set $name auto
  assert_eq "$? $(bash "$MODE_SH" get $name)" "0 auto" "$name: back to auto"
  echo junk >"$tmp/state/pasadena/$name-mode"
  assert_eq "$(bash "$MODE_SH" get $name)" auto "$name: junk reads as auto"
done
bash "$MODE_SH" set model inherit
assert_eq "$(bash "$MODE_SH" get effort)" auto "modes are independent"
for args in "" "get" "get speed" "set model" "set model full" "set speed auto"; do
  # shellcheck disable=SC2086
  bash "$MODE_SH" $args >/dev/null 2>&1
  assert_eq "$?" 2 "usage error: '$args'"
done
unset XDG_STATE_HOME
HOME="$tmp/home" bash "$MODE_SH" set effort inherit
assert_eq "$(cat "$tmp/home/.local/state/pasadena/effort-mode")" inherit "HOME fallback"

if [ "$fails" -gt 0 ]; then echo "FAILED: $fails"; exit 1; fi
echo "All checks passed."
