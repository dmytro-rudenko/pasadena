# bash у mutator (з crapper і kcov) — implementation plan

**Goal:**
- crapper і mutator у форках `dmytro-rudenko/*` читають bash: `.sh`/`.bash`, функції та `<main>`, CRAP з покриттям kcov, мутації.
- `ub-tools.sh install` у pasadena збирає kcov, а обгортка передає його інструментам.
- Форки запушено, `master` fast-forward, pasadena пінить їхні коміти.

**Spec:** docs/sdd/specs/2026-11-28-mutator-bash.md

**Verification** (усі три зелені):
1. `cd /home/user/crapper && PYTHONPATH=src:$LIB python3 -m pytest -q -p no:cacheprovider`. Останній рядок: `2 failed, N passed`, де 2 — це ті самі `uml`-тести з базового стану.
2. `cd /home/user/mutator && PYTHONPATH=src:/home/user/crapper/src:$LIB python3 -m pytest -q -p no:cacheprovider`. Останній рядок: `N passed, 1 skipped` без failed.
3. `cd /home/user/pasadena && bash hooks/ub-tools.test.sh && bash skills/skills.test.sh`: обидва `All checks passed.`

Змінні оточення для команд:
- `LIB=/tmp/claude-0/-home-user-pasadena/5aa8d97c-1d60-5e71-857a-4f909766ceb2/scratchpad/xdg/pasadena/ub-tools/lib`. Там лежать tree-sitter і tree-sitter-language-pack.
- `KCOV=/tmp/claude-0/-home-user-pasadena/5aa8d97c-1d60-5e71-857a-4f909766ceb2/scratchpad/kcov/src/build/src/kcov`. Це kcov v43 зі spike. Без нього тести, яким потрібен справжній kcov, пропускаються.

dryer (0.8):
- Пара `crapper/src/crapper/languages/typescript.py:104-110` ↔ `mutator/src/mutator/sites.py:231-237`.
- Пара `crapper/src/crapper/runners.py:57-65` ↔ `mutator/src/mutator/runner.py:120-129`.
- Нові задачі не копіюють їх утретє. Пошук маркерів бере `crapper.runners.nearest_marker`.

## Context

pasadena написана на bash, а mutator і crapper bash не читають. Тому `ub-tools.sh mutator hooks/*.sh` друкує `No source files to mutate.`, і гейт якості `wolowitz` пропускає власні hooks pasadena. mutator бере пошук файлів, функції та покриття з crapper (`mutator/src/mutator/crapper_link.py`), тож мова спершу з'являється в crapper.

Покриття дає kcov v43. Spike показав:
- kcov збирається з джерел;
- тест треба запускати через обгортку `exec bash <test>`, тоді `chmod` не потрібен;
- звіт має формат Cobertura з `<!DOCTYPE>`;
- `kcov --merge` не годиться, тож звіти зливає crapper.

## Global constraints

- **Гілки форків.** `bash-support` у `/home/user/crapper` (від `fdd0c01`) і `/home/user/mutator` (від `264dc96`). Усі коміти задач 1–6 ідуть туди.
- **Мова.** Рядок `"bash"`. Розширення `.sh` і `.bash`.
- **Тестові файли bash.** Ім'я закінчується на `.test.sh`, `.test.bash`, `_test.sh`, `_test.bash` або `.bats`, чи починається з `test_` і закінчується на `.sh`/`.bash`.
- **Пошук тестів bash** (`bash_tests(root)`):
  - обхід кореня;
  - пропускаються каталоги з `SKIP_DIRS` і каталоги, чиє ім'я починається з `.`;
  - `TEST_DIRS` не пропускаються;
  - результат відсортовано за `as_posix()`.
- **Одиниці аналізу:**
  - кожен вузол `function_definition`;
  - `<main>` для коду поза функціями: `start_line=1`, `end_line=` останній рядок, `holes=` діапазони верхніх `function_definition`.
- **Folder namespace.** Шлях відносно кореня без розширення, `/` → `.`.
- **Складність** — 1 + кількість таких рішень:
  - вузли `if_statement`, `elif_clause`, `for_statement`, `c_style_for_statement`, `while_statement` (також `until`), `case_item`, `ternary_expression`;
  - лист `&&`/`||`, чий батько `list` або `binary_expression`;
  - `test_operator` `-a`/`-o`, чий батько `binary_expression`;
  - піддерева вкладених `function_definition` не рахуються.
- **Рядки виводу (дослівно):**
  - `bash coverage: unavailable (kcov not found)`;
  - `bash coverage: skipped <relative test> (bats not found)`;
  - `bash coverage: <relative test> failed (exit <code>); coverage was still recorded`;
  - `install: kcov skipped (cmake not found)`, `install: kcov skipped (c++ not found)`, `install: kcov skipped (make not found)`;
  - `install: kcov build failed (see <UB_HOME>/kcov/build.log)`;
  - `installed: kcov in <UB_HOME>/kcov/bin`;
  - `kcov: unavailable (PASADENA_KCOV is not executable)`.
- **kcov.** Бінарник шукається в `$KCOV`, потім `kcov` у `PATH`. Збірка:
  - `KCOV_SHA=a39874f938ce13f7a65f253120d1ec946b349ffe`;
  - `KCOV_REPO=https://github.com/SimonKagstrom/kcov.git`;
  - `--version` друкує `kcov v43`.
- **Звіти.**
  - Каталог `target/coverage/bash/`. Прогін `<index>` іде в `target/coverage/bash/<index>/`, обгортка — `target/coverage/bash/run-<index>.sh`.
  - Читаються файли `target/coverage/bash/*/*/cobertura.xml`.
- **Права файлів.** Файли проєкту не змінюють прав (жодного `chmod` тестів).
- **Версія pasadena** `0.33.0`.
- **End state:**
  - `git status --porcelain` у pasadena, crapper і mutator порожній після всіх команд;
  - `target/`, `.metrics/`, `coverage/` не закомічено.

Environment limits: nproc 4; memory 16087 MB total, cgroup limit not found; timeout not found. Збірка kcov у тестах не запускається (тільки фейковий `make`). У Finish справжня збірка йде з `make -j2`, перед нею `free -m`.

**Правила, що уточнюють spec:**
- `test …` як команда: граматика bash розбирає аргументи `test` як слова, тож мутуються лише `[ ]`, `[[ ]]` і арифметика. Якщо помилитися, лишаться немутовані `test`-рядки.
- `0`↔`1`: мутується кожен вузол `number` зі значенням `0` або `1` (наявне `_visit_constant`), а не лише аргументи `exit`/`return`. Ціна помилки — більше мутантів.
- Без kcov у `mutator --scan`: рядок `unavailable` друкує crapper, коли він готує покриття. `--scan` покриття не готує, тому мовчить. Покриття тоді «всі рядки».

