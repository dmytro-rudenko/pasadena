#!/usr/bin/env bash
# Global model and effort modes, read by route.ts and by skills before a dispatch.
set -uo pipefail

usage() {
  echo "usage: mode.sh get <model|effort> | set <model|effort> <auto|inherit>" >&2
  exit 2
}

case "${2:-}" in model | effort) ;; *) usage ;; esac
file="${XDG_STATE_HOME:-$HOME/.local/state}/pasadena/$2-mode"

case "${1:-}" in
  get)
    m=""
    [ -f "$file" ] && m="$(head -1 "$file")"
    [ "$m" = inherit ] || m=auto
    echo "$m"
    ;;
  set)
    case "${3:-}" in auto | inherit) ;; *) usage ;; esac
    mkdir -p "$(dirname "$file")" && echo "$3" >"$file"
    ;;
  *) usage ;;
esac
