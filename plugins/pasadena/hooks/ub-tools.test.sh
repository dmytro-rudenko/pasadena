#!/usr/bin/env bash
# Self-check for the ub-tools wrapper. Run: bash hooks/ub-tools.test.sh
set -uo pipefail
unset PASADENA_DRYER PASADENA_CRAPPER PASADENA_MUTATOR XDG_DATA_HOME KCOV PASADENA_KCOV

DIR="$(cd "$(dirname "$0")" && pwd)"
TOOL="$DIR/ub-tools.sh"
fails=0

assert_contains() {
  if [[ "$1" == *"$2"* ]]; then
    echo "  ok  — $3"
  else
    echo "  FAIL — $3"
    echo "        expected substring: $2"
    echo "        got: $1"
    fails=$((fails + 1))
  fi
}

assert_not_contains() {
  if [[ "$1" != *"$2"* ]]; then
    echo "  ok  — $3"
  else
    echo "  FAIL — $3"
    echo "        unexpected substring: $2"
    fails=$((fails + 1))
  fi
}

assert_exit0() {
  if [ "$1" -eq 0 ]; then
    echo "  ok  — $2"
  else
    echo "  FAIL — $2"
    echo "        expected exit 0, got: $1"
    fails=$((fails + 1))
  fi
}

work="$(cd "$(mktemp -d)" && pwd -P)"
fakebin="$work/bin"
mkdir -p "$fakebin"
for name in dryer crapper mutator; do
  cat >"$fakebin/fake-$name" <<EOF
#!/usr/bin/env bash
printf '%s\n' "\$@" >"$work/$name.args"
prev=""; for a in "\$@"; do [ "\$prev" = "--root" ] && { [ -d "\$a" ] && echo yes || echo no; } >"$work/$name.rootdir"; prev="\$a"; done
echo "FAKE $name ran"
exit \${FAKE_EXIT:-0}
EOF
  chmod +x "$fakebin/fake-$name"
done

proj="$work/proj"
mkdir -p "$proj/src" "$proj/src/node_modules/pkg" "$proj/src/dist" "$proj/src/test"
git -C "$proj" init -q
for f in a.js b.mjs c.cjs d.jsx e.ts f.d.ts g.test.js; do echo x >"$proj/src/$f"; done
echo x >"$proj/src/node_modules/pkg/i.js"
echo x >"$proj/src/dist/j.js"
echo x >"$proj/src/test/k.js"

echo "== dryer =="
out="$(cd "$proj" && PASADENA_DRYER="$fakebin/fake-dryer" bash "$TOOL" dryer src)"
assert_exit0 $? "dryer exits 0"
args="$(cat "$work/dryer.args")"$'\n'
assert_contains "$out" "FAKE dryer ran" "dryer output passes through"
assert_contains "$args" $'--threshold\n0.8\n' "dryer threshold is 0.8"
assert_contains "$args" "$proj/src" "relative path made absolute"
scratch="$(sed -n '/^--root$/{n;p;}' "$work/dryer.args")"
assert_not_contains "$scratch" "$proj" "dryer root is not the project"
[ -n "$scratch" ] && [ ! -e "$scratch" ] && echo "  ok  — dryer scratch root removed" ||
  { echo "  FAIL — dryer scratch root removed"; fails=$((fails + 1)); }
assert_contains "$(cat "$work/dryer.rootdir" 2>/dev/null)" "yes" "dryer scratch root existed during the run"
assert_contains "$out" "dryer exit: 0" "dryer exit code reported"
assert_contains "$out" "unchecked: 4 JavaScript files (dryer does not read JavaScript)" "JS counted; tests, node_modules, dist, .d.ts skipped"
[ "$(tail -n 1 <<<"$out")" = "unchecked: 4 JavaScript files (dryer does not read JavaScript)" ] &&
  echo "  ok  — unchecked is the last line" ||
  { echo "  FAIL — unchecked is the last line"; fails=$((fails + 1)); }

