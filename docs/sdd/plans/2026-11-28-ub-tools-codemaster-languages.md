# ub-tools: мови codemaster, цикл 1 — обгортка — implementation plan

**Goal:** `hooks/ub-tools.sh` ставить dryer, crapper і mutator із форків
`dmytro-rudenko/*` на їхньому HEAD. Усі три команди наприкінці друкують по
рядку `unchecked: N <Мова> files (<tool> does not read <Мова>)` на кожну мову
codemaster, якої інструмент не читає. Skills, README, notices і версія
плагіна узгоджені з цим.
**Spec:** docs/sdd/specs/2026-11-28-ub-tools-codemaster-languages.md
**Verification:** `bash hooks/ub-tools.test.sh && bash skills/skills.test.sh`,
обидва закінчуються рядком `All checks passed.`

dryer: не запускався. Ця робота змінює лише bash і markdown, а жодну з цих мов
dryer не читає.

## Context

Користувач хоче, щоб ub-tools підтримували ті самі 12 мов, що й codemaster.
Роботу розбито на 8 циклів. Цей цикл змінює лише обгортку: перехід на форки
та чесний звіт про мови, яких інструменти ще не читають. Наступні цикли
додають мови у форки й щоразу міняють SHA та рядок `*_READS`.

## Global constraints

- SHA: dryer `ad371d460854b937039410d2c3889a4da94a753a`, crapper
  `fdd0c01387e4211c74b23c2cdd11c06d90883838`, mutator
  `264dc965fa79b60942018143e7e323b517635a69`; джерело
  `https://github.com/dmytro-rudenko/<tool>.git`.
- Порядок і мітки мов: `JavaScript`, `Kotlin`, `C#`, `PHP`, `Ruby`, `C`,
  `C++`.
  - Розширення: `js jsx mjs cjs` / `kt kts` / `cs` / `php` / `rb` / `c h` /
    `cc cpp cxx hpp hh hxx`.
  - Розширення порівнюються без урахування регістру (`-iname`).
- `DRYER_READS=""`, `CRAPPER_READS="JavaScript"`,
  `MUTATOR_READS="$CRAPPER_READS"`.
- Формат рядка (дослівно):
  `unchecked: N <Мітка> files (<tool> does not read <Мітка>)`.
  - Рядки друкуються після `<tool> exit: <rc>`, у порядку мов.
  - Мова з N = 0 рядка не має.
  - Скрипт завжди виходить з кодом 0.
- Не рахуються:
  - каталоги під стартовим шляхом (сам стартовий шлях рахується):
    `node_modules dist build out coverage target .git vendor __pycache__ .venv
    venv obj test tests spec specs __tests__`;
  - файли `*.test.*`, `*.spec.*`, `test_*`, `*_test.*`, `*_tests.*`, `*_spec.*`,
    `*Test.*`, `*Tests.*`, `*IT.*` і `*.min.js`.
- Звідки рахувати: dryer — `PATHS` або `$PWD`; crapper і mutator — `PATHS` або
  корінь проєкту (`project_root`).
- Без змін лишаються: команди, аргументи, пороги (0.8, 10),
  `--max-workers 3`, `PASADENA_<TOOL>`, `UB_HOME`, повідомлення `install`.
- Кредит `unclebob/dryer` у `THIRD_PARTY_NOTICES.md` лишається, бо
  `skills/skills.test.sh` його перевіряє.
- Версія `0.32.0`.

Environment limits: not found (легкі bash-тести, обмеження не мають значення).

Constraint check: 9 constraints, end state covered by Task 0: `codemaster
languages` (ub-tools.test.sh), `ub-tools codemaster languages`
(skills.test.sh).

## Review Focus

- Шлях-файл із тестовою назвою (`AppTest.kt`, переданий явно) не рахується,
  як і зараз для `g.test.js`. Тест: Task 1.
- Мітки `C#` і `C++` не ламають `case`-збіг у `*_READS`, бо порівнюється рядок
  з пробілами по краях. Тест: Task 1 (фікстура з `.cs` і `.cpp`).
- `crapper` без шляхів, запущений з підкаталогу, рахує від кореня проєкту, а не
  від `$PWD`. Тест: Task 1.
- Порожній `PATHS` під `set -u` не дає `unbound variable`. Тест: Task 1
  (dryer без шляхів, crapper без шляхів).