Constraint check: 12 constraints, end state covered by Task 0: `test_bash_project_files_keep_their_mode` (crapper), `== bash and kcov ==` / `.gitignore` checks (pasadena); git-status перевіряє Finish.

## Review Focus

- Вкладена функція: її рішення не входять у зовнішню, а місця мутацій належать їй (`_owner` за байтами). Тест — Task 1 / Task 4.
- `<main>` у файлі з лише коментарями й функціями не створюється. Тест — Task 1.
- Тест bash, що впав, зберігає покриття й друкує рядок `failed`. Тест — Task 3.
- `kcov` в `$KCOV` має пріоритет над `PATH`. Тест — Task 3.
- Обгортка `run-<index>.sh` з пробілом у шляху тесту (`shlex.quote`). Тест — Task 3.

## Waves

| Wave | Tasks | Why together |
|---|---|---|
| 0 | 0 | alone — acceptance tests у трьох репо, червоні до останньої хвилі |
| 1 | 1, 2, 5, 6 | disjoint: crapper discover/languages/model vs crapper cobertura.py vs pasadena hooks/ub-tools.* vs pasadena docs/.gitignore/версія |
| 2 | 3, 4 | disjoint: crapper coverage/runners/cli/README vs mutator sites/functions; обидва споживають Task 1 |
| 3 | 7 | alone — mutator runner/coverage/README споживає Task 3 (`bash_tests`, `kcov_path`, `CoverageBundle.cobertura`) |
| 4 | 8 | alone — публікація форків і піни, потрібні всі коміти |

Серіалізовано:
- Task 3 після Tasks 1 і 2: він використовує `bash_tests`, `Function.holes`, `parse_cobertura`.
- Task 7 після Task 3: `kcov_path`, `CoverageBundle.cobertura`.
- Task 8 останній: SHA відомі лише після комітів.

---

### Task 0: acceptance tests

**Writes:**
- `/home/user/crapper/tests/test_bash_acceptance.py`
- `/home/user/mutator/tests/test_bash_acceptance.py`
- `/home/user/pasadena/hooks/ub-tools.test.sh`
- `/home/user/pasadena/skills/skills.test.sh`

**Executor:** claude

**Covers:**
- «crapper: `pytest -q` → 2 failed (ті самі два `uml`) … Нові тести проходять»;
- «mutator: `pytest -q` … 0 failed»;
- «`bash hooks/ub-tools.test.sh && bash skills/skills.test.sh` — обидва `All checks passed.`»;
- «install … друкує `installed: … ` і `installed: kcov in …`»;
- «crapper … `<main>` з числовим coverage»;
- «mutator --scan hooks/nudge.sh (файл без функцій) знаходить місця»;
- «mutator … принаймні один killed mutant»;
- «Без kcov … `bash coverage: unavailable (kcov not found)`, а coverage функцій — `N/A`»;
- end state: права файлів і `.gitignore`.

Перед кроком 1 контролер створює гілки: `git -C /home/user/crapper checkout -b bash-support`, `git -C /home/user/mutator checkout -b bash-support`.