mkdir -p "$work/tsonly"
echo x >"$work/tsonly/a.ts"
out="$(cd "$work/tsonly" && PASADENA_DRYER="$fakebin/fake-dryer" bash "$TOOL" dryer)"
assert_not_contains "$out" "unchecked:" "TypeScript only, no unchecked line"
assert_contains "$(cat "$work/dryer.args")" "$work/tsonly" "no path defaults to the current directory"
grep -qx dryer "$work/dryer.args" && { echo "  FAIL — subcommand is not a tool argument"; fails=$((fails + 1)); } ||
  echo "  ok  — subcommand is not a tool argument"

mkdir -p "$work/out/src"
echo x >"$work/out/src/a.js"
out="$(cd "$work/out" && PASADENA_DRYER="$fakebin/fake-dryer" bash "$TOOL" dryer)"
assert_contains "$out" "unchecked: 1 JavaScript files (dryer does not read JavaScript)" "start dir named like an excluded dir is still counted"
mkdir -p "$work/build"
echo x >"$work/build/b.js"
out="$(cd "$proj" && PASADENA_DRYER="$fakebin/fake-dryer" bash "$TOOL" dryer "$work/build/b.js")"
assert_contains "$out" "unchecked: 1 JavaScript files" "explicit file under an excluded dir name is counted"

echo "== crapper =="
out="$(cd "$proj/src" && FAKE_EXIT=2 PASADENA_CRAPPER="$fakebin/fake-crapper" bash "$TOOL" crapper e.ts -- npm test)"
assert_exit0 $? "crapper exits 0 when the tool exits 2"
args="$(cat "$work/crapper.args")"$'\n'
assert_contains "$args" $'--root\n'"$proj"$'\n' "crapper root is the git toplevel"
assert_contains "$args" $'--threshold\n10\n' "crapper threshold is 10"
assert_not_contains "$args" "--coverage-command" "crapper ignores the test command and measures coverage itself"
assert_contains "$args" "$proj/src/e.ts" "crapper path made absolute"
assert_contains "$out" "crapper exit: 2" "crapper exit code reported"
assert_contains "$out" "warning: .metrics is not gitignored; do not commit it" "unignored .metrics warned"

printf '.metrics/\ntarget/\ncoverage/\n' >"$proj/.gitignore"
out="$(cd "$proj" && PASADENA_CRAPPER="$fakebin/fake-crapper" bash "$TOOL" crapper src)"
assert_not_contains "$out" "warning:" "ignored folders, no warning"
assert_not_contains "$(cat "$work/crapper.args")" "--coverage-command" "no tail, no coverage command"

out="$(cd "$proj" && PASADENA_MUTATOR="$fakebin/fake-mutator" bash "$TOOL" mutator src -- npm test)"
assert_contains "$(cat "$work/mutator.args")"$'\n' $'--test-command\nnpm test\n' "plain words join into the exact command"
out="$(cd "$proj" && PASADENA_MUTATOR="$fakebin/fake-mutator" bash "$TOOL" mutator src -- npm test -- --grep 'two words')"
assert_contains "$(cat "$work/mutator.args")" 'two\ words' "quoted test argument keeps its boundary"
out="$(cd "$proj" && PASADENA_MUTATOR="$fakebin/fake-mutator" bash "$TOOL" mutator src -- 'bash a.sh && bash b.sh')"
assert_contains "$(cat "$work/mutator.args")"$'\n' $'--test-command\nbash a.sh && bash b.sh\n' "single-argument command passes through unchanged"

echo "== mutator =="
out="$(cd "$proj/src" && FAKE_EXIT=3 PASADENA_MUTATOR="$fakebin/fake-mutator" bash "$TOOL" mutator e.ts --lines 3,4 -- npm test)"
assert_exit0 $? "mutator exits 0 when the tool exits 3"
args="$(cat "$work/mutator.args")"$'\n'
assert_contains "$args" $'--root\n'"$proj"$'\n' "mutator root is the git toplevel"
assert_contains "$args" $'--max-workers\n3\n' "mutator max workers 3"
assert_contains "$args" $'--test-command\nnpm test' "tail after -- is the test command"
assert_contains "$args" $'--lines\n3,4' "flag value passes through unchanged"
assert_contains "$out" "mutator exit: 3" "mutator exit code reported"
out="$(cd "$proj" && PASADENA_MUTATOR="$fakebin/fake-mutator" bash "$TOOL" mutator --scan src/e.ts)"
assert_contains "$(cat "$work/mutator.args")" "--scan" "flags pass through"
assert_not_contains "$(cat "$work/mutator.args")" "--max-workers" "scan runs without max workers, which mutator rejects"