## Waves

| Wave | Tasks | Why together |
|---|---|---|
| 0 | 0 | alone — acceptance tests, red until the last wave |
| 1 | 1, 2, 3 | disjoint: hooks/ub-tools.{sh,test.sh} vs skills/ + skills.test.sh + .claude-plugin/ vs README.md, README.uk.md, THIRD_PARTY_NOTICES.md |

Task 0 пише в `hooks/ub-tools.test.sh` і `skills/skills.test.sh`, а Tasks 1 і 2
пишуть у ті самі файли. Тому вони йдуть після Task 0 в окремій хвилі. Між собою
Tasks 1–3 файлів не ділять.

---

### Task 0: acceptance tests

**Writes:** `hooks/ub-tools.test.sh`, `skills/skills.test.sh`
**Executor:** claude
**Covers:**
- «`bash hooks/ub-tools.test.sh` — усі перевірки `ok`, нуль `FAIL`»
- «`bash skills/skills.test.sh` — зелений»
- «… на тимчасовому git-проєкті з одним файлом кожної з 12 мов codemaster …
  `ub-tools.sh dryer .` … рівно 7 рядків `unchecked:` …; `ub-tools.sh crapper .`
  … рівно 6 рядків `unchecked:`, без JavaScript; `ub-tools.sh mutator --scan .`
  … ті самі 6 рядків»
- «`grep -n "unclebob/" hooks/ub-tools.sh` нічого не знаходить»
- «`grep -rn "unchecked: N JS" skills` нічого не знаходить; `grep -n '"version"'
  .claude-plugin/*.json` показує `0.32.0` двічі»
- «git отримує `https://github.com/dmytro-rudenko/<tool>.git <нова SHA>`»

Крок 3 Verification у spec (справжній `install` через мережу) не входить у
тести. Його виконують вручну у Finish (див. Task 3, крок 4).

- [ ] **Step 1: write the acceptance tests.**

  (а) У `hooks/ub-tools.test.sh` додай перед рядком `rm -rf "$work"` такий
  блок:

  ```bash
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
  out="$(cd "$langs" && PASADENA_DRYER="$fakebin/fake-dryer" bash "$TOOL" dryer src/AppTest.kt)"
  assert_not_contains "$out" "unchecked:" "explicit test file is not counted"
  ! grep -n "unclebob/" "$TOOL" >/dev/null &&
    echo "  ok  — wrapper names no unclebob/ source" ||
    { echo "  FAIL — wrapper names no unclebob/ source"; fails=$((fails + 1)); }
  ```

  (б) У тому самому файлі, у блоці `== install ==`, після рядка
  `gitlog="$(cat "$work/git.log")"` додай:

  ```bash
  assert_contains "$gitlog" "https://github.com/dmytro-rudenko/dryer.git ad371d460854b937039410d2c3889a4da94a753a" "dryer fetched from the fork at HEAD"
  assert_contains "$gitlog" "https://github.com/dmytro-rudenko/crapper.git fdd0c01387e4211c74b23c2cdd11c06d90883838" "crapper fetched from the fork at HEAD"
  assert_contains "$gitlog" "https://github.com/dmytro-rudenko/mutator.git 264dc965fa79b60942018143e7e323b517635a69" "mutator fetched from the fork at HEAD"
  ```

  (в) У `skills/skills.test.sh` додай одразу після рядка
  `[ "$fails" -eq "$before" ] && ok "ub-mode quality gates checked"` такий блок:

  ```bash
  echo "ub-tools codemaster languages"
  before=$fails
  ! grep -rqF 'unchecked: N JS' "$SKILLS" || fail "skills: still say unchecked: N JS"
  require leonard 'dmytro-rudenko forks'
  require leonard 'each language once'
  require_ref make-it-right.md 'dmytro-rudenko forks'
  require_ref make-it-right.md 'one line per language'
  require_ref make-it-right.md 'join the Structure report'
  grep -qF 'Finish reports them' "$SKILLS/wolowitz/references/two-dispatch.md" || fail "two-dispatch.md: unchecked lines not routed to Finish"
  for tool in dryer crapper mutator; do
    grep -qF "https://github.com/dmytro-rudenko/$tool" "$ROOT/THIRD_PARTY_NOTICES.md" || fail "THIRD_PARTY_NOTICES.md: no $tool fork"
  done
  for readme in README.md README.uk.md; do
    grep -qF 'github.com/dmytro-rudenko/dryer' "$ROOT/$readme" || fail "$readme: no dryer fork"
    grep -qF 'C++' "$ROOT/$readme" || fail "$readme: no codemaster language list"
  done
  ! grep -qF 'the JS count' "$ROOT/README.md" || fail "README.md: still says the JS count"
  for manifest in .claude-plugin/plugin.json .claude-plugin/marketplace.json; do
    grep -qF '"version": "0.32.0"' "$ROOT/$manifest" || fail "$manifest: not on 0.32.0"
  done
  [ "$fails" -eq "$before" ] && ok "ub-tools codemaster languages checked"
  ```

