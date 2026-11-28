# bash у mutator (з crapper і kcov) — design

**Date:** 2026-11-28
**Status:** agreed

## 1. Problem

pasadena здебільшого написана на bash: `hooks/*.sh` і їхні тести `hooks/*.test.sh`.
`ub-tools.sh mutator` на цих файлах друкує `No source files to mutate.`, а
crapper — `No source files to analyze.`. Причина в тому, що жоден із форків
`dmytro-rudenko/{crapper,mutator}` не знає мови bash (на HEAD `fdd0c01` і
`264dc96`). Через це гейт якості `wolowitz` пропускає мутаційну перевірку для
самих hooks pasadena. Так сталося і в циклі 1 (`docs/sdd/specs/2026-11-28-ub-tools-codemaster-languages.md`).

## 2. Constraint that shapes the solution

- mutator не має власного пошуку файлів і функцій. Він імпортує crapper
  (`mutator/src/mutator/crapper_link.py`) і бере з нього `discover`,
  `languages`, `coverage`, `runners`. Тому bash спершу з'являється в crapper.
  Swift додавали так само (crapper: `languages/swift.py`, `runners.py`,
  `coverage.py`; mutator: `sites.py`, `runner.py`, `sources.py`,
  `coverage.py`, `functions.py`).
- Граматика `bash` є в `tree-sitter-language-pack`, від якого форки вже
  залежать. Перевірено: `function_definition`, `if_statement`, `test_command`,
  `binary_expression` розбираються.
- Покриття bash дає kcov. Spike 2026-11-28:
  - kcov немає в apt Ubuntu 24.04, а в GitHub-релізах немає Linux-бінарника.
  - v43 (`a39874f938ce13f7a65f253120d1ec946b349ffe`) збирається з джерел за
    допомогою `cmake`, `g++`, `binutils-dev`, `libcurl4-openssl-dev`,
    `zlib1g-dev`, `libdw-dev`, `libiberty-dev`, `libssl-dev`.
  - `kcov --include-path=<dir> <out> <script>` трасує скрипт, переданий напряму,
    а не через `bash <script>`: інакше kcov трасує ELF-бінарник bash. Дочірні
    `bash other.sh` теж трасуються.
  - Звіт пишеться в `<out>/<script>.<hash>/cobertura.xml` і
    `<out>/kcov-merged/`. На `hooks/ub-tools.test.sh` прогін триває 1,7 с,
    `ub-tools.sh` покрито на 136/143 рядків.
- crapper читає LCOV, JaCoCo, Cloverage, Go profile й llvm-cov, але не
  Cobertura. Парсер Cobertura є у відкритому upstream PR crapper#6
  (`src/crapper/cobertura.py`, коміт `fab99be`): його переносимо, а не пишемо
  заново.
- Обгортка pasadena не передає crapper тестової команди («crapper takes none»,
  `skills/wolowitz/references/make-it-right.md`). Тому crapper сам знаходить
  тести bash.
- Environment limits: `nproc` 4; `free -m` 16087 MB total; `/sys/fs/cgroup/memory.max`
  not found; timeout not found.
- Базовий стан тестів:
  - crapper: 224 passed, 2 failed (`test_project_snapshot_is_readable_as_crap4clj_edn`,
    `test_uml_loader_rejects_a_missing_viewer`: немає `uml`-переглядача,
    `FileNotFoundError: …/uml`). Ці падіння були й до цієї роботи.
  - mutator: 139 passed, 1 skipped.
  - Команда запуску: `PYTHONPATH=<lib>:src[:../crapper/src] python3 -m pytest -q`.

## 3. Solution

### 3.1 crapper (`dmytro-rudenko/crapper`, гілка `bash-support` від `fdd0c01`)

- **Discovery** (`src/crapper/discover.py`):
  - `.sh` і `.bash` → `"bash"`.
  - Тестові файли bash (не аналізуються): `*.test.sh`, `*_test.sh`,
    `test_*.sh`, `*.bats`.
  - Пропуск каталогів — наявний `SKIP_DIRS`/`TEST_DIRS`.
- **`src/crapper/languages/bash.py`** через `languages/treesitter.py`:
  - Одиниця аналізу — кожен вузол `function_definition`, тобто `f() { … }`
    і `function f { … }`. Назва береться з поля `name`. Рядки — від початку до
    кінця вузла.
  - Вкладена функція — окрема одиниця, її рішення не зараховуються зовнішній.
  - Код поза функціями одиницею не є.
- **Складність**: 1 + кількість таких елементів:
  - `if`, кожен `elif`;
  - `for`, `for ((…))`, `while`, `until`;
  - кожна гілка `case` (`case_item`);
  - кожні `&&` і `||` у списках команд і в `[[ … ]]`;
  - кожен `-a`/`-o` у `[ … ]`;
  - кожен `?:` в арифметиці.
