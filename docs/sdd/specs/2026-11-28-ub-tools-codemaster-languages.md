# ub-tools: мови codemaster, цикл 1 — обгортка — design

**Date:** 2026-11-28
**Status:** agreed

## 1. Problem

`hooks/ub-tools.sh` запускає dryer, crapper і mutator, взяті з `unclebob/*` на
старих комітах (`66ff6d2`, `c757ec7`, `830ec7e`). На цих комітах інструменти
читають Clojure, Java, Go, TypeScript, Rust і Python. crapper і mutator, крім
того, читають JavaScript. codemaster (`dmytro-rudenko/codemaster`, `README.md:3`,
`:54-64`) працює з 12 мовами: TypeScript, JavaScript, Python, Go, Rust, Java,
Kotlin, C#, PHP, Ruby, C, C++.

Прогалину обгортка показує лише в одному місці: `unchecked: N JS files (dryer
supports TypeScript only)` (`hooks/ub-tools.sh:80-107`). Файли Kotlin, C#, PHP,
Ruby, C і C++ інструменти мовчки пропускають, і гейт якості в `leonard` та
`wolowitz` виглядає зеленим, хоча цей код ніхто не перевіряв.

Ціль усієї роботи — щоб ub-tools читали всі 12 мов. Її розбито на цикли:

1. обгортка pasadena (ця специфікація);
2. Kotlin, 3. C#, 4. PHP, 5. JavaScript у dryer, 6. Ruby, 7. C, 8. C++ — у
   форках `dmytro-rudenko/{dryer,crapper,mutator}`. Кожен цикл закінчується
   новими SHA та оновленим списком мов в обгортці.

## 2. Constraint that shapes the solution

- Нові мови з'являються у форках по одній і в різний час. Тому обгортка має
  знати, що саме читає кожен інструмент на закріпленому коміті, і показувати
  решту як `unchecked`. Тоді кожен наступний цикл зводиться до зміни SHA і
  списку в одному коміті.
- Шлях `PASADENA_<TOOL>` дозволяє підставити будь-яку копію інструмента, тому
  обгортка не може питати інструмент про його мови в момент запуску. Список
  зберігається статично в скрипті, поруч із SHA.
- mutator не має власного списку мов: discovery він бере з crapper
  (`mutator/src/mutator/crapper_link.py`). Його список дорівнює списку crapper.
- Відкриті upstream PR для Kotlin, C# і PHP конфліктують з HEAD (перевірено
  локальним злиттям 2026-11-28; чисто лягає лише dryer#19). Наступні цикли
  переносять їх на HEAD. Тому перехід на HEAD робиться тут, окремо від нових
  мов.
- HEAD форків на 2026-11-28 збігається з HEAD upstream. `pip install --target`
  із цих комітів працює на Python 3.13. Прапорці обгортки (`--root`,
  `--threshold`, `--test-command`, `--max-workers`, `--scan`) на HEAD є,
  перевірено запуском.

Відкинута альтернатива — лише змінити джерело на форки на старих SHA. Тоді
оновлення версії інструментів прийшло б разом із першою новою мовою, і в одному
циклі змішалися б два ризики.

## 3. Solution

### 3.1 Джерело й піни

У `hooks/ub-tools.sh`:

```
DRYER_SHA=ad371d460854b937039410d2c3889a4da94a753a
CRAPPER_SHA=fdd0c01387e4211c74b23c2cdd11c06d90883838
MUTATOR_SHA=264dc965fa79b60942018143e7e323b517635a69
UB_REPO=https://github.com/dmytro-rudenko
```

`cmd_install` бере `"$UB_REPO/$tool.git"` замість `https://github.com/unclebob/$tool.git`.
Решта `install` (git init, fetch `--depth 1` на SHA, `pip install --target`,
повідомлення `install: failed to fetch <tool>@<sha>`, `install: pip failed`,
`installed: dryer crapper mutator in <dir>`) не змінюється.

### 3.2 Таблиця мов

Таблиця в скрипті включає лише мови codemaster, яких принаймні один
інструмент може не читати. TypeScript, Python, Go, Rust і Java читають усі три,
тому їх у таблиці немає. Порядок фіксований: JavaScript, Kotlin, C#, PHP, Ruby,
C, C++.

| Мітка | Розширення |
|---|---|
| `JavaScript` | `.js .jsx .mjs .cjs` |
| `Kotlin` | `.kt .kts` |
| `C#` | `.cs` |
| `PHP` | `.php` |
| `Ruby` | `.rb` |
| `C` | `.c .h` |
| `C++` | `.cc .cpp .cxx .hpp .hh .hxx` |