- [ ] **Step 2: run them, watch them fail.**
  - `bash hooks/ub-tools.test.sh`: остання стрічка `FAILED: <n>`, і серед
    `FAIL` є «dryer reports 7 codemaster languages in order» та «dryer fetched
    from the fork at HEAD».
  - `bash skills/skills.test.sh`: падає на «still say unchecked: N JS» і «not
    on 0.32.0».

  Ці тести червоні, бо поведінки ще немає.

---

### Task 1: обгортка — форки, таблиця мов, `unchecked_report`

**Writes:** `hooks/ub-tools.sh`, `hooks/ub-tools.test.sh`
**Reads:** spec §3.1–3.4, §3.7
**Depends on:** Task 0
**Executor:** claude
**Complexity:** routine
**Satisfies:** `codemaster languages` (усі перевірки блоку) та три перевірки
«fetched from the fork at HEAD» у `hooks/ub-tools.test.sh`
**Interfaces:**
- Produces: `unchecked_report <tool> <path...>`, яка друкує рядки
  `unchecked: …` у форматі з Global constraints; змінні `UB_REPO`,
  `DRYER_READS`, `CRAPPER_READS`, `MUTATOR_READS`, `LANGS`.

- [ ] **Step 1: онови наявні тести на новий формат.** У `hooks/ub-tools.test.sh`:
  - `unchecked: 4 JS files (dryer supports TypeScript only)` (двічі) →
    `unchecked: 4 JavaScript files (dryer does not read JavaScript)`;
  - `unchecked: 1 JS files (dryer supports TypeScript only)` →
    `unchecked: 1 JavaScript files (dryer does not read JavaScript)`;
  - `unchecked: 1 JS files` → `unchecked: 1 JavaScript files`;
  - назва перевірки `no JS, no unchecked line` → `TypeScript only, no
    unchecked line`.

  Видали три старі рядки `assert_contains "$gitlog" "https://github.com/unclebob/…`.
  У рядку failure fetch заміни
  `install: failed to fetch dryer@66ff6d21a42c04afcad89c78a80066176d1294b0` на
  `install: failed to fetch dryer@ad371d460854b937039410d2c3889a4da94a753a`.
- [ ] **Step 2: запусти, переконайся, що падає.** `bash hooks/ub-tools.test.sh`
  дає `FAILED: <n>`, серед них «JS counted; …» і «fetch failure reported».
- [ ] **Step 3: зміни `hooks/ub-tools.sh`.**

  (а) Заміни три рядки `*_SHA=` на такий блок:

  ```bash
  DRYER_SHA=ad371d460854b937039410d2c3889a4da94a753a
  CRAPPER_SHA=fdd0c01387e4211c74b23c2cdd11c06d90883838
  MUTATOR_SHA=264dc965fa79b60942018143e7e323b517635a69
  UB_REPO=https://github.com/dmytro-rudenko
  # codemaster languages a pinned tool may not read. A pin bump changes the SHA
  # and the tool's *_READS line in the same commit.
  LANGS=(JavaScript Kotlin "C#" PHP Ruby C "C++")
  DRYER_READS=""
  CRAPPER_READS="JavaScript"
  MUTATOR_READS="$CRAPPER_READS"
  ```

  (б) Заміни функцію `js_count` цілком на:

  ```bash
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
  ```

  (в) У `cmd_dryer` заміни два рядки `count="$(js_count)"` і
  `[ "$count" -gt 0 ] && echo "unchecked: …"` на
  `unchecked_report dryer "${PATHS[@]}"`. Прибери `count` з `local`.

  (г) У `cmd_crapper` після `echo "crapper exit: $?"` додай:

  ```bash
  local scope=("$root")
  [ "${#PATHS[@]}" -gt 0 ] && scope=("${PATHS[@]}")
  unchecked_report crapper "${scope[@]}"
  ```

  (ґ) У `cmd_mutator` після `echo "mutator exit: $?"` додай той самий блок, але
  з `unchecked_report mutator`.

  (д) У `cmd_install` заміни `"https://github.com/unclebob/$tool.git"` на
  `"$UB_REPO/$tool.git"`.