- [x] **Step 1: write the acceptance tests.**

  (а) `/home/user/crapper/tests/test_bash_acceptance.py`:

  ```python
  import os
  import shutil
  from pathlib import Path

  import pytest

  from crapper.cli import run
  from crapper.coverage import load_bundle
  from crapper.discover import is_test_file, iter_source_files, language_of
  from crapper.languages import functions_in_file
  from crapper.runners import run_coverage as real_run_coverage

  SCRIPT = """#!/usr/bin/env bash
  helper() {
    if [ "$1" -gt 1 ] && [ "$2" = x ]; then
      echo big
    fi
  }
  _private() { return 0; }
  case "${1:-}" in
    a) helper 2 x ;;
    *) echo none ;;
  esac
  """

  KCOV = os.environ.get("KCOV") or shutil.which("kcov")


  def _project(root: Path, test_body: str = 'bash "$(dirname "$0")/tool.sh" a\n') -> Path:
      (root / "tool.sh").write_text(SCRIPT)
      (root / "tool.test.sh").write_text("#!/usr/bin/env bash\n" + test_body)
      return root


  def test_bash_sources_and_tests_are_discovered(tmp_path):
      _project(tmp_path)
      (tmp_path / "lib.bash").write_text("f() { :; }\n")
      assert language_of(tmp_path / "tool.sh") == "bash"
      assert language_of(tmp_path / "lib.bash") == "bash"
      for name in ["tool.test.sh", "tool_test.sh", "test_tool.sh", "tool.test.bash", "x.bats"]:
          assert is_test_file(tmp_path / name), name
      assert iter_source_files([tmp_path]) == [
          (tmp_path / "lib.bash").resolve(),
          (tmp_path / "tool.sh").resolve(),
      ]


  def test_bash_functions_and_main_unit():
      functions = functions_in_file("bash", SCRIPT, "/proj/hooks/tool.sh", "/proj")
      by_name = {fn.name: fn for fn in functions}
      assert set(by_name) == {"helper", "_private", "<main>"}
      assert {fn.namespace for fn in functions} == {"hooks.tool"}
      assert by_name["helper"].complexity == 3
      assert by_name["_private"].complexity == 1
      main = by_name["<main>"]
      assert main.complexity == 3
      assert (main.start_line, main.end_line) == (1, 11)
      assert main.holes == ((2, 6), (7, 7))
      assert all(fn.language == "bash" for fn in functions)


  def test_a_file_of_only_functions_has_no_main():
      functions = functions_in_file("bash", "# note\nf() { :; }\n", "/proj/a.sh", "/proj")
      assert [fn.name for fn in functions] == ["f"]


  def test_missing_kcov_gives_na_and_says_so(tmp_path, monkeypatch, capsys):
      monkeypatch.setattr("crapper.cli.run_coverage", real_run_coverage)
      monkeypatch.delenv("KCOV", raising=False)
      monkeypatch.setattr("crapper.runners.shutil.which", lambda name: None)
      _project(tmp_path)
      assert run(["--root", str(tmp_path), str(tmp_path / "tool.sh")]) == 0
      out = capsys.readouterr().out
      assert "bash coverage: unavailable (kcov not found)" in out
      assert "N/A" in out


  @pytest.mark.skipif(KCOV is None, reason="kcov not installed")
  def test_kcov_scores_bash_functions_and_main(tmp_path, monkeypatch):
      monkeypatch.setattr("crapper.cli.run_coverage", real_run_coverage)
      monkeypatch.setenv("KCOV", KCOV)
      _project(tmp_path)
      assert run(["--root", str(tmp_path), str(tmp_path / "tool.sh")]) == 0
      bundle = load_bundle(tmp_path)
      functions = functions_in_file("bash", SCRIPT, str((tmp_path / "tool.sh").resolve()), str(tmp_path))
      by_name = {fn.name: bundle.percent_for(fn) for fn in functions}
      assert by_name["helper"] == 100.0
      assert by_name["_private"] == 0.0
      assert 0.0 < by_name["<main>"] < 100.0


  @pytest.mark.skipif(KCOV is None, reason="kcov not installed")
  def test_a_failing_bash_test_still_records_coverage(tmp_path, monkeypatch, capsys):
      monkeypatch.setattr("crapper.cli.run_coverage", real_run_coverage)
      monkeypatch.setenv("KCOV", KCOV)
      _project(tmp_path, 'bash "$(dirname "$0")/tool.sh" a\nexit 3\n')
      run(["--root", str(tmp_path), str(tmp_path / "tool.sh")])
      assert "bash coverage: tool.test.sh failed (exit 3); coverage was still recorded" in capsys.readouterr().out
      functions = functions_in_file("bash", SCRIPT, str((tmp_path / "tool.sh").resolve()), str(tmp_path))
      helper = next(fn for fn in functions if fn.name == "helper")
      assert load_bundle(tmp_path).percent_for(helper) == 100.0


  @pytest.mark.skipif(KCOV is None, reason="kcov not installed")
  def test_bash_project_files_keep_their_mode(tmp_path, monkeypatch):
      monkeypatch.setattr("crapper.cli.run_coverage", real_run_coverage)
      monkeypatch.setenv("KCOV", KCOV)
      _project(tmp_path)
      (tmp_path / "tool.test.sh").chmod(0o644)
      run(["--root", str(tmp_path), str(tmp_path / "tool.sh")])
      assert (tmp_path / "tool.test.sh").stat().st_mode & 0o777 == 0o644
  ```

  Рядки `SCRIPT` 1–11 збігаються з `start/end/holes`: `helper` 2–6, `_private` 7, `case` 8–11.

  (б) `/home/user/mutator/tests/test_bash_acceptance.py`:

  ```python
  from pathlib import Path

  from mutator.cli import run
  from mutator.coverage import covered_lines
  from mutator.functions import sites_in_file
  from mutator.runner import test_plan as plan_command

  SRC = """f() {
    if [ "$1" -gt 1 ] && [[ $a == b || -z "$c" ]]; then return 0; fi
    ! true
    (( n * 2 >= 1 ))
    y=$(( a / 2 ))
  }
  _g() { false; }
  echo top || exit 1
  """

  COBERTURA = """<?xml version="1.0" ?>
  <!DOCTYPE coverage SYSTEM "http://cobertura.sourceforge.net/xml/coverage-04.dtd">
  <coverage line-rate="0.5" version="1.9"><sources><source>{root}/</source></sources>
  <packages><package name="p"><classes><class name="x_sh" filename="x.sh" line-rate="0.5">
  <lines><line number="1" hits="1"/><line number="2" hits="0"/></lines>
  </class></classes></package></packages></coverage>
  """


  def _sites(root: Path, relative: str, source: str):
      path = root / relative
      path.parent.mkdir(parents=True, exist_ok=True)
      path.write_text(source)
      return sites_in_file(source, path, root, relative)


  def test_bash_mutation_sites(tmp_path):
      sites = _sites(tmp_path, "hooks/x.sh", SRC)
      pairs = {(site.original, site.mutant, site.form_id) for site in sites}
      assert {
          ("-gt", "-ge", "defn/f"),
          ("&&", "||", "defn/f"),
          ("==", "!=", "defn/f"),
          ("||", "&&", "defn/f"),
          ("-z", "-n", "defn/f"),
          ("0", "1", "defn/f"),
          ("!", "", "defn/f"),
          ("true", "false", "defn/f"),
          ("*", "/", "defn/f"),
          (">=", ">", "defn/f"),
          ("false", "true", "defn-/_g"),
          ("||", "&&", "defn/<main>"),
          ("1", "0", "defn/<main>"),
      } <= pairs
      assert not any(site.original == "/" for site in sites)
      assert {site.namespace for site in sites} == {"hooks.x"}


  def test_a_script_without_functions_has_main_sites(tmp_path):
      sites = _sites(tmp_path, "nudge.sh", 'if [ -n "$X" ]; then exit 0; fi\n')
      assert {site.form_id for site in sites} == {"defn/<main>"}
      assert ("-n", "-z") in {(site.original, site.mutant) for site in sites}


  def test_bash_test_plan_prefers_tests_named_after_the_source(tmp_path):
      (tmp_path / "hooks").mkdir()
      for name in ["x.sh", "x.test.sh", "y.test.sh"]:
          (tmp_path / "hooks" / name).write_text("")
      command, cwd = plan_command(tmp_path, tmp_path / "hooks" / "x.sh", "bash", None)
      assert (command, cwd) == ("bash hooks/x.test.sh", tmp_path.resolve())
      command, _ = plan_command(tmp_path, tmp_path / "hooks" / "z.sh", "bash", None)
      assert command == "bash hooks/x.test.sh && bash hooks/y.test.sh"


  def test_bash_coverage_reads_kcov_cobertura(tmp_path, monkeypatch):
      monkeypatch.setenv("KCOV", "/bin/true")
      source = tmp_path / "x.sh"
      source.write_text("a\nb\n")
      report = tmp_path / "target" / "coverage" / "bash" / "0" / "x.sh"
      report.mkdir(parents=True)
      (report / "cobertura.xml").write_text(COBERTURA.format(root=tmp_path.resolve().as_posix()))
      assert covered_lines(tmp_path, source, "bash") == {1}


  def test_bash_without_kcov_covers_every_line(tmp_path, monkeypatch):
      monkeypatch.delenv("KCOV", raising=False)
      monkeypatch.setattr("shutil.which", lambda name: None)
      source = tmp_path / "x.sh"
      source.write_text("a\nb\nc\n")
      assert covered_lines(tmp_path, source, "bash") == {1, 2, 3}


  def test_bash_mutants_run_against_bash_tests(tmp_path):
      (tmp_path / "x.sh").write_text('big() { if [ "$1" -gt 1 ]; then echo yes; else echo no; fi; }\n')
      (tmp_path / "x.test.sh").write_text(
          '. "$(dirname "$0")/x.sh"\n[ "$(big 2)" = yes ] || exit 1\n[ "$(big 1)" = no ] || exit 1\n'
      )
      code = run(["--root", str(tmp_path), "--no-coverage", str(tmp_path / "x.sh")])
      assert code in (0, 3)
      assert ":killed" in (tmp_path / ".metrics" / "mutate" / "x.edn").read_text()
  ```

  (в) `/home/user/pasadena/hooks/ub-tools.test.sh`: перед `rm -rf "$work"` додай блок `== bash and kcov ==`.

  ```bash
  echo "== bash and kcov =="
  minbin="$work/minbin"
  mkdir -p "$minbin"
  for c in bash mkdir rm cp chmod env tr cat dirname sed git python3; do
    [ -e "$inst/$c" ] || ln -sf "$(command -v "$c")" "$minbin/$c"
  done
  out="$(PATH="$inst:$minbin" XDG_DATA_HOME="$work/k1" bash "$TOOL" install)"
  assert_contains "$out" "install: kcov skipped (cmake not found)" "no cmake, kcov skipped"
  assert_contains "$out" "installed: dryer crapper mutator" "python tools still installed without cmake"
  kbin="$work/kbin"
  mkdir -p "$kbin"
  printf '#!/usr/bin/env bash\necho "$*" >>"%s/cmake.log"\n' "$work" >"$kbin/cmake"
  printf '#!/usr/bin/env bash\nexit 0\n' >"$kbin/c++"
  printf '#!/usr/bin/env bash\n[ -n "${FAKE_MAKE_FAIL:-}" ] && exit 1\nd=""; p=""; for a in "$@"; do [ "$p" = -C ] && d="$a"; p="$a"; done\nmkdir -p "$d/src"\nprintf "#!/usr/bin/env bash\\necho kcov v43\\n" >"$d/src/kcov"\nchmod +x "$d/src/kcov"\n' >"$kbin/make"
  chmod +x "$kbin/cmake" "$kbin/c++" "$kbin/make"
  : >"$work/git.log"
  out="$(PATH="$inst:$kbin:$minbin" XDG_DATA_HOME="$work/k2" bash "$TOOL" install)"
  assert_contains "$out" "installed: kcov in $work/k2/pasadena/ub-tools/kcov/bin" "kcov built and installed"
  assert_contains "$(cat "$work/git.log")" "https://github.com/SimonKagstrom/kcov.git a39874f938ce13f7a65f253120d1ec946b349ffe" "kcov fetched at its pinned SHA"
  assert_contains "$("$work/k2/pasadena/ub-tools/kcov/bin/kcov" --version)" "kcov v43" "installed kcov runs"
  : >"$work/cmake.log"
  out="$(PATH="$inst:$kbin:$minbin" XDG_DATA_HOME="$work/k2" bash "$TOOL" install)"
  assert_contains "$out" "installed: kcov in" "kcov v43 already there"
  [ ! -s "$work/cmake.log" ] && echo "  ok  — present kcov v43 is not rebuilt" ||
    { echo "  FAIL — present kcov v43 is not rebuilt"; fails=$((fails + 1)); }
  out="$(FAKE_MAKE_FAIL=1 PATH="$inst:$kbin:$minbin" XDG_DATA_HOME="$work/k3" bash "$TOOL" install)"
  assert_contains "$out" "install: kcov build failed (see $work/k3/pasadena/ub-tools/kcov/build.log)" "failed kcov build reported"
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
    grep -qxF "$dir" "$DIR/../.gitignore" && echo "  ok  — .gitignore has $dir" ||
      { echo "  FAIL — .gitignore has $dir"; fails=$((fails + 1)); }
  done
  ```

  `$inst` — це наявний каталог фейкових `git`/`python3` з блоку `== install ==`. Цей блок іде після нього.

  (г) `/home/user/pasadena/skills/skills.test.sh`: одразу після рядка `[ "$fails" -eq "$before" ] && ok "ub-tools codemaster languages checked"` додай:

  ```bash
  echo "bash and kcov"
  before=$fails
  grep -qF 'SimonKagstrom/kcov' "$ROOT/THIRD_PARTY_NOTICES.md" || fail "THIRD_PARTY_NOTICES.md: no kcov"
  for readme in README.md README.uk.md; do
    grep -qF 'kcov' "$ROOT/$readme" || fail "$readme: no kcov"
    grep -qF 'PASADENA_KCOV' "$ROOT/$readme" || fail "$readme: no PASADENA_KCOV"
  done
  for manifest in .claude-plugin/plugin.json .claude-plugin/marketplace.json; do
    grep -qF '"version": "0.33.0"' "$ROOT/$manifest" || fail "$manifest: not on 0.33.0"
  done
  [ "$fails" -eq "$before" ] && ok "bash and kcov checked"
  ```