echo "== unavailable =="
out="$(cd "$proj" && PATH=/usr/bin:/bin XDG_DATA_HOME="$work/empty" bash "$TOOL" dryer src)"
assert_exit0 $? "missing tool exits 0"
assert_contains "$out" "dryer: unavailable (not installed; run ub-tools.sh install)" "missing tool says unavailable"
assert_not_contains "$out" "dryer exit:" "missing tool is not run"
out="$(cd "$proj" && PASADENA_DRYER="$work/nope" bash "$TOOL" dryer src)"
assert_contains "$out" "dryer: unavailable (PASADENA_DRYER is not executable)" "bad override says unavailable"
assert_not_contains "$out" "dryer exit:" "bad override is not run"

lib="$work/data/pasadena/ub-tools/lib/dryer"
mkdir -p "$lib"
printf 'import sys\nprint("LIB dryer", *sys.argv[1:])\n' >"$lib/__main__.py"
touch "$lib/__init__.py"
out="$(cd "$proj" && PATH=/usr/bin:/bin XDG_DATA_HOME="$work/data" bash "$TOOL" dryer src)"
assert_contains "$out" "LIB dryer" "installed copy runs through python3 -m"
mkdir -p "$work/onpath"
cp "$fakebin/fake-dryer" "$work/onpath/dryer"
out="$(cd "$proj" && PATH="$work/onpath:/usr/bin:/bin" XDG_DATA_HOME="$work/empty" bash "$TOOL" dryer src)"
assert_contains "$out" "FAKE dryer ran" "a dryer on PATH is used"

mkdir -p "$work/oldpy"
printf '#!/usr/bin/env bash\nexit 1\n' >"$work/oldpy/python3"
chmod +x "$work/oldpy/python3"
out="$(cd "$proj" && PATH="$work/oldpy:/usr/bin:/bin" XDG_DATA_HOME="$work/data" bash "$TOOL" dryer src)"
assert_contains "$out" "dryer: unavailable (python3 >= 3.11 not found)" "old python says unavailable"
assert_not_contains "$out" "dryer exit:" "installed copy needing a newer python is not run"

echo "== install =="
inst="$work/instbin"
mkdir -p "$inst"
printf '#!/usr/bin/env bash\necho "$*" >>"%s/git.log"\n' "$work" >"$inst/git"
printf '#!/usr/bin/env bash\necho "$*" >>"%s/py.log"\n' "$work" >"$inst/python3"
chmod +x "$inst/git" "$inst/python3"
out="$(PATH="$inst:/usr/bin:/bin" XDG_DATA_HOME="$work/inst" bash "$TOOL" install)"
assert_exit0 $? "install exits 0"
gitlog="$(cat "$work/git.log")"
assert_contains "$gitlog" "https://github.com/dmytro-rudenko/dryer.git ad371d460854b937039410d2c3889a4da94a753a" "dryer fetched from the fork at HEAD"
assert_contains "$gitlog" "https://github.com/dmytro-rudenko/crapper.git 17287cf15a9baa399e498101509f763d6e615995" "crapper fetched from the fork at HEAD"
assert_contains "$gitlog" "https://github.com/dmytro-rudenko/mutator.git b9cca1c38d2e614224908d711839d8319a5d486d" "mutator fetched from the fork at HEAD"
assert_contains "$gitlog" "checkout -q FETCH_HEAD" "pinned commit checked out"
assert_contains "$gitlog" "fetch -q --depth 1 https://github.com/dmytro-rudenko/dryer.git" "tools fetched shallow"
assert_contains "$gitlog" "$work/inst/pasadena/ub-tools/src/dryer init -q" "each tool checkout is a fresh git repo"
[ -d "$work/inst/pasadena/ub-tools/src/dryer" ] && echo "  ok  — install creates the tool checkout" ||
  { echo "  FAIL — install creates the tool checkout"; fails=$((fails + 1)); }
assert_contains "$(cat "$work/py.log")" "-m pip install --quiet --upgrade --target $work/inst/pasadena/ub-tools/lib" "pip installs into lib without a venv"
assert_contains "$out" "installed: dryer crapper mutator" "install reports success"