- [ ] **Step 4: запусти, переконайся, що проходить.** `bash
  hooks/ub-tools.test.sh` закінчується рядком `All checks passed.`; також
  `grep -n "unclebob/" hooks/ub-tools.sh` нічого не друкує.

---

### Task 2: skills і версія

**Writes:** `skills/leonard/SKILL.md`, `skills/wolowitz/references/make-it-right.md`,
`skills/wolowitz/references/two-dispatch.md`, `skills/skills.test.sh`,
`.claude-plugin/plugin.json`, `.claude-plugin/marketplace.json`
**Reads:** spec §3.5–3.6
**Depends on:** Task 0
**Executor:** claude
**Complexity:** routine
**Satisfies:** `ub-tools codemaster languages` у `skills/skills.test.sh`: усе,
крім перевірок README і notices (їх закриває Task 3)
**Interfaces:**
- Consumes: формат рядка `unchecked: N <Мітка> files (<tool> does not read
  <Мітка>)` з Global constraints.

- [ ] **Step 1: запусти, переконайся, що падає.** `bash skills/skills.test.sh`
  падає на «skills: still say unchecked: N JS» і «not on 0.32.0». Тести для
  цієї задачі вже написав Task 0.
- [ ] **Step 2: `skills/leonard/SKILL.md`.** Заміни

  ```
    whether to run `ub-tools.sh install` (it downloads and runs unclebob's
    tools). Any other `unavailable`, or `unchecked: N JS files`, goes in the
    plan header as one line, and planning goes on.
  ```

  на

  ```
    whether to run `ub-tools.sh install` (it downloads the dmytro-rudenko forks
    of unclebob's tools and runs them). Any other `unavailable` goes in the
    plan header as one line. The `unchecked:` lines go there as one line too,
    each language once with the tools that do not read it. Planning goes on.
  ```
- [ ] **Step 3: `skills/wolowitz/references/make-it-right.md`.**
  - `downloads unclebob's dryer, crapper and mutator at pinned commits and runs`
    → `downloads the dmytro-rudenko forks of unclebob's dryer, crapper and
    mutator at pinned commits and runs` (перенеси рядки, щоб не довше 80
    символів).
  - У Structure заміни `An `unchecked: N JS files`\n   line goes in the final
    PR comment.` на
    ``The `unchecked:` lines of crapper, dryer and mutator go in the final PR
    comment as one line per language, naming the tools that do not read it.``
  - У Tests після речення, що закінчується на `naming it in the final PR
    comment.`, додай: ``Its `unchecked:` lines join the Structure report.``
- [ ] **Step 4: `skills/wolowitz/references/two-dispatch.md`.** У пункті
  **the mutation check.** після `` `mutator exit: 0`
  passes.`` додай речення: ``Its `unchecked:` lines stay out of the wave's `✎`
  note: Finish reports them.``
- [ ] **Step 5: версія.**
  - `"version": "0.31.1"` → `"version": "0.32.0"` у
    `.claude-plugin/plugin.json` і `.claude-plugin/marketplace.json`.
  - У `skills/skills.test.sh` поміняй наявні перевірки 0.31.1 на 0.32.0:
    - `grep -qF '"version": "0.31.1"' "$ROOT/$manifest" || fail "$manifest: not on 0.31.1"`
      → `0.32.0` в обох місцях рядка;
    - `grep -qF '"version": "0.31.1"' "$ROOT/.claude-plugin/plugin.json" || fail "plugin.json: not 0.31.1"`
      → `0.32.0` в обох місцях рядка.