- [x] **Step 2: run them, watch them fail.**
  - crapper (`KCOV` exported): тести падають на `language_of(...) == "bash"` (`None`) і на `functions_in_file` (`[]`).
  - mutator: падають на відсутніх місцях і плані (`["false"]`).
  - `bash hooks/ub-tools.test.sh`: `FAILED: <n>` з «no cmake, kcov skipped» серед падінь.
  - `bash skills/skills.test.sh`: падає на «no kcov» і «not on 0.33.0».

---

### Task 1: crapper — discovery, bash reader, `Function.holes`

**Writes:**
- `src/crapper/discover.py`
- `src/crapper/languages/bash.py` (новий)
- `src/crapper/languages/__init__.py`
- `src/crapper/model.py`
- `tests/test_bash.py` (новий)

Усі шляхи в `/home/user/crapper`.

**Reads:** `src/crapper/languages/python.py`, `src/crapper/languages/treesitter.py`, `tests/test_python.py`, `tests/test_languages.py`.

**Depends on:** Task 0

**Executor:** claude

**Complexity:** routine

**Satisfies:** `test_bash_sources_and_tests_are_discovered`, `test_bash_functions_and_main_unit`, `test_a_file_of_only_functions_has_no_main`.

**Interfaces — Produces:**
- `Function.holes: tuple[tuple[int, int], ...] = ()`. Поле додається останнім у `model.py`, frozen dataclass.
- `discover.is_bash_test(name: str) -> bool` — правило імен з Global constraints.
- `discover.bash_tests(root: Path) -> list[Path]` — шляхи `resolve()`, відсортовані.
- `languages.bash.functions_in_source(source, path, source_root=None) -> list[Function]`. Кожен `Function` має `language="bash"` і `start_byte`/`end_byte` вузла. `<main>` має `start_byte=0` і `end_byte=len(data)`.

- [x] **Step 1: failing unit tests** у `tests/test_bash.py`.
  - Вкладена функція `outer() { inner() { if :; then :; fi; }; }`: `outer` має складність 1, `inner` — 2.
  - `function g { :; }` дає ім'я `g`.
  - `while`, `until`, `for`, `for ((…))`, `?:` і `[ a -o b ]` кожен додає 1.
  - `bash_tests` знаходить `tests/a.test.sh`, але не `.git/x.test.sh` і не `node_modules/y.test.sh`.
  - До `_SOURCES` у `tests/test_languages.py` тест не додається, бо цей файл не в `**Writes:**`. Подібний рядок перевіряється в `tests/test_bash.py`.
