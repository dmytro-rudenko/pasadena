#!/usr/bin/env bash
# Acceptance for the npm installer (spec docs/sdd/specs/2026-11-28-npm-installer.md §6).
# Run: bash tools/npm-installer.acceptance.sh
set -uo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT" || exit 1
CLI="$ROOT/packages/cli"
CACHE="${PASADENA_ACCEPT_CACHE:-$HOME/.cache/pasadena-accept}"
CODEX_V=0.172.0
OPENCODE_V=1.19.6
fails=0
TMPS=()
trap 'rm -rf ${TMPS[@]+"${TMPS[@]}"}' EXIT

pass() { echo "  ok  — $1"; }
fail() { echo "  FAIL — $1"; fails=$((fails + 1)); }
show() { printf '%s\n' "$1" | tail -5 | sed 's/^/        /'; }
fresh() { T="$(mktemp -d)"; TMPS+=("$T"); }
# Run a command with a clean, temporary home: no real-user agent config leaks in or out.
in_home() {
  env -u CODEX_HOME -u GEMINI_CLI_HOME -u OPENCODE_CONFIG -u OPENCODE_CONFIG_DIR -u CLAUDE_CONFIG_DIR \
    HOME="$T" XDG_DATA_HOME="$T/.local/share" XDG_CONFIG_HOME="$T/.config" XDG_STATE_HOME="$T/.local/state" \
    XDG_CACHE_HOME="$T/.cache" "$@"
}
# install_to <platform>: fresh $T, then install into it; output in $out, status returned.
install_to() {
  fresh
  # The installer sees XDG_* set but empty, as the plan prescribes; it must fall back to $HOME.
  out="$(env -u CODEX_HOME -u GEMINI_CLI_HOME -u OPENCODE_CONFIG -u OPENCODE_CONFIG_DIR -u CLAUDE_CONFIG_DIR \
    HOME="$T" XDG_DATA_HOME= XDG_CONFIG_HOME= node "$CLI/dist/cli.js" install --platform "$1" --no-skills 2>&1)"
}
pinned() { # pinned <package> <version>
  [ "$(node -p "require('$CACHE/node_modules/$1/package.json').version" 2>/dev/null)" = "$2" ]
}

cache_err=""
if ! pinned @openai/codex "$CODEX_V" || ! pinned opencode-ai "$OPENCODE_V"; then
  if ! cache_out="$(npm install --prefix "$CACHE" --no-save "@openai/codex@$CODEX_V" "opencode-ai@$OPENCODE_V" 2>&1)"; then
    cache_err="cache install failed: $(printf '%s' "$cache_out" | tail -3)"
  fi
fi

# N1 package tests
out=""
if [ ! -d "$CLI" ]; then
  fail "N1 package tests"; show "no packages/cli"
elif out="$( { npm --prefix "$CLI" ci && npm --prefix "$CLI" test; } 2>&1)"; then
  pass "N1 package tests"
else
  fail "N1 package tests"; show "$out"
fi

# N2 hook script tests
if out="$( { bash plugins/pasadena/hooks/emit.test.sh && bash plugins/pasadena/hooks/journal.test.sh && bash plugins/pasadena/hooks/nudge.test.sh && bash plugins/pasadena/hooks/reuse.test.sh && bash plugins/pasadena/hooks/sync.test.sh; } 2>&1)"; then
  pass "N2 hook script tests"
else
  fail "N2 hook script tests"; show "$out"
fi

# N3 skill tests
if out="$(bash plugins/pasadena/skills/skills.test.sh 2>&1)"; then pass "N3 skill tests"; else fail "N3 skill tests"; show "$out"; fi

build_err="no packages/cli"
if [ -d "$CLI" ]; then
  if build_out="$(npm --prefix "$CLI" run build 2>&1)" && [ -f "$CLI/dist/cli.js" ]; then
    build_err=""
  else
    build_err="build failed: $(printf '%s' "$build_out" | tail -3)"
  fi
fi
[ -n "$build_err" ] && echo "  (N4–N6 skipped: $build_err)"

# N4 codex accepts the generated config
if [ -n "$build_err" ]; then
  fail "N4 codex doctor loads the config"
elif [ -n "$cache_err" ]; then
  fail "N4 codex doctor loads the config"; show "$cache_err"
elif ! install_to codex; then
  fail "N4 codex doctor loads the config"; show "$out"
else
  doc=""
  [ -x "$CACHE/node_modules/.bin/codex" ] && doc="$(cd "$T" && in_home "$CACHE/node_modules/.bin/codex" doctor --json 2>/dev/null || true)"
  st="$(printf '%s' "$doc" | node -e 'let d="";process.stdin.on("data",c=>d+=c).on("end",()=>{try{console.log(JSON.parse(d).checks["config.load"].status)}catch{console.log("unparsable: "+d.slice(0,200))}})')"
  if [ "$st" = "ok" ]; then pass "N4 codex doctor loads the config"; else fail "N4 codex doctor loads the config"; show "config.load: $st"; fi