- [ ] **Step 6: запусти, переконайся, що проходить.** `bash
  skills/skills.test.sh`: усі перевірки skills і версії `ok`. Падати можуть
  лише перевірки README і notices, поки не завершено Task 3. Після хвилі 1
  останній рядок має бути `All checks passed.`

---

### Task 3: README, README.uk, notices

**Writes:** `README.md`, `README.uk.md`, `THIRD_PARTY_NOTICES.md`
**Reads:** spec §3.5
**Depends on:** Task 0
**Executor:** claude
**Complexity:** routine
**Satisfies:** перевірки README і notices у блоці `ub-tools codemaster
languages` (`skills/skills.test.sh`)

- [ ] **Step 1: запусти, переконайся, що падає.** `bash skills/skills.test.sh`
  падає на «no dryer fork», «no codemaster language list», «still says the JS
  count».
- [ ] **Step 2: `README.md:140`.**
  - `Quality gates come from unclebob's [dryer](https://github.com/unclebob/dryer),
    [crapper](…) and [mutator](…).` → `Quality gates come from unclebob's dryer,
    crapper and mutator, installed from the forks
    [dmytro-rudenko/dryer](https://github.com/dmytro-rudenko/dryer),
    [dmytro-rudenko/crapper](https://github.com/dmytro-rudenko/crapper) and
    [dmytro-rudenko/mutator](https://github.com/dmytro-rudenko/mutator).`
  - Речення `dryer reads TypeScript but not plain JavaScript, … crapper and
    mutator handle both.` заміни на: ``Of codemaster's languages, all three read
    TypeScript, Python, Go, Rust and Java, and crapper and mutator also read
    JavaScript. Files in the others (JavaScript for dryer, Kotlin, C#, PHP, Ruby,
    C, C++) are counted and reported as `unchecked: N <language> files (<tool>
    does not read <language>)`.``
  - Решту абзацу (`PASADENA_DRYER`, `ub-tools.sh install`) не змінюй.
- [ ] **Step 3: `README.md:229`.** `the JS count` → `the unchecked count per
  codemaster language`.
- [ ] **Step 4: `README.uk.md:138` і `:227`.**
  - Ті самі зміни українською. Посилання на `github.com/dmytro-rudenko/dryer`,
    `…/crapper` і `…/mutator`.
  - Речення про мови: ``З мов codemaster усі три читають TypeScript, Python, Go,
    Rust і Java, а crapper і mutator ще й JavaScript. Файли решти мов (JavaScript
    для dryer, Kotlin, C#, PHP, Ruby, C, C++) рахуються й повідомляються як
    `unchecked: N <мова> files (<tool> does not read <мова>)`.``
  - У `:227` заміни згадку про підрахунок JS на «кількість неперевірених файлів
    для кожної мови codemaster».
- [ ] **Step 5: `THIRD_PARTY_NOTICES.md:348-357`.**
  - Заголовок `## unclebob/dryer, unclebob/crapper, unclebob/mutator` і рядок
    `Copyright (C) 2026 by Robert C. Martin` лишаються як є.
  - Перше речення: `` `hooks/ub-tools.sh install` downloads and runs these
    tools, from the dmytro-rudenko forks, at pinned commits; pasadena does not
    redistribute them.``
  - Після рядка `Sources:` додай рядок
    `Forks: <https://github.com/dmytro-rudenko/dryer>, <https://github.com/dmytro-rudenko/crapper>,`
    і наступний `<https://github.com/dmytro-rudenko/mutator>`.
- [ ] **Step 6: запусти, переконайся, що проходить.** Після хвилі 1 `bash
  skills/skills.test.sh` закінчується рядком `All checks passed.`

---

## Finish (wolowitz)

Після хвилі 1:

- `bash hooks/ub-tools.test.sh && bash skills/skills.test.sh` — обидва
  `All checks passed.`
- Spec Verification 3–4 вручну:
  1. `XDG_DATA_HOME=$(mktemp -d)` → `bash hooks/ub-tools.sh install` друкує
     `installed: dryer crapper mutator in …`.
  2. `git -C …/pasadena/ub-tools/src/<tool> rev-parse HEAD` дорівнює SHA з
     Global constraints.
  3. На тимчасовому проєкті з файлом кожної з 12 мов справжні `dryer .`,
     `crapper .` і `mutator --scan .` друкують 7, 6 і 6 рядків `unchecked:`.

  Результати додай у коментар до PR #63.