badgit="$work/badgit"
mkdir -p "$badgit"
printf '#!/usr/bin/env bash\nfor a in "$@"; do [ "$a" = fetch ] && exit 1; done\necho "$*" >>"%s/badgit.log"\n' "$work" >"$badgit/git"
cp "$inst/python3" "$badgit/python3"
chmod +x "$badgit/git" "$badgit/python3"
out="$(PATH="$badgit:/usr/bin:/bin" XDG_DATA_HOME="$work/inst-fetch" bash "$TOOL" install)"
assert_exit0 $? "install exits 0 when fetch fails"
assert_contains "$out" "install: failed to fetch dryer@ad371d460854b937039410d2c3889a4da94a753a" "fetch failure reported"
assert_not_contains "$(cat "$work/badgit.log")" "src/crapper" "fetch failure stops before the next tool"
assert_not_contains "$out" "installed:" "fetch failure installs nothing"

badpip="$work/badpip"
mkdir -p "$badpip"
cp "$inst/git" "$badpip/git"
printf '#!/usr/bin/env bash\n[ "$1" = -m ] && exit 1\nexit 0\n' >"$badpip/python3"
chmod +x "$badpip/git" "$badpip/python3"
out="$(PATH="$badpip:/usr/bin:/bin" XDG_DATA_HOME="$work/inst-pip" bash "$TOOL" install)"
assert_exit0 $? "install exits 0 when pip fails"
assert_contains "$out" "install: pip failed" "pip failure reported"

echo "== usage =="
out="$(bash "$TOOL" bogus)"
assert_exit0 $? "unknown subcommand exits 0"
assert_contains "$out" "usage: ub-tools.sh" "unknown subcommand prints usage"

echo "== codemaster languages =="
langs="$work/langs"
mkdir -p "$langs/src/vendor" "$langs/sub"
git -C "$langs" init -q
for f in a.ts a.js a.py a.go a.rs A.java A.kt B.KT A.cs a.php a.rb a.c a.cpp AppTest.kt; do
  echo x >"$langs/src/$f"
done
echo x >"$langs/src/vendor/v.rb"
all7="unchecked: 1 JavaScript files (dryer does not read JavaScript)
unchecked: 2 Kotlin files (dryer does not read Kotlin)
unchecked: 1 C# files (dryer does not read C#)
unchecked: 1 PHP files (dryer does not read PHP)
unchecked: 1 Ruby files (dryer does not read Ruby)
unchecked: 1 C files (dryer does not read C)
unchecked: 1 C++ files (dryer does not read C++)"
out="$(cd "$langs" && PASADENA_DRYER="$fakebin/fake-dryer" bash "$TOOL" dryer .)"
[ "$(grep '^unchecked:' <<<"$out")" = "$all7" ] &&
  echo "  ok  — dryer reports 7 codemaster languages in order" ||
  { echo "  FAIL — dryer reports 7 codemaster languages in order"; echo "$out"; fails=$((fails + 1)); }
[ "$(tail -n 7 <<<"$out")" = "$all7" ] &&
  echo "  ok  — dryer unchecked lines come last" ||
  { echo "  FAIL — dryer unchecked lines come last"; fails=$((fails + 1)); }
for tool in crapper mutator; do
  var="PASADENA_$(tr '[:lower:]' '[:upper:]' <<<"$tool")"
  want="$(sed -n '2,7p' <<<"$all7" | sed "s/dryer does not read/$tool does not read/")"
  extra=(); [ "$tool" = mutator ] && extra=(--scan)
  out="$(cd "$langs" && env "$var=$fakebin/fake-$tool" bash "$TOOL" "$tool" ${extra[@]+"${extra[@]}"} .)"
  [ "$(grep '^unchecked:' <<<"$out")" = "$want" ] &&
    echo "  ok  — $tool reports 6 languages, not JavaScript" ||
    { echo "  FAIL — $tool reports 6 languages, not JavaScript"; echo "$out"; fails=$((fails + 1)); }
  assert_contains "$out" "$tool exit: 0" "$tool exit line still printed"
  [ "$(tail -n 6 <<<"$out")" = "$want" ] &&
    echo "  ok  — $tool unchecked lines come last" ||
    { echo "  FAIL — $tool unchecked lines come last"; fails=$((fails + 1)); }