Розширення взято з `codemaster/README.md:56-64`; поділ між C і C++ — з
`codemaster/lib/awk/lang.awk:54-58` (`.c .h` → C, решта → C++). Розширення
порівнюються без урахування регістру, як у codemaster (`find -iname`): `A.PHP`
і `a.H` теж рахуються.

Мітки — назви для людей (`JavaScript`, `C#`, `C++`), а не внутрішні id
codemaster (`javascript`, `csharp`, `cpp`). Моє рішення: мітка йде прямо у
вивід, а внутрішні id ніде в обгортці не потрібні.

### 3.3 Що читає кожен інструмент

Поруч із SHA, по одному рядку на інструмент, через пробіл, мітками з таблиці:

```
DRYER_READS=""
CRAPPER_READS="JavaScript"
MUTATOR_READS="$CRAPPER_READS"
```

Значення відповідають HEAD форків (dryer: мапа розширень у
`src/dryer/discover.py` без `.js`; crapper: `.js .jsx .mjs .cjs` → typescript).
Кожен майбутній перепін змінює SHA і цей рядок у тому самому коміті.

Нотатка для наступних циклів: `MUTATOR_READS="$CRAPPER_READS"` вірно лише
тут. mutator також має власний розподіл за мовою (`functions.py`, `runner.py`,
`coverage.py`), тож кожен цикл перевіряє mutator окремо.

### 3.4 Підрахунок `unchecked`

Одна функція `unchecked_report <tool> <path...>` замість `js_count`. Для кожної
мови з таблиці в порядку таблиці, якої немає в `<TOOL>_READS`, вона рахує файли
з розширеннями мови під кожним шляхом. Якщо шлях — файл, він рахується сам по
собі, з тими самими фільтрами імен.

Пропускається:

- каталоги під шляхом (не сам стартовий шлях): `node_modules dist build out
  coverage target .git vendor __pycache__ .venv venv obj test tests spec specs
  __tests__`;
- тестові файли: `*.test.*`, `*.spec.*`, `test_*`, `*_test.*`, `*_tests.*`,
  `*_spec.*`, `*Test.*`, `*Tests.*`, `*IT.*` (об'єднання схем codemaster,
  `README.md:56-64`);
- `*.min.js`.

Для кожної мови з N > 0 друкується рядок

```
unchecked: N <Мітка> files (<tool> does not read <Мітка>)
```

Якщо N = 0, рядка немає. Шляхи:

- `dryer`: `PATHS`, а коли їх немає, то `$PWD` (як зараз);
- `crapper`, `mutator`: `PATHS`, а коли їх немає, то корінь проєкту
  (`project_root`).

Рядки `unchecked` друкуються останніми: після `<tool> exit: <rc>`. Для
`crapper` і `mutator` це нова поведінка. Код виходу скрипта лишається 0.
Рядок `unchecked` лише повідомляє і нічого не блокує. Формат — один рядок на
мову й інструмент. Альтернатива — один зведений рядок на інструмент
(`unchecked: JavaScript 4, Kotlin 2 (dryer does not read them)`) — відкинута:
рядок на мову простіше тестувати й шукати `grep`, а skills зводять рядки самі
(див. 3.5).

### 3.5 Споживачі

Skills зводять рядки `unchecked` в одне повідомлення: кожна мова один раз,
з переліком інструментів, які її не читають (моє рішення; інакше один запуск
Structure дав би до 13 рядків, з них 6 повторів).

- `skills/leonard/SKILL.md:93-95`: `` `unchecked: N JS files` `` → «`unchecked:`
  lines», і в заголовок плану йде один рядок: мови й інструменти, які їх не
  читають. Згода на install: «downloads and runs unclebob's tools» → «downloads
  the dmytro-rudenko forks of unclebob's tools and runs them».
- `skills/wolowitz/references/make-it-right.md:14-16`: той самий текст згоди.
- `skills/wolowitz/references/make-it-right.md:22-24` (Structure): `` An
  `unchecked: N JS files` line goes in the final PR comment `` → «The
  `unchecked:` lines of crapper, dryer and, from step 2, mutator go in the
  final PR comment as one line per language, naming the tools that do not read
  it».
- `skills/wolowitz/references/make-it-right.md:33-37` (Tests): додати, що рядки
  `unchecked:` від mutator ідуть у той самий звіт зі Structure.
- `skills/wolowitz/references/two-dispatch.md:73-78` (перевірка мутацій у
  хвилі): додати одне речення — рядки `unchecked:` тут не копіюються у `✎`
  нотатку хвилі; їх звітує Finish-фаза.
- `README.md:140`, `README.uk.md:138`: інструменти ставляться з форків
  `dmytro-rudenko/*` на pinned commits. Речення про JS замінюється таблицею або
  переліком: що читає кожен інструмент, а решта мов codemaster показується як
  `unchecked`.