- **Namespace**: шлях відносно кореня без розширення, роздільник `.`
  (`hooks/ub-tools.sh` → `hooks.ub-tools`). Ім'я — назва функції.
- **Cobertura**:
  - Переносимо `src/crapper/cobertura.py` з crapper#6 (`parse_cobertura`,
    `merge_record`).
  - Шлях до файлу складається з `<source>` (коли він заданий) і `filename`
    класу. kcov пише `filename` відносно `--include-path`.
- **Покриття bash** (`src/crapper/runners.py`, `coverage.py`):
  - Бінарник — `$KCOV`, коли змінна задана, інакше `kcov` з `PATH`. Без нього
    покриття bash буде **N/A**, а звіт друкує
    `bash coverage: unavailable (kcov not found)`.
  - Тести bash — це файли з іменами, як у Discovery, під коренем, з тим самим
    пропуском каталогів. Для кожного тесту в порядку шляху виконується
    `<kcov> --include-path=<root> target/coverage/bash/<index> <test>`, cwd = root.
    `.bats` запускається через `<kcov> … bats <test>`, коли `bats` є в `PATH`,
    інакше пропускається.
  - Перед прогоном файл тесту стає виконуваним, якщо ще не є: потрібен
    shebang-запуск, див. §2.
  - Після прогону виконується
    `<kcov> --merge target/coverage/bash/merged target/coverage/bash/<index>…`
    і читається `target/coverage/bash/merged/kcov-merged/cobertura.xml`.
  - Тест упав → покриття bash 0%, як у решти мов. Попередній
    `target/coverage/bash` видаляється перед прогоном.
  - `--coverage-command` замінює прогін. Після нього читається той самий
    `merged`-звіт, якщо він є.
  - `--no-coverage` дає N/A.
- **README** і `--help`: bash у переліках мов, рядок у таблицях «What each
  language counts» і «Command / Report».

### 3.2 mutator (`dmytro-rudenko/mutator`, гілка `bash-support` від `264dc96`)

- Джерела й тести bash — з crapper (`sources.py` повторює правила §3.1).
- **Мутації** (`src/mutator/sites.py`), кожна пара в обидва боки, якщо не
  сказано інакше:
  - у `test_command` (`[ ]`, `[[ ]]`) і в `test`: `-eq`↔`-ne`, `-lt`↔`-le`,
    `-gt`↔`-ge`, `=`↔`!=`, `==`↔`!=`, `-z`↔`-n`;
  - `&&`↔`||` у списках команд і в `[[ ]]`;
  - видалення `!` перед конвеєром або в тесті;
  - команди `true`↔`false`;
  - `0`↔`1` як аргумент `exit` і `return`, і як число в арифметиці;
  - в арифметиці `$(( ))` і `(( ))`: `+`↔`-`, `*`→`/` (лише в цей бік, як
    у Go), `<`↔`<=`, `>`↔`>=`, `==`↔`!=`, `&&`↔`||`.
- **Функції** (`functions.py`): ім'я на `_` — `defn-/`, інакше `defn/`.
- **Тест-план** (`runner.py`):
  - Для джерела `x.sh` або `x.bash` беруться тести з базовим іменем `x`
    (`x.test.sh`, `x_test.sh`, `test_x.sh`, `x.bats`) у будь-якому місці під
    коренем.
  - Якщо таких немає, беруться всі тести bash проєкту.
  - Кожен тест запускається як `bash <test>` (`.bats` — як `bats <test>`),
    cwd = root. Мутант убитий, якщо хоч один тест повернув ненульовий код.
  - `--test-command` замінює план.
- **Покриття** (`coverage.py`): рядки з bash-покриття crapper. Непокриті рядки
  не мутуються, `--no-coverage` вимикає фільтр.
- **README** і `--help`: bash у переліках, рядки в таблицях «What each
  language mutates» і «Command / Where».

### 3.3 pasadena (гілка `ccr-3127ed42-ie5489`, PR #63)

- **`hooks/ub-tools.sh`**:
  - `CRAPPER_SHA` і `MUTATOR_SHA` змінюються на останні коміти гілок
    `bash-support` форків. `DRYER_SHA` не змінюється.
  - `KCOV_SHA=a39874f938ce13f7a65f253120d1ec946b349ffe`,
    `KCOV_REPO=https://github.com/SimonKagstrom/kcov.git`.
- **`cmd_install`**: після Python-інструментів збирає kcov.
  - Нема `cmake` або `c++` → `install: kcov skipped (cmake not found)` чи
    `(c++ not found)`; вихід 0, Python-інструменти встановлено.
  - Інакше: fetch `--depth 1` на `KCOV_SHA` у `$UB_HOME/src/kcov`, далі
    `cmake -S … -B $UB_HOME/src/kcov/build -DCMAKE_BUILD_TYPE=Release`,
    `make -C … -j2` і копія `build/src/kcov` у `$UB_HOME/kcov/bin/kcov`.
    Увесь вивід іде в `$UB_HOME/kcov/build.log`.
  - Збій → `install: kcov build failed (see $UB_HOME/kcov/build.log)`.
    Успіх → `installed: kcov in $UB_HOME/kcov/bin`.
  - `installed: dryer crapper mutator in …` друкується як і раніше, до рядка
    про kcov.