done
out="$(cd "$langs/sub" && PASADENA_CRAPPER="$fakebin/fake-crapper" bash "$TOOL" crapper)"
assert_contains "$out" "unchecked: 2 Kotlin files (crapper does not read Kotlin)" "crapper without paths counts from the project root"
scoped="$work/scoped"
mkdir -p "$scoped/src"
git -C "$scoped" init -q
echo x >"$scoped/R.kt"
echo x >"$scoped/src/S.kt"
for tool in crapper mutator; do
  var="PASADENA_$(tr '[:lower:]' '[:upper:]' <<<"$tool")"
  out="$(cd "$scoped" && env "$var=$fakebin/fake-$tool" bash "$TOOL" "$tool" src)"
  assert_contains "$out" "unchecked: 1 Kotlin files ($tool does not read Kotlin)" "$tool with one path counts only that path"
done
out="$(cd "$langs" && PASADENA_DRYER="$fakebin/fake-dryer" bash "$TOOL" dryer src/AppTest.kt)"
assert_not_contains "$out" "unchecked:" "explicit test file is not counted"
out="$(cd "$langs" && PASADENA_DRYER="$fakebin/fake-dryer" bash "$TOOL" dryer src/A.kt)"
assert_contains "$out" "unchecked: 1 Kotlin files (dryer does not read Kotlin)" "explicit source file is counted"
out="$(cd "$langs/sub" && PASADENA_MUTATOR="$fakebin/fake-mutator" bash "$TOOL" mutator --scan)"
assert_contains "$out" "unchecked: 2 Kotlin files (mutator does not read Kotlin)" "mutator without paths counts from the project root"
exts="$work/exts"
mkdir -p "$exts/obj" "$exts/venv" "$exts/.venv" "$exts/__pycache__" "$exts/target" "$exts/coverage" \
  "$exts/spec" "$exts/specs"
for f in x.kts x.h x.hpp x.cc x.jsx x.mjs x.cjs x.cxx x.hh x.hxx \
  test_a.rb a_test.c FooIT.kt a.min.js a_tests.rb a_spec.rb FooTests.kt a.spec.js; do
  echo x >"$exts/$f"
done
echo x >"$exts/obj/o.cs"; echo x >"$exts/venv/v.php"; echo x >"$exts/.venv/w.php"
echo x >"$exts/__pycache__/p.cs"; echo x >"$exts/target/t.cs"; echo x >"$exts/coverage/c.cs"
echo x >"$exts/spec/s.php"; echo x >"$exts/specs/t.php"
want="unchecked: 3 JavaScript files (dryer does not read JavaScript)
unchecked: 1 Kotlin files (dryer does not read Kotlin)
unchecked: 1 C files (dryer does not read C)
unchecked: 5 C++ files (dryer does not read C++)"
out="$(cd "$exts" && PASADENA_DRYER="$fakebin/fake-dryer" bash "$TOOL" dryer .)"
[ "$(grep '^unchecked:' <<<"$out")" = "$want" ] &&
  echo "  ok  — every extension counted; every excluded name and pruned dir skipped" ||
  { echo "  FAIL — every extension counted; every excluded name and pruned dir skipped"; echo "$out"; fails=$((fails + 1)); }
missing="$(
  eval "$(grep -m1 '^LANGS=(' "$TOOL")"
  eval "$(sed -n '/^lang_exts() {/,/^}/p' "$TOOL")"
  [ "${LANGS[*]+set}" = set ] || echo "(no LANGS)"
  for l in ${LANGS[@]+"${LANGS[@]}"}; do [ -n "$(lang_exts "$l" 2>/dev/null)" ] || echo "$l"; done
)"
[ -z "$missing" ] &&
  echo "  ok  — every LANGS label has extensions" ||
  { echo "  FAIL — every LANGS label has extensions"; echo "        no lang_exts branch: $missing"; fails=$((fails + 1)); }
! grep -n "unclebob/" "$TOOL" >/dev/null &&
  echo "  ok  — wrapper names no unclebob/ source" ||
  { echo "  FAIL — wrapper names no unclebob/ source"; fails=$((fails + 1)); }