- [x] **Step 2: run, watch fail.** `PYTHONPATH=src:$LIB python3 -m pytest -q -p no:cacheprovider tests/test_bash.py tests/test_bash_acceptance.py`. Падіння `ImportError`/`None`.
- [x] **Step 3: implement.**
  - `discover.py`:
    - `EXTENSIONS` отримує `".sh": "bash"` і `".bash": "bash"`.
    - Додати функцію:

      ```python
      _BASH_SUFFIXES = (".sh", ".bash")

      def is_bash_test(name: str) -> bool:
          if name.endswith(".bats"):
              return True
          for suffix in _BASH_SUFFIXES:
              if name.endswith(suffix):
                  stem = name[: -len(suffix)]
                  return stem.endswith(".test") or stem.endswith("_test") or name.startswith("test_")
          return False
      ```

    - У `is_test_file` перед фінальним рядком: `if is_bash_test(file_path.name): return True`.
    - Додати `bash_tests(root: Path) -> list[Path]`: `os.walk(root)`, `dirnames[:] = [d for d in dirnames if d not in SKIP_DIRS and not d.startswith(".")]`, файли з `is_bash_test(name)`, `sorted({p.resolve() for p in found}, key=lambda p: p.as_posix())`.
  - `model.py`: `holes: tuple[tuple[int, int], ...] = ()` у `Function`.
  - `languages/bash.py`:
    - Беремо `parse`, `node_text`, `start_line`, `end_line`, `descendants`, `complexity`, `strip_root` з `crapper.languages.treesitter`.
    - `_DECISION_NODES = {"if_statement","elif_clause","for_statement","c_style_for_statement","while_statement","case_item","ternary_expression"}`.
    - `_is_decision(node)`:
      - True для типу з `_DECISION_NODES`;
      - True для листа `&&`/`||`, чий `parent.type in {"list","binary_expression"}`;
      - True для `test_operator` з текстом `-a`/`-o`, чий батько `binary_expression`.
    - `_skip = lambda node: node.type == "function_definition"`. Для функцій складність рахується `1 + сума _is_decision` по тілу (`compound_statement`/body), з пропуском вкладених `function_definition`.
    - `_namespace(path, source_root)`: `rel = strip_root(path.replace("\\", "/"), source_root)`, потім відкидаємо суфікс `.sh`/`.bash` і `.replace("/", ".")`.
    - Функції: кожен `function_definition` у `descendants(root)`. Ім'я — `node_text(data, node.child_by_field_name("name"))`.
    - `<main>`:
      - створюється, якщо серед `root.named_children` є вузол, тип якого не `function_definition` і не `comment`;
      - `complexity = complexity(root, _is_decision, _skip)`;
      - `start_line=1`, `end_line=max(1, data.count(b"\n") if data.endswith(b"\n") else data.count(b"\n") + 1)`;
      - `holes=tuple((start_line(n), end_line(n)) for n in root.named_children if n.type == "function_definition")`.
  - `languages/__init__.py`: `from crapper.languages.bash import functions_in_source as bash_functions` і `"bash": bash_functions` у `_READERS`.
- [x] **Step 4: run, watch pass.** Та сама команда: нові тести passed. Повний `pytest -q` — `2 failed` (uml), решта passed.

---

### Task 2: crapper — Cobertura parser

**Writes:** `/home/user/crapper/src/crapper/cobertura.py` (новий), `/home/user/crapper/tests/test_cobertura.py` (новий).

**Reads:** `git -C /home/user/crapper show pr6:src/crapper/cobertura.py`, `git -C /home/user/crapper show pr6:tests/test_csharp_coverage.py`, `src/crapper/coverage.py` (`FileCoverage`, `normalize_path`, `_DOCTYPE`).

**Depends on:** Task 0

**Executor:** claude

**Complexity:** routine

**Satisfies:** —. Парсер використовують Tasks 3 і 7, а `test_bash_coverage_reads_kcov_cobertura` закривається в Task 7.

**Interfaces — Produces:** `parse_cobertura(text: str) -> dict[str, FileCoverage]` і `merge_record(target: FileCoverage, incoming: FileCoverage) -> None`.

- [x] **Step 1: failing tests** у `tests/test_cobertura.py`:
  - перенести тести з pr6 `test_csharp_coverage.py`, що стосуються самого парсера (`parse_cobertura`/`merge_record`), без C#-специфічних (`load_bundle`, dotnet);
  - kcov-файл з `<!DOCTYPE coverage SYSTEM "…">` парситься;
  - `<!ENTITY` відкидається з `ValueError`;
  - `<source>/abs/dir/</source>` + `filename="a.sh"` дає ключ `/abs/dir/a.sh`.
- [x] **Step 2: run, watch fail.** `PYTHONPATH=src:$LIB python3 -m pytest -q -p no:cacheprovider tests/test_cobertura.py`: `ModuleNotFoundError: crapper.cobertura`.
- [x] **Step 3: implement.**
  - Скопіювати `pr6:src/crapper/cobertura.py` у `src/crapper/cobertura.py`.
  - Заміна перевірки декларацій:
    - `<!DOCTYPE` прибирається через `from crapper.coverage import _DOCTYPE`, `text = _DOCTYPE.sub("", text)`;
    - далі `if re.search(r"<!\s*ENTITY\b", text, re.IGNORECASE): raise ValueError("Cobertura XML entities are not supported")`.
  - Решта коду як у pr6.
- [x] **Step 4: run, watch pass.** `tests/test_cobertura.py` passed.

---

### Task 3: crapper — bash coverage via kcov, CLI and docs

**Writes:**
- `src/crapper/coverage.py`
- `src/crapper/runners.py`
- `src/crapper/analyze.py`
- `src/crapper/cli.py`
- `README.md`
- `pyproject.toml`
- `tests/test_bash_coverage.py` (новий)

Усі шляхи в `/home/user/crapper`.

**Reads:** `tests/test_runners.py` (`test_python_lcov_warnings`), `tests/conftest.py`.

**Depends on:** Tasks 1, 2

**Executor:** claude

**Complexity:** complex

**Satisfies:** `test_missing_kcov_gives_na_and_says_so`, `test_kcov_scores_bash_functions_and_main`, `test_a_failing_bash_test_still_records_coverage`, `test_bash_project_files_keep_their_mode`.