fi

# N5 opencode loads the plugin and the commands
if [ -n "$build_err" ]; then
  fail "N5 opencode loads plugin and commands"
elif [ -n "$cache_err" ]; then
  fail "N5 opencode loads plugin and commands"; show "$cache_err"
elif ! install_to opencode; then
  fail "N5 opencode loads plugin and commands"; show "$out"
else
  cfg="$(cd "$T" && in_home "$CACHE/node_modules/.bin/opencode" debug config 2>&1 || true)"
  if res="$(printf '%s' "$cfg" | node -e '
    let d=""; process.stdin.on("data",c=>d+=c).on("end",()=>{
      let c; try { c = JSON.parse(d.slice(d.indexOf("{"))); } catch { console.log("unparsable: " + d.slice(0, 200)); process.exit(1); }
      const plugins = JSON.stringify(c.plugin_origins ?? []);
      const cmds = Object.keys(c.command ?? {});
      const miss = [];
      if (!plugins.includes("pasadena.js")) miss.push("plugin pasadena.js");
      for (const n of ["bazinga","issue"]) if (!cmds.includes(n)) miss.push("command " + n);
      if (miss.length) { console.log("missing: " + miss.join(", ")); process.exit(1); }
    });' 2>&1)"; then
    pass "N5 opencode loads plugin and commands"
  else
    fail "N5 opencode loads plugin and commands"; show "$res"
  fi
fi

# N6 gemini settings follow the documented hook schema
if [ -n "$build_err" ]; then
  fail "N6 gemini settings schema"
elif ! install_to gemini; then
  fail "N6 gemini settings schema"; show "$out"
elif res="$(node -e '
    const fs = require("fs"), T = process.argv[1];
    const s = JSON.parse(fs.readFileSync(T + "/.gemini/settings.json", "utf8"));
    const ok = new Set(["SessionStart", "BeforeAgent", "AfterTool", "SessionEnd"]);
    const ev = Object.keys(s.hooks || {});
    if (!ev.length) throw new Error("no hooks");
    for (const e of ev) {
      if (!ok.has(e)) throw new Error("unexpected event " + e);
      for (const g of s.hooks[e]) for (const h of g.hooks) {
        if (h.type !== "command") throw new Error("type " + h.type);
        if (typeof h.command !== "string" || !h.command.startsWith("PASADENA_PLATFORM=gemini")) throw new Error("command " + h.command);
        if (!Number.isInteger(h.timeout) || h.timeout < 1000) throw new Error("timeout " + h.timeout);
        if (typeof h.name !== "string" || !h.name.startsWith("pasadena-")) throw new Error("name " + h.name);
      }
    }
    for (const c of ["bazinga", "issue"]) fs.accessSync(T + "/.gemini/commands/" + c + ".toml");
  ' "$T" 2>&1)"; then
  pass "N6 gemini settings schema"
else
  fail "N6 gemini settings schema"; show "$res"
fi

res=""
# N7 tarball contents (packed from inside packages/cli)
if [ ! -d "$CLI" ]; then
  fail "N7 tarball contents"; show "no packages/cli"
elif pk="$(cd "$CLI" && npm pack --dry-run --json 2>/dev/null)" &&
  res="$(printf '%s' "$pk" | node -e '
    let d = ""; process.stdin.on("data", c => d += c).on("end", () => {
      const f = JSON.parse(d)[0].files.map(x => x.path);
      const need = ["dist/cli.js", "assets/hooks/journal.sh", "assets/proto/start.sh", "assets/commands/bazinga.md", "assets/commands/issue.md", "README.md", "LICENSE"];
      const miss = need.filter(n => !f.includes(n));
      const bad = f.filter(p => /^(src|test)\//.test(p) || /\.test\.sh$/.test(p) || p === "assets/commands/codex-mode.md");
      if (miss.length || bad.length) { console.log("missing: " + miss.join(",") + " unwanted: " + bad.join(",")); process.exit(1); }
    });' 2>&1)"; then
  pass "N7 tarball contents"
else
  fail "N7 tarball contents"; show "${res:-npm pack failed}"
fi

# N8 (last) no build leftovers outside .gitignore
left="$(git -C "$ROOT" status --porcelain --untracked-files=all | sed 's/^...//' | grep -E '(^|/)node_modules/|^packages/cli/(dist|assets)/|\.tgz$')"
if [ -z "$left" ]; then pass "N8 no build leftovers"; else fail "N8 no build leftovers"; show "$left"; fi

echo
if [ "$fails" -gt 0 ]; then
  echo "FAILED: $fails"
  exit 1
fi
echo "All checks passed."