echo "== bash and kcov =="
minbin="$work/minbin"
mkdir -p "$minbin"
for c in bash mkdir rm cp chmod env tr cat dirname sed wc find mktemp git python3; do
  [ -e "$inst/$c" ] || ln -sf "$(PATH=/usr/bin:/bin command -v "$c")" "$minbin/$c"
done
out="$(PATH="$inst:$minbin" XDG_DATA_HOME="$work/k1" bash "$TOOL" install)"
assert_contains "$out" "install: kcov skipped (cmake not found)" "no cmake, kcov skipped"
assert_contains "$out" "installed: dryer crapper mutator" "python tools still installed without cmake"
kbin="$work/kbin"
mkdir -p "$kbin"
printf '#!/usr/bin/env bash\necho "$*" >>"%s/cmake.log"\n' "$work" >"$kbin/cmake"
printf '#!/usr/bin/env bash\nexit 0\n' >"$kbin/c++"
printf '#!/usr/bin/env bash\n[ -n "${FAKE_MAKE_FAIL:-}" ] && { echo boom-on-stderr >&2; exit 1; }\nd=""; p=""; for a in "$@"; do [ "$p" = -C ] && d="$a"; p="$a"; done\nmkdir -p "$d/src"\nprintf "#!/usr/bin/env bash\\necho kcov v43\\n" >"$d/src/kcov"\nchmod +x "$d/src/kcov"\n' >"$kbin/make"
chmod +x "$kbin/cmake" "$kbin/c++" "$kbin/make"
for missing in c++ make; do
  partial="$work/partial-$missing"
  mkdir -p "$partial"
  for t in cmake c++ make; do [ "$t" = "$missing" ] || ln -sf "$kbin/$t" "$partial/$t"; done
  out="$(PATH="$inst:$partial:$minbin" XDG_DATA_HOME="$work/kp-$missing" bash "$TOOL" install)"
  assert_contains "$out" "install: kcov skipped ($missing not found)" "no $missing, kcov skipped"
done
: >"$work/git.log"
out="$(PATH="$inst:$kbin:$minbin" XDG_DATA_HOME="$work/k2" bash "$TOOL" install)"
assert_contains "$out" "installed: kcov in $work/k2/pasadena/ub-tools/kcov/bin" "kcov built and installed"
assert_contains "$(cat "$work/git.log")" "https://github.com/SimonKagstrom/kcov.git a39874f938ce13f7a65f253120d1ec946b349ffe" "kcov fetched at its pinned SHA"
assert_contains "$(cat "$work/git.log")" "https://github.com/SimonKagstrom/kcov.git refs/tags/v43:refs/tags/v43" "kcov tag fetched so its build can name its version"
assert_contains "$(cat "$work/git.log")" "fetch -q --depth 1 https://github.com/SimonKagstrom/kcov.git refs/tags/v43:refs/tags/v43" "kcov tag fetched shallow"
assert_contains "$(cat "$work/git.log")" "checkout -q a39874f938ce13f7a65f253120d1ec946b349ffe" "kcov checked out at the pinned SHA"
assert_contains "$("$work/k2/pasadena/ub-tools/kcov/bin/kcov" --version)" "kcov v43" "installed kcov runs"
: >"$work/cmake.log"
out="$(PATH="$inst:$kbin:$minbin" XDG_DATA_HOME="$work/k2" bash "$TOOL" install)"
assert_contains "$out" "installed: kcov in" "kcov v43 already there"
[ ! -s "$work/cmake.log" ] && echo "  ok  — present kcov v43 is not rebuilt" ||
  { echo "  FAIL — present kcov v43 is not rebuilt"; fails=$((fails + 1)); }
mkdir -p "$work/k4/pasadena/ub-tools/kcov/bin"
printf '#!/usr/bin/env bash\necho kcov v42\n' >"$work/k4/pasadena/ub-tools/kcov/bin/kcov"
chmod +x "$work/k4/pasadena/ub-tools/kcov/bin/kcov"
: >"$work/cmake.log"
out="$(PATH="$inst:$kbin:$minbin" XDG_DATA_HOME="$work/k4" bash "$TOOL" install)"
[ -s "$work/cmake.log" ] && echo "  ok  — an installed kcov of another version is rebuilt" ||
  { echo "  FAIL — an installed kcov of another version is rebuilt"; fails=$((fails + 1)); }