**Interfaces:**
- Consumes: `bash_tests`, `is_bash_test`, `Function.holes` (Task 1); `parse_cobertura`, `merge_record` (Task 2).
- Produces:
  - `runners.kcov_path() -> str | None` — `os.environ.get("KCOV") or shutil.which("kcov")`;
  - `CoverageBundle.cobertura: dict[str, FileCoverage]` (поле з `default_factory=dict`);
  - `CoverageBundle.bash_unavailable: bool = False`;
  - `percent_for_range(lines, start, end, holes=())`.

- [x] **Step 1: failing unit tests** у `tests/test_bash_coverage.py`:
  - фейковий kcov як скрипт, що пише `cobertura.xml` у свій 1-й позиційний аргумент-каталог;
  - `$KCOV` має пріоритет над `which`;
  - шлях тесту з пробілом працює через `run-<i>.sh`;
  - `.bats` без `bats` дає рядок `skipped`;
  - `percent_for_range` з `holes` пропускає рядки з цих діапазонів;
  - `--coverage-command` і `--use-existing-coverage` не друкують рядок `unavailable`.
- [x] **Step 2: run, watch fail.** `PYTHONPATH=src:$LIB KCOV=$KCOV python3 -m pytest -q -p no:cacheprovider tests/test_bash_coverage.py tests/test_bash_acceptance.py`.
- [x] **Step 3: implement.**
  - `runners.py`:
    - `_COVERAGE_DIRS` отримує `"bash"`.
    - `kcov_path()` як вище.
    - `_cover_bash(root, files)`:

      ```python
      def _cover_bash(root: Path, files: list[Path]) -> None:
          out = root / "target" / "coverage" / "bash"
          shutil.rmtree(out, ignore_errors=True)
          out.mkdir(parents=True, exist_ok=True)
          kcov = kcov_path()
          if kcov is None:
              (out / "unavailable").write_text("kcov not found\n")
              print("bash coverage: unavailable (kcov not found)")
              return
          for index, test in enumerate(bash_tests(root)):
              relative = test.relative_to(root.resolve()).as_posix()
              runner = "bash"
              if test.suffix == ".bats":
                  if shutil.which("bats") is None:
                      print(f"bash coverage: skipped {relative} (bats not found)")
                      continue
                  runner = "bats"
              wrapper = out / f"run-{index}.sh"
              wrapper.write_text(f"#!/usr/bin/env bash\nexec {runner} {shlex.quote(str(test))}\n")
              wrapper.chmod(0o755)
              command = [kcov, f"--include-path={root.resolve()}",
                         f"--exclude-path={(root / 'target').resolve()}",
                         str(out / str(index)), str(wrapper)]
              code = subprocess.run(command, cwd=root, check=False).returncode
              if code != 0:
                  print(f"bash coverage: {relative} failed (exit {code}); coverage was still recorded")
      ```

    - `_COVERERS["bash"] = _cover_bash`.
    - `"bash"` додається в кортеж мов `_cover_present` останнім.
  - `coverage.py`:
    - `CoverageBundle` отримує `cobertura` і `bash_unavailable`.
    - Додати `_merge_cobertura(root)`:
      - читає `root.glob("target/coverage/bash/*/*/cobertura.xml")` через `_merge_texts` і `parse_cobertura`;
      - зливає `merge_record`;
      - лишає ключі, де `language_of(key) == "bash" and not is_test_file(key)` і ключ не всередині `root/target`.
    - `load_bundle` отримує `cobertura=_merge_cobertura(root)` і `bash_unavailable=(root/"target/coverage/bash/unavailable").exists()`.
    - У `_file_percent`, для `function.language == "bash"`: `record = _lookup(bundle.cobertura, function.path, bundle.source_parts)`, далі `percent_for_range(record, start, end, function.holes)` (без `branch_percent`).
    - `percent_for_range(lines, start, end, holes=())` пропускає `line`, для якого `any(a <= line <= b for a, b in holes)`.
  - `analyze.py`: для `fn.language == "bash" and bundle is not None and bundle.bash_unavailable` coverage дорівнює `None` (CRAP `None` → `N/A`).
  - `cli.py`:
    - help `Languages:` отримує `Bash (.sh, .bash)`;
    - рядок у блоці `Coverage, when it is produced:` — `Bash         kcov (KCOV or PATH), each *.test.sh/_test.sh/test_*.sh/.bats run under it`;
    - рядок namespace — `Bash         path without extension, dots for slashes; <main> for code outside functions`;
    - `_TEST_PATTERNS` отримує `"*.test.sh"`, `"*_test.sh"`, `"test_*.sh"`, `"*.bats"`.
  - `README.md`:
    - `:3` — `…, Python, Swift, and Bash.`;
    - рядок у таблиці Snapshot;
    - абзац у «What each language counts» з правилом складності та `<main>`;
    - рядок у «Coverage commands» (`kcov --include-path=<root> --exclude-path=<root>/target target/coverage/bash/<n> target/coverage/bash/run-<n>.sh` → `target/coverage/bash/*/*/cobertura.xml`);
    - речення: «Without kcov, Bash coverage and CRAP are N/A and the run prints `bash coverage: unavailable (kcov not found)`».
  - `pyproject.toml:4`: `…, Python, Swift, and Bash, …`.
- [x] **Step 4: run, watch pass.** Повний `PYTHONPATH=src:$LIB KCOV=$KCOV python3 -m pytest -q -p no:cacheprovider`: `2 failed` (uml), решта passed, включно з усіма `test_bash_acceptance.py`.

---

### Task 4: mutator — bash sites and privacy

**Writes:** `/home/user/mutator/src/mutator/sites.py`, `/home/user/mutator/src/mutator/functions.py`, `/home/user/mutator/tests/test_bash.py` (новий).

**Reads:** `tests/test_sites.py`, `tests/test_swift.py:64-72`.

**Depends on:** Task 1

**Executor:** claude

**Complexity:** routine

**Satisfies:** `test_bash_mutation_sites`, `test_a_script_without_functions_has_main_sites`.

**Interfaces — Consumes:** `crapper.languages.functions_in_file("bash", …)` з байтовими span'ами та `<main>` (Task 1).

- [x] **Step 1: failing tests** у `tests/test_bash.py`:
  - рядки й коментарі bash не мутуються (`echo "-gt && 1"`, `# -eq`);
  - вкладена функція володіє своїми місцями;
  - `-a`/`-o` не мутуються.