- `README.md:229`, `README.uk.md:227`: опис ub-tools checks — «the unchecked
  count per language» замість «the JS count».
- `THIRD_PARTY_NOTICES.md:348-357`: заголовок і копірайт unclebob лишаються
  (`skills/skills.test.sh:415` шукає `unclebob/dryer`). Речення про install
  каже, що код береться з форків, і додається рядок `Forks:` з трьома URL
  `https://github.com/dmytro-rudenko/<tool>`.

### 3.6 Версія

Версія плагіна `0.31.1` → `0.32.0` у `.claude-plugin/plugin.json`,
`.claude-plugin/marketplace.json`, `skills/skills.test.sh:299` і
`skills/skills.test.sh:421` (звичай репозиторію: кожна зміна skills піднімає
версію).

### 3.7 Тести (`hooks/ub-tools.test.sh`)

- Тести JS (рядки 76-94) переходять на новий формат:
  `unchecked: 4 JavaScript files (dryer does not read JavaScript)`.
  Перевірка, що це останній рядок, лишається.
- Фікстура з файлом кожної мови таблиці (плюс тестовий файл і файл у
  `vendor/` для кожної, щоб перевірити пропуск): dryer друкує 7 рядків,
  crapper і mutator — 6, без JavaScript; рядки йдуть у порядку таблиці.
- crapper і mutator без шляхів рахують від кореня проєкту.
- Розширення у верхньому регістрі (`B.KT`) рахуються.
- `install`: git отримує `https://github.com/dmytro-rudenko/<tool>.git <нова SHA>`
  для всіх трьох; повідомлення про помилку fetch містить нову SHA dryer.

### Public interface


- Рядок виводу `unchecked: N <Мітка> files (<tool> does not read <Мітка>)`.
  Спирається на наявний формат `unchecked: N JS files (...)` і на фразу задачі
  «ті самі мови, що і codemaster»: мітки — назви мов codemaster. Альтернатива —
  короткі мітки (`JS`, `CS`) — відкинута: `C#` і `C++` читаються лише повними
  назвами.
- Команди, аргументи, змінні `PASADENA_<TOOL>`, `UB_HOME` не змінюються.

## 4. Out of scope

- Нові мови в самих форках (цикли 2–8).
- Swift і Clojure: їх читають інструменти, але не codemaster; у таблиці їх
  немає, і обгортка про них не каже.
- Пороги (CRAP 10, similarity 0.8), прапорці, `--max-workers 3`.
- Синхронізація форків з upstream після 2026-11-28.

## 5. Trade-offs accepted

- Перехід на HEAD змінює поведінку інструментів (Swift, виправлення
  upstream). Це той самий код, на який перенесуть мови в
  наступних циклах, тож ризик краще прийняти окремо.
- Поки форки не отримали нових мов, кожна команда друкує до 6–7 рядків
  `unchecked`. Звіт довший, але чесний.
- Список мов у скрипті статичний і може розійтися з підставленою через
  `PASADENA_<TOOL>` копією. Він описує закріплений коміт, а не довільну копію.
- Джерело тепер — особисті форки, а не upstream: оновлення upstream треба
  підтягувати у форки вручну.

## 6. Verification

1. `bash hooks/ub-tools.test.sh` — усі перевірки `ok`, нуль `FAIL`.
2. `bash skills/skills.test.sh` — зелений.
3. `XDG_DATA_HOME=$(mktemp -d) bash hooks/ub-tools.sh install` друкує
   `installed: dryer crapper mutator in …`; у `…/pasadena/ub-tools/src/<tool>`
   `git rev-parse HEAD` дорівнює новим SHA, а fetch ішов із
   `https://github.com/dmytro-rudenko/<tool>.git`.
4. З цим встановленням, на тимчасовому git-проєкті з одним файлом кожної з 12
   мов codemaster (`a.ts a.js a.py a.go a.rs A.java A.kt A.cs a.php a.rb a.c
   a.cpp`):
   - `ub-tools.sh dryer .` друкує `dryer exit: 0` і рівно 7 рядків `unchecked:`
     (JavaScript, Kotlin, C#, PHP, Ruby, C, C++), кожен з `1`;
   - `ub-tools.sh crapper .` друкує `crapper exit:` і рівно 6 рядків
     `unchecked:`, без JavaScript;
   - `ub-tools.sh mutator --scan .` друкує `mutator exit:` і ті самі 6 рядків.
5. `grep -n "unclebob/" hooks/ub-tools.sh` нічого не знаходить.
6. `grep -rn "unchecked: N JS" skills` нічого не знаходить; `grep -n '"version"'
   .claude-plugin/*.json` показує `0.32.0` двічі.