- **Пошук kcov** для crapper і mutator: `PASADENA_KCOV`, якщо задано й
  виконуваний; інакше `kcov` з `PATH`; інакше `$UB_HOME/kcov/bin/kcov`, якщо
  є. Знайдений шлях іде в оточення інструмента як `KCOV=<path>`. Якщо kcov не
  знайдено, змінна не задається, а обгортка мовчить, бо про це скаже crapper.
- **Без змін:** таблиця `LANGS` і `*_READS` (bash не мова codemaster), пороги,
  прапорці.
- `README.md`, `README.uk.md`: bash у переліку мов crapper і mutator; install
  збирає kcov (що потрібно; macOS — `brew install kcov` як альтернатива);
  `PASADENA_KCOV`.
- `THIRD_PARTY_NOTICES.md`: розділ `SimonKagstrom/kcov` (GPL-2.0). install
  завантажує й збирає kcov на машині користувача, pasadena його не поширює.
- Версія `0.32.0` → `0.33.0` (`.claude-plugin/plugin.json`,
  `.claude-plugin/marketplace.json`, `skills/skills.test.sh`).

### Public interface

- Рядок `bash coverage: unavailable (kcov not found)` у виводі crapper.
  Альтернатива — мовчки N/A — відкинута, бо задача прямо в тому, щоб прогалини
  не були мовчазними (цикл 1).
- Рядки `install: kcov skipped (…)`, `install: kcov build failed (see …)`,
  `installed: kcov in …` повторюють наявний формат `install: …` і `installed: …`.
- Змінні: `KCOV` для форків, бо загальні інструменти не мають знати pasadena;
  `PASADENA_KCOV` для обгортки, як `PASADENA_<TOOL>`.
- Мова в EDN і звітах: `"bash"`.

## 4. Out of scope

- Скрипти без розширення з bash-shebang; `sh`, `zsh`, `ksh`.
- bash у dryer.
- Мердж `bash-support` у `master` форків: лише за окремою згодою.
- Upstream PR в `unclebob/*`.
- Повторне використання покриття між запусками crapper і mutator, крім
  наявного `--use-existing-coverage`.

## 5. Trade-offs accepted

- `install` триває хвилини замість секунд і залежить від системних
  dev-бібліотек. Без них kcov пропускається, а bash отримує N/A.
- Відсутній kcov дає N/A, а не 0%, як для інших мов. Інакше кожна bash-функція
  отримала б CRAP = складність² + складність.
- Тест-план за іменами запускає всі тести, коли парного немає. На великому
  проєкті це повільніше, але не пропускає вбивць мутантів.
- Піни на коміти гілок, а не `master` форків, поки ви не погодите мердж.
- kcov трохи завищує покриття складених рядків.

## 6. Verification

1. crapper: `pytest -q` → 2 failed (ті самі два `uml`), решта passed, нових
   падінь немає. Нові тести `tests/test_bash.py` проходять.
2. mutator: `pytest -q` (з crapper `bash-support` у `PYTHONPATH`) — 0 failed.
   Нові тести `tests/test_bash.py` проходять.
3. pasadena: `bash hooks/ub-tools.test.sh && bash skills/skills.test.sh` —
   обидва `All checks passed.`
4. `XDG_DATA_HOME=$(mktemp -d) bash hooks/ub-tools.sh install`:
   - друкує `installed: dryer crapper mutator in …` і `installed: kcov in …`;
   - `…/kcov/bin/kcov --version` друкує `kcov v43`.
5. З цим встановленням, у `/home/user/pasadena`:
   - `bash hooks/ub-tools.sh crapper hooks/ub-tools.sh` друкує щонайменше
     6 рядків функцій `hooks.ub-tools` з числовим coverage (не `N/A`) і
     `crapper exit: 0`;
   - `bash hooks/ub-tools.sh mutator --scan hooks/ub-tools.sh` друкує
     `Scan: N mutation sites in hooks/ub-tools.sh`, де N ≥ 10;
   - `bash hooks/ub-tools.sh mutator hooks/ub-tools.sh -- "bash hooks/ub-tools.test.sh"`
     закінчується `mutator exit: 0` або `mutator exit: 3`, і в звіті є
     принаймні один killed mutant.
6. Без kcov (`PATH` без нього, порожній `XDG_DATA_HOME`):
   `crapper hooks/ub-tools.sh` друкує `bash coverage: unavailable (kcov not found)`,
   а coverage функцій — `N/A`.
7. Наприкінці `git status` у pasadena, crapper і mutator чистий: `target/`,
   `.metrics/` і `coverage/` не потрапили в коміти.