assert_contains "$("$work/k4/pasadena/ub-tools/kcov/bin/kcov" --version)" "kcov v43" "rebuilt kcov is v43"
out="$(FAKE_MAKE_FAIL=1 PATH="$inst:$kbin:$minbin" XDG_DATA_HOME="$work/k3" bash "$TOOL" install)"
assert_contains "$out" "install: kcov build failed (see $work/k3/pasadena/ub-tools/kcov/build.log)" "failed kcov build reported"
assert_contains "$(cat "$work/k3/pasadena/ub-tools/kcov/build.log")" "boom-on-stderr" "kcov build log keeps stderr"
for fail in kcov.git refs/tags/; do
  kgit="$work/kgit-${fail%%[./]*}"
  mkdir -p "$kgit"
  printf '#!/usr/bin/env bash\nfor a in "$@"; do [[ "$a" == *%s* ]] && exit 1; done\necho "$*" >>"%s/kgit.log"\n' "$fail" "$work" >"$kgit/git"
  chmod +x "$kgit/git"
  : >"$work/cmake.log"
  : >"$work/kgit.log"
  out="$(PATH="$kgit:$inst:$kbin:$minbin" XDG_DATA_HOME="$work/kf-${fail%%[./]*}" bash "$TOOL" install)"
  assert_contains "$out" "install: kcov build failed (see $work/kf-${fail%%[./]*}/pasadena/ub-tools/kcov/build.log)" "kcov fetch failing on $fail reported as build failure"
  [ ! -s "$work/cmake.log" ] && echo "  ok  — kcov fetch failing on $fail builds nothing" ||
    { echo "  FAIL — kcov fetch failing on $fail builds nothing"; fails=$((fails + 1)); }
  assert_not_contains "$(cat "$work/kgit.log")" "checkout -q a39874f938ce13f7a65f253120d1ec946b349ffe" "kcov fetch failing on $fail checks nothing out"
done
cat >"$fakebin/fake-kenv" <<'EOF'
#!/usr/bin/env bash
echo "KCOV=${KCOV:-unset}"
EOF
chmod +x "$fakebin/fake-kenv"
printf '#!/usr/bin/env bash\necho kcov v43\n' >"$work/mykcov"
chmod +x "$work/mykcov"
out="$(cd "$proj" && PASADENA_KCOV="$work/mykcov" PASADENA_CRAPPER="$fakebin/fake-kenv" bash "$TOOL" crapper src)"
assert_contains "$out" "KCOV=$work/mykcov" "PASADENA_KCOV reaches crapper as KCOV"
out="$(cd "$proj" && PASADENA_KCOV="$work/mykcov" PASADENA_MUTATOR="$fakebin/fake-kenv" bash "$TOOL" mutator --scan src)"
assert_contains "$out" "KCOV=$work/mykcov" "PASADENA_KCOV reaches mutator as KCOV"
out="$(cd "$proj" && PASADENA_KCOV="$work/nokcov" PASADENA_CRAPPER="$fakebin/fake-kenv" bash "$TOOL" crapper src)"
assert_contains "$out" "kcov: unavailable (PASADENA_KCOV is not executable)" "bad PASADENA_KCOV says unavailable"
assert_contains "$out" "KCOV=unset" "bad PASADENA_KCOV passes no KCOV"
out="$(cd "$proj" && PATH="$minbin" XDG_DATA_HOME="$work/k2" PASADENA_CRAPPER="$fakebin/fake-kenv" bash "$TOOL" crapper src)"
assert_contains "$out" "KCOV=$work/k2/pasadena/ub-tools/kcov/bin/kcov" "installed kcov is found under UB_HOME"
for dir in target/ .metrics/ coverage/; do
  grep -qxF "$dir" "$DIR/../../../.gitignore" && echo "  ok  — .gitignore has $dir" ||
    { echo "  FAIL — .gitignore has $dir"; fails=$((fails + 1)); }
done

rm -rf "$work"

echo
if [ "$fails" -gt 0 ]; then
  echo "FAILED: $fails"
  exit 1
fi
echo "All checks passed."