- [x] **Step 2: run, watch fail.** `PYTHONPATH=src:/home/user/crapper/src:$LIB python3 -m pytest -q -p no:cacheprovider tests/test_bash.py tests/test_bash_acceptance.py -k "sites"`.
- [x] **Step 3: implement.**
  - `sites.py`:
    - `_BASH_TEST_OPERATORS = {"-eq": "-ne", "-ne": "-eq", "-lt": "-le", "-le": "-lt", "-gt": "-ge", "-ge": "-gt", "-z": "-n", "-n": "-z"}`.
    - `_visit_bash(node, data, found)` у `_visit_leaf`, коли `language == "bash"`:
      - лист `test_operator` з текстом у таблиці → `_add(found, node, token, mutant, "comparison")`;
      - лист `&&`/`||` з батьком `list` → swap, категорія `"logical"`;
      - лист `!` з батьком `negated_command` → `_add(..., "!", "", "unary")`;
      - `word` з текстом `true`/`false`, чий батько `command_name` → swap, категорія `"boolean"`.
    - Узагальнене `_visit_binary` вже обробляє `binary_expression`: `==`/`!=`, `&&`/`||`, `+ - * /`, `< <= > >=`. Для bash у `_binary_mutant` додати `if language == "bash" and token == "/": return None`, як для Go (`sites.py:167-172`). Також там додати `if language == "bash" and token == "=": return "!="`, бо `=` у `[ ]` не входить у `_BINARY`.
    - Числа `0`/`1` — наявне `_visit_constant` (вузол `number` є в `_NUMBERS`).
  - `functions.py`: `if language == "bash": return name != "<main>" and name.startswith("_")` у `is_private`.
- [x] **Step 4: run, watch pass.** Нові тести passed. Повний mutator `pytest -q`: 0 failed.

---

### Task 5: pasadena — install kcov, pass KCOV

**Writes:** `/home/user/pasadena/hooks/ub-tools.sh`

**Depends on:** Task 0

**Executor:** claude

**Complexity:** routine

**Satisfies:** усі перевірки блоку `== bash and kcov ==` у `hooks/ub-tools.test.sh`, крім `.gitignore` (Task 6).

**Interfaces — Produces:** змінна оточення `KCOV` для crapper і mutator.

Тест-файл уже написав Task 0, тому це implementer alone.

- [x] **Step 1: run, watch fail.** `bash hooks/ub-tools.test.sh`: «no cmake, kcov skipped» та інші з блоку `== bash and kcov ==` падають.
- [x] **Step 2: implement** у `hooks/ub-tools.sh`.
  - Після `MUTATOR_READS=…` додати:

    ```bash
    KCOV_SHA=a39874f938ce13f7a65f253120d1ec946b349ffe
    KCOV_REPO=https://github.com/SimonKagstrom/kcov.git
    KCOV_ENV=()
    ```

  - Нові функції:

    ```bash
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

    install_kcov() {
      local dir="$UB_HOME/kcov" src="$UB_HOME/src/kcov" tool
      if [ -x "$dir/bin/kcov" ] && [ "$("$dir/bin/kcov" --version 2>/dev/null)" = "kcov v43" ]; then
        echo "installed: kcov in $dir/bin"; return 0
      fi
      for tool in cmake c++ make; do
        command -v "$tool" >/dev/null 2>&1 || { echo "install: kcov skipped ($tool not found)"; return 0; }
      done
      mkdir -p "$dir/bin"
      { rm -rf "$src" && mkdir -p "$src" &&
        git -C "$src" init -q &&
        git -C "$src" fetch -q --depth 1 "$KCOV_REPO" "$KCOV_SHA" &&
        git -C "$src" checkout -q FETCH_HEAD &&
        cmake -S "$src" -B "$src/build" -DCMAKE_BUILD_TYPE=Release &&
        make -C "$src/build" -j2 &&
        cp "$src/build/src/kcov" "$dir/bin/kcov" &&
        chmod +x "$dir/bin/kcov"; } >"$dir/build.log" 2>&1 ||
        { echo "install: kcov build failed (see $dir/build.log)"; return 0; }
      echo "installed: kcov in $dir/bin"
    }
    ```

  - `cmd_install`: остання дія після `echo "installed: dryer crapper mutator in $UB_HOME"` — `install_kcov`.
  - `cmd_crapper` і `cmd_mutator`:
    - перед запуском `resolve_kcov`;
    - виклик інструмента як `env ${KCOV_ENV[@]+"${KCOV_ENV[@]}"} "${RUN[@]}" …`, решта аргументів без змін.
- [x] **Step 3: run, watch pass.** `bash hooks/ub-tools.test.sh`: падіння лишається тільки в `.gitignore`-перевірках, поки не завершено Task 6. Після хвилі — `All checks passed.`

---

### Task 6: pasadena — docs, notices, .gitignore, version

**Writes:**
- `/home/user/pasadena/README.md`
- `/home/user/pasadena/README.uk.md`
- `/home/user/pasadena/THIRD_PARTY_NOTICES.md`
- `/home/user/pasadena/.gitignore`
- `/home/user/pasadena/.claude-plugin/plugin.json`
- `/home/user/pasadena/.claude-plugin/marketplace.json`
- `/home/user/pasadena/skills/skills.test.sh` — лише три наявні перевірки версії `0.32.0`: `:299`, `:421` і цикл маніфестів біля `:442` (Ruling хвилі 0)

**Depends on:** Task 0

**Executor:** claude

**Complexity:** routine

**Satisfies:** `bash and kcov` у `skills/skills.test.sh`; `.gitignore has …` у `hooks/ub-tools.test.sh`.

Тести вже написав Task 0, тому це implementer alone. Три перевірки версії `0.32.0` у `skills/skills.test.sh` (`:299`, `:421` і цикл маніфестів біля `:442`) — це наявні тести, які мусять перейти на `0.33.0` разом із маніфестами.

- [x] **Step 1: run, watch fail.** `bash skills/skills.test.sh`: «no kcov», «not on 0.33.0».
- [x] **Step 2: implement.**
  - `.gitignore`: рядки `target/`, `.metrics/`, `coverage/`, кожен окремо (`grep -qxF`).
  - `README.md` (абзац `:140`): речення
    `crapper and mutator also read Bash (.sh, .bash), including code outside functions as <main>; Bash coverage comes from kcov, which ub-tools.sh install builds from source when cmake, c++ and make are present (on macOS, brew install kcov also works). PASADENA_KCOV points at your own kcov.`
  - `README.uk.md`: те саме українською, з `PASADENA_KCOV` і `kcov`.
  - `THIRD_PARTY_NOTICES.md`: новий розділ у кінці.

    ```
    ## SimonKagstrom/kcov

    `hooks/ub-tools.sh install` downloads kcov at a pinned commit and builds it
    on the user's machine; pasadena does not redistribute it.

    Source: <https://github.com/SimonKagstrom/kcov>

    License: GNU General Public License, version 2.
    ```

  - Версія `0.32.0` → `0.33.0` у двох маніфестах і в трьох наявних перевірках `skills/skills.test.sh` — `:299`, `:421` і цикл маніфестів біля `:442` (`"version": "0.32.0"` + текст fail-повідомлення).
- [x] **Step 3: run, watch pass.** `bash skills/skills.test.sh` → `All checks passed.`

---

### Task 7: mutator — bash test plan, coverage, docs

**Writes:**
- `src/mutator/runner.py`
- `src/mutator/coverage.py`
- `src/mutator/cli.py`
- `README.md`
- `pyproject.toml`
- `tests/test_bash_runner.py` (новий)

Усі шляхи в `/home/user/mutator`.

**Depends on:** Tasks 3, 4

**Executor:** claude

**Complexity:** complex

**Satisfies:** `test_bash_test_plan_prefers_tests_named_after_the_source`, `test_bash_coverage_reads_kcov_cobertura`, `test_bash_without_kcov_covers_every_line`, `test_bash_mutants_run_against_bash_tests`.

**Interfaces — Consumes:**
- `crapper.discover.bash_tests`, `is_bash_test`;
- `crapper.runners.kcov_path`;
- `crapper.coverage.load_bundle(...).cobertura`, `crapper.coverage.normalize_path`.

- [x] **Step 1: failing tests** у `tests/test_bash_runner.py`:
  - `.bats` іде через `bats <file>`;
  - `--test-command` перекриває план;
  - пробіл у шляху лапкується (`shlex.quote`);
  - тестів немає → `["false"]`.
- [x] **Step 2: run, watch fail.** `PYTHONPATH=src:/home/user/crapper/src:$LIB python3 -m pytest -q -p no:cacheprovider tests/test_bash_runner.py tests/test_bash_acceptance.py`.
- [x] **Step 3: implement.**
  - `runner.py`:

    ```python
    def _bash_stem(name: str) -> str:
        for suffix in (".test.sh", ".test.bash", "_test.sh", "_test.bash", ".bats"):
            if name.endswith(suffix):
                return name[: -len(suffix)]
        if name.startswith("test_"):
            return name[len("test_"):].rsplit(".", 1)[0]
        return name

    def _bash_plan(root: Path, source: Path) -> tuple[Command, Path]:
        crapper = ensure_crapper()
        tests = crapper.discover.bash_tests(root)
        stem = source.name.rsplit(".", 1)[0]
        chosen = [t for t in tests if _bash_stem(t.name) == stem] or tests
        if not chosen:
            return ["false"], root
        parts = []
        for test in chosen:
            tool = "bats" if test.suffix == ".bats" else "bash"
            parts.append(f"{tool} {shlex.quote(test.relative_to(root).as_posix())}")
        return " && ".join(parts), root
    ```

    Додати `"bash": _bash_plan` у `_PLANS`. `root` у `test_plan` уже `resolve()`.
  - `coverage.py`, у `covered_lines` перед фінальним LCOV-fallthrough:

    ```python
    if language == "bash":
        if crapper.runners.kcov_path() is None:
            return set(range(1, len(source_path.read_text().splitlines()) + 1))
        return _covered_from_pairs(_lookup(bundle.cobertura, path))
    ```

    Перевірку `kcov_path` поставити до `load_bundle` (dispatch на `:249-265`).
  - `cli.py`:
    - `:71` — `…, Python, Swift, and Bash,`;
    - рядок у таблиці покриття (`:149-157`) — `Bash         kcov, via crapper; without kcov every line counts as covered`.
  - `README.md`:
    - `:3` — `…, Python, Swift, and Bash.`;
    - рядок `:namespace` у таблиці;
    - речення про `defn-/` (`_name` у Bash);
    - рядок у «What each language mutates» (`-eq/-ne, -lt/-le, -gt/-ge, =/== to !=, -z/-n, &&/||, delete !, true/false, 0/1, arithmetic as Go`);
    - рядок у «Command / Where» (`bash <x>.test.sh` за іменем, інакше всі тести bash | project root).
  - `pyproject.toml:4`: додати Bash.
- [x] **Step 4: run, watch pass.** Повний mutator `pytest -q`: 0 failed, усі `test_bash_acceptance.py` passed.

---

### Task 8: publish forks and pin

**Writes:** `/home/user/pasadena/hooks/ub-tools.sh`, `/home/user/pasadena/hooks/ub-tools.test.sh`

**Depends on:** Tasks 1–7

**Executor:** claude (controller, inline)

**Complexity:** routine

**Satisfies:** spec Verification 7; тести SHA у `== install ==` і `fetched from the fork at HEAD`.

- [x] **Step 1: push.**
  - `git -C /home/user/crapper -c push.negotiate=true push -u origin bash-support`, те саме для mutator.
  - Потім fast-forward `master` (crapper) / `main` (mutator): `git -C <repo> push origin bash-support:<default>` без `--force`.
- [x] **Step 2: verify remote.** `git ls-remote https://github.com/dmytro-rudenko/crapper.git master` і `…/mutator.git main` дорівнюють `git -C <repo> rev-parse HEAD`.
- [x] **Step 3: update pins.**
  - `CRAPPER_SHA` і `MUTATOR_SHA` у `hooks/ub-tools.sh` міняються на ці SHA.
  - У `hooks/ub-tools.test.sh` міняються дві `assert_contains "$gitlog" "https://github.com/dmytro-rudenko/{crapper,mutator}.git <sha>"` (опис «fetched from the fork at HEAD»).
- [x] **Step 4: run.** `bash hooks/ub-tools.test.sh && bash skills/skills.test.sh` → `All checks passed.` (двічі).

---

## Finish (wolowitz)

- Три Verification-команди зелені.
- Справжня перевірка, перед нею `free -m`:
  1. `XDG_DATA_HOME=$(mktemp -d)` і `bash hooks/ub-tools.sh install`. Очікується `installed: dryer crapper mutator in …` і `installed: kcov in …`, а `…/kcov/bin/kcov --version` друкує `kcov v43`.
  2. У pasadena `ub-tools.sh crapper hooks/ub-tools.sh` дає ≥ 6 рядків `hooks.ub-tools` з числовим coverage і `<main>`. `crapper exit: 0|2`.
  3. `mutator --scan hooks/nudge.sh` дає N ≥ 1, `mutator --scan hooks/ub-tools.sh` — N ≥ 10.
  4. `mutator hooks/ub-tools.sh -- "bash hooks/ub-tools.test.sh"` дає `exit 0|3`, є killed.
  5. З `PATH` без kcov і порожнім `XDG_DATA_HOME`: `crapper hooks/ub-tools.sh` друкує рядок `unavailable` і `N/A`.
- Make-it-right на змінених файлах форків. Тепер crapper/dryer/mutator читають і Python форків, і bash pasadena.
- Ревʼю всієї гілки по трьох репо, security review.
- `git status --porcelain` порожній у трьох репо.
- Коментар у PR #63.
