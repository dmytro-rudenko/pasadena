> [English](README.md) · Українська

# pasadena

`pasadena`: плагін для Claude Code, що тримає контекст задачі в гілці, перетворює узгоджений дизайн на план і виконує незалежні задачі паралельно.

## Яку проблему він вирішує

Спека каже, що ви хочете побудувати. Git-історія каже, що ви змерджили. Жодна не каже, де зупинилась робота, що вже перевірили й який файл відкрити далі.

Pasadena зберігає цей контекст у `.pasadena/journal/<гілка>.md`. Журнал живе в гілці задачі та видаляється перед мерджем, коли його корисний підсумок уже перенесено в pull request. Наявні файли `.claude/journal/` лишаються legacy-журналами для читання.

## Якщо ви з obra/superpowers

Pasadena виросла з щоденної роботи з [obra/superpowers](https://github.com/obra/superpowers). Ідея та сама: скіли, що спрямовують агента. Змінено те, чого мені бракувало:

- **Plan mode для плану.** Після узгодження спеки `leonard` пише план у нативному plan mode Claude Code.
- **Codex як помічник.** Якщо встановлено Codex CLI, скіли віддають йому пошук по коду, другий рев'ю гілки й позначені задачі. Claude перевіряє кожен результат.
- **Spec-driven плюс test-driven.** Спершу `sheldon` узгоджує спеку, потім `amy` пише тести, що падають, до будь-якого робочого коду.
- **Паралельні субагенти.** `leonard` оголошує набори файлів для кожної задачі й групує незалежні задачі у хвилі; `wolowitz` виконує кожну хвилю паралельно.

Відгуки вітаються: відкрийте [issue](https://github.com/dmytro-rudenko/pasadena/issues/new/choose).

## Процес

Запустіть `/pasadena`, щоб продовжити з поточного етапу гілки. `/bazinga` лишається аліасом. `/issue <номер>` читає цей GitHub issue через `gh` і запускає з нього процес; PR закриває issue.

| Скіл | Робота |
| --- | --- |
| `sheldon` | Визначає обсяг, ставить короткі запитання та пише узгоджену спеку. Секції дизайну пишуться в основному контексті й подаються на одне погодження. Для архітектурної роботи спершу створює worktree, журнал і draft PR. |
| `penny` | Збирає два-чотири браузерні прототипи для UI-рішення, перевіряє обраний варіант разом із вами та фіксує рішення. |
| `leonard` | Використовує plan mode Claude Code, щоб перетворити спеку на виконувані задачі та безпечні паралельні хвилі. |
| `wolowitz` | Виконує кожну хвилю, перевіряє результат, комітить задачі, рев'ює кожну третю хвилю і всю гілку, пише прогрес у PR. |
| `amy` | Спершу пише приймальні тести на всю задачу, потім тест, що падає, перед production-кодом для кожного кроку фічі, багфіксу, рефакторингу чи задачі лише з тестами, і вимагає доказ свіжим прогоном, перш ніж щось назвати готовим. |
| `leslie` | Знаходить першопричину бага чи неочікуваного падіння за чотири фази, а потім виправляє через amy. |
| `bernie` | Перевіряє фічу end-to-end у браузері з доказами або додає сталий e2e-тест на Playwright. |
| `stuart` | Знімає сторінку на кількох брейкпоінтах, звітує про дефекти верстки й виправляє їх після вашої згоди. |
| `raj` | Заводить, оновлює, відновлює, передає та закриває журнал сесії. |

Front matter журналу та чекбокси плану містять стан процесу. Pasadena не веде окремий файл статусу.

## Встановлення

Запуск із локального checkout:

```bash
claude --plugin-dir /шлях/до/pasadena
```

Або встановлення через GitHub marketplace:

```
/plugin marketplace add dmytro-rudenko/pasadena
/plugin install pasadena@pasadena
```

Для локальної розробки скопіюйте плагін у директорію скілів Claude Code і перезавантажте плагіни після змін:

```bash
cp -r /шлях/до/pasadena ~/.claude/skills/pasadena
/reload-plugins
```

Потрібні `bash`, `git`, `jq` і Node.js для браузерних прототипів.

Перевірка структури плагіна:

```bash
claude plugin validate .
```

## Журнал сесії

Керуйте журналом через `/journal start`, `/journal note`, `/journal pause` або `/journal finish`.

```markdown
---
branch: port/0021-stuck-calls-recovery
spec: docs/specs/0021-stuck-calls-recovery.md
plan: docs/plans/2026-08-05-st-patches-port.md
status: in-progress
started: 2026-08-10
---

## Goal
Не давати QUEUE_FULL задачам автоматично падати. Готово, коли проходить backend-тест і відкрито PR.

## Now
Фаза 2 з 3. Для `deferQueueJob` є тест. Далі: `backend/src/queue/transcribe.ts:212`, потім `pnpm --filter backend test`.

## Timeline
### 2026-08-10
- 14:20 ▶ start · port/0021 @ 12a9a4b
- 15:02 ● a1b2c3d feat: defer queue job on QUEUE_FULL
- 15:40 ✎ Фаза 2/3: deferQueueJob покрито тестом
```

Залишайте `## Goal`, `## Now` і `## Timeline` англійською: хуки парсять ці заголовки. Вміст секцій пишіть мовою користувача.

Змінюється лише `## Now`. Там мають бути поточна фаза, блокер за наявності та конкретний наступний крок із командою перевірки. `## Timeline` лише доповнюється.

Pasadena використовує шість hooks:

| Подія | Що робить |
| --- | --- |
| `SessionStart` | Відновлює контекст журналу й пропонує його завести в гілці задачі; додає правило перевикористання; у linked worktree робить fetch і fast-forward гілки до її upstream або `origin/<trunk>`, а інакше просить агента спершу зробити merge чи rebase. |
| `UserPromptSubmit` | Нагадує агенту викликати leslie для бага або amy для нової поведінки; поза Git-репозиторієм мовчить. |
| `SubagentStart` | Дає кожному субагенту, що пише код, правило перевикористання й кешовану repomap з tokeneconomizer, якщо вона є. |
| `PostToolUse` | Додає коміти, що з'явилися після останнього запису. |
| `SessionEnd` | Додає паузу з HEAD і брудними файлами. |
| `StopFailure` | Додає тип помилки. |

Хуки читають Git-стан і дописують журнал; `UserPromptSubmit` лише додає контекст до промпту. Окрім цього fast-forward, Git-історію та індекс вони не змінюють.

> Журнал сесії (`.pasadena/journal/<гілка>.md`) живе лише в task-гілці. Перед merge перенесіть підсумок в опис PR, видаліть файл і закомітьте видалення.

```bash
git rm .pasadena/journal/<гілка>.md
git commit -m "chore(journal): close <task>"
```

## Налаштування

`PASADENA_TRUNK` містить гілки, для яких журнал не створюється. Дефолт: `main master dev develop trunk`.

Задайте змінну у профілі shell або в `.claude/settings.json`:

```json
{ "env": { "PASADENA_TRUNK": "main staging" } }
```

`PASADENA_NUDGE=0` вимикає нагадування `UserPromptSubmit`.

`PASADENA_SYNC=0` вимикає синхронізацію worktree на старті сесії.

`PASADENA_REUSE=0` вимикає правило перевикористання й карту для субагентів. `PASADENA_REUSE_HINT=0` ховає лише підказку ввімкнути repomap у tokeneconomizer. `PASADENA_REUSE_SKIP` — regex типів субагентів, які не отримують ні того, ні іншого (за замовчуванням `Explore|Plan|claude-code-guide|statusline-setup|web-fetch`; порожнє значення вимикає фільтр).

Перевірки якості походять із dryer, crapper і mutator від unclebob, встановлених із форків [dmytro-rudenko/dryer](https://github.com/dmytro-rudenko/dryer), [dmytro-rudenko/crapper](https://github.com/dmytro-rudenko/crapper) і [dmytro-rudenko/mutator](https://github.com/dmytro-rudenko/mutator). `leonard` запускає dryer на файлах, яких торкається специфікація, тож план перевикористовує код, що вже дублюється; `wolowitz` перед ревʼю всієї гілки запускає на ній crapper (CRAP нижче 10), dryer (схожість нижче 0.8) і mutator. `bash plugins/pasadena/hooks/ub-tools.sh install` завантажує їх у зафіксованих комітах до `~/.local/share/pasadena/ub-tools` через `pip install --target` (Python 3.11+, без venv); скіли питають дозволу перед запуском. `PASADENA_DRYER`, `PASADENA_CRAPPER` і `PASADENA_MUTATOR` вказують на ваші власні копії. crapper і mutator також читають Bash (`.sh`, `.bash`), зокрема код поза функціями як `<main>`; покриття для Bash дає kcov, який `ub-tools.sh install` збирає з вихідного коду, якщо є `cmake`, `c++` і `make`. Для збірки потрібні й розробницькі бібліотеки kcov (на Debian/Ubuntu: `binutils-dev libcurl4-openssl-dev zlib1g-dev libdw-dev libiberty-dev libssl-dev`); без них install друкує `install: kcov build failed (see …/build.log)`. `PASADENA_KCOV` вказує на ваш власний kcov. З мов codemaster усі три читають TypeScript, Python, Go, Rust і Java, а crapper і mutator ще й JavaScript. Файли решти мов (JavaScript для dryer, Kotlin, C#, PHP, Ruby, C, C++) рахуються й повідомляються як `unchecked: N <мова> files (<tool> does not read <мова>)`. Без цих інструментів кроки пропускаються, а коментар у PR про це каже.

## Браузерні прототипи

`penny` підіймає локальний Node-сервер без залежностей лише на час рев'ю прототипа. Він слухає loopback, вимагає ключ сесії для першого запиту та зберігає рантайм-стан у git-ігнорованій `.sdd/`. Файли прототипів і рішення лишаються в `docs/sdd/proto/` для рев'ю.

Сервер використовує `fetch` для виборів і опитування раз на секунду для оновлень. Так він обходиться без WebSocket-залежності.

## Моделі

В основній сесії mod (`hooks/route.ts`) задає модель і effort активного skill Pasadena, байдуже, чи ви набрали його самі, чи його викликав Claude. Маршрут діє до вашого наступного повідомлення; надіслане під час роботи Claude враховується з наступного ходу. Перемагає останній skill, але `raj` і `journal` ніколи не замінюють уже активний.

| Skill | Модель | Effort |
|---|---|---|
| `sheldon`, `leonard`, `leslie`, `amy` | `opus` | `medium` |
| `pasadena`, `raj`, `journal`, `wolowitz`, `penny`, `bernie`, `stuart` | `opus` | `low` |

`wolowitz` задає `model` і `effort` у кожному dispatch. Claude-задача йде до одного task agent-а: він викликає `amy`, пише тести й зупиняється на red, а після того як контролер перевірив і заморозив їх, пише код у тому самому контексті й проходить mutation-перевірку. Задача, що пише тільки тести або тільки код, іде до test writer-а чи implementer-а окремо, а хвиля з однієї задачі виконується в основній сесії. `leonard` позначає кожну задачу в плані як `routine` або `complex`.

| Dispatch | Модель | Effort |
|---|---|---|
| Task agent, `routine`-задача | `opus` | `low` |
| Task agent, `complex`-задача | `opus` | `medium` |
| Раунд 3, фінальний fix | `opus` | `high` |
| Test writer окремо (acceptance-тести, покриття наявного коду) | `opus` | `medium` |
| Implementer окремо, `routine` / `complex`-задача | `opus` | `low` / `medium` |
| Ревʼю Wave 0 і груп хвиль, builder check | `opus` | `low` |
| Ревʼю всієї гілки | `opus` | `medium` |
| Fallback `Explore` | `sonnet` | `low` |

Дві команди вимикають це окремо, для всіх проєктів одразу:

- `/pasadena:model auto|inherit`: з `inherit` лишається модель вашої сесії.
- `/pasadena:effort auto|inherit`: з `inherit` лишається effort вашої сесії.

Без аргументу кожна показує поточний режим. Типовий режим `auto`, тож skills Pasadena працюють на Opus, доки ви не виберете `inherit`. Сесія, що вже на будь-якій версії Opus, її зберігає. `CLAUDE_CODE_EFFORT_LEVEL` в основній сесії сильніший за `auto`.

Матрицю підібрано під Opus 5.6: саме його означає `opus` від Claude Code 2.1.354. Для mods потрібна версія 2.1.287. Де mods вимкнено (`disableAllHooks`, політика організації, інші платформи), основна сесія працює на своїх моделі й effort. Інший mod, що переписує effort у кожному запиті, може перебити цей.

Advisor (`--advisor opus`) необовʼязковий, і Pasadena від нього не залежить: його типові моменти вже закривають затвердження плану, `leslie` і ревʼю всієї гілки. Субагенти його успадковують, тому Opus-субагент з Opus-advisor двічі платить за ту саму перевірку.

## Делегування в Codex

Якщо Codex CLI встановлено і в ньому виконано вхід, skills віддають частину роботи в `codex exec`, щоб заощадити ліміти Claude. Claude лишається оркестратором і сам перевіряє кожен результат. Codex тут виконавець, а не хост плагіна.

Кожен виклик `codex.sh` задає власний `model_reasoning_effort`. Модель береться з `~/.codex/config.toml`, якщо її не задає одна зі змінних нижче.

| Виклик | Claude-роль | Effort |
|---|---|---|
| `explore` | `Explore` | `medium` |
| `review` | рецензія хвилі | `high` |
| `red` | test writer | `xhigh` |
| `green … routine` | implementer `routine`-задачі | `high` |
| `green … complex` | implementer `complex`-задачі | `xhigh` |

- **explore** — `leonard`, `leslie`, `sheldon` і `wolowitz` віддають Codex об'ємні read-only пошуки й отримують факти з `file:line`.
- **review** — `wolowitz` запускає одне Codex-ревʼю всієї гілки у фіналі, поруч із ревʼюером `opus`; зараховуються лише знахідки, які підтвердив Claude.
- **implement** — задачі плану з `**Executor:** codex` Codex пише у два виклики: спершу тести, потім код, а Claude між ними сам запускає тести.

### Режими

`/codex-mode` показує поточний режим; `/codex-mode explore|full|auto` задає глобальний, він зберігається в `pasadena/codex-mode` у `${XDG_STATE_HOME:-~/.local/state}`; `/codex-mode explore|full --branch` задає режим поточної гілки рядком `codex-mode:` у журналі, і на цій гілці він має перевагу. Digest на старті сесії називає чинний режим.

| Режим | Читання | Реалізація | Фінальне ревʼю |
|---|---|---|---|
| `explore` (типовий) | Codex | Codex лише для задач з `**Executor:** codex` | Claude `opus` + Codex |
| `full` | Codex | Codex для кожної задачі, крім Task 0, і для bounded-правок, у межах лімітів | лише Claude |
| `auto` | — | обирає `sheldon`: spike → `explore`, bounded → `full`, architectural з concurrency, збереженим станом, security чи спільним інтерфейсом → `explore`, інші architectural → питає | — |

У `full` команда `bash plugins/pasadena/hooks/codex.sh budget` читає залишок 5-годинного і тижневого лімітів із власних session-файлів Codex у `${CODEX_HOME:-~/.codex}/sessions`. `leonard` віддає Codex стільки задач, скільки вміщається в тижневий ліміт мінус 10% резерву, і показує розподіл рядком `Codex budget:` у плані; `wolowitz` перевіряє ще раз перед кожною Codex-задачею і віддає решту Claude, коли ліміту бракує. Вартість задачі визначається з того, наскільки зрушив тижневий ліміт: історія лежить у `pasadena/codex-cost.tsv` у теці стану, а оцінка — медіана останніх десяти задач (3% routine, 6% complex, поки історії немає).

Поки Codex працює, `hooks/codex.sh` дописує стислий лог сесії в `pasadena/codex.log` у `${XDG_STATE_HOME:-~/.local/state}`: заголовок `== ` на кожен виклик, далі по рядку `codex › ` на кожну команду, ненульовий код виходу, зміну файлів, підсумок міркувань, повідомлення чи помилку, обрізаний до 200 символів. Стежити за ним можна через `tail -f`. Лог не потрапляє у вивід скрипта, тож Claude читає лише фінальну відповідь у stdout і рядки `codex usage:`, `codex changed:` та помилки в stderr. Коли лог перевищує 1 МБ, він переїжджає в `codex.log.1`. У ньому є команди, які запускав Codex, і його повідомлення, тому файл створюється з доступом лише для вас.

| Змінна | За замовчуванням | Дія |
|---|---|---|
| `PASADENA_CODEX` | `1` | `0` вимикає делегування |
| `PASADENA_CODEX_IDLE` | `120` | секунд без подій від Codex, після яких виклик зупиняється |
| `PASADENA_CODEX_CMD_IDLE` | `600` | той самий ліміт, поки Codex виконує команду |
| `PASADENA_CODEX_MODEL` | — | передається в Codex як `-m` |
| `PASADENA_CODEX_MODEL_COMPLEX` | `PASADENA_CODEX_MODEL` | модель для `red` і `complex` `green`, аналог `opus` |
| `PASADENA_CODEX_MODEL_ROUTINE` | `PASADENA_CODEX_MODEL` | модель для `routine` `green`, аналог `opus` на `low` |
| `PASADENA_CODEX_LOG` | `pasadena/codex.log` у каталозі стану | куди пишеться лог сесії |

Codex витрачає ліміти вашого ChatGPT-плану. Коли вони закінчуються, `hooks/codex.sh` завершується з кодом `75`, skills один раз про це кажуть, і делегування вимикається на шість годин або доки ви не видалите `pasadena/codex-exhausted` у `${XDG_STATE_HOME:-~/.local/state}`.

## Перевірки

```bash
bash plugins/pasadena/skills/skills.test.sh
bash plugins/pasadena/hooks/journal.test.sh
bash plugins/pasadena/proto/server.test.sh
bash plugins/pasadena/hooks/nudge.test.sh
bash plugins/pasadena/hooks/reuse.test.sh
bash plugins/pasadena/hooks/codex.test.sh
bash plugins/pasadena/hooks/ub-tools.test.sh
bash plugins/pasadena/hooks/sync.test.sh
bash plugins/pasadena/hooks/mode.test.sh
claude plugin test plugins/pasadena
```

`bash plugins/pasadena/hooks/route.e2e.sh` перевіряє модель і effort на реальних запитах; це три платні виклики `claude -p`.

Перша перевіряє frontmatter скілів, рядки в README, атрибуцію сторонніх джерел і версії маніфестів. Друга створює тимчасові Git-репозиторії та покриває визначення гілки, контекст продовження, коміти, паузи й формат журналу. Третя перевіряє автентифікацію сервера, захист від обходу каталогу, події, опитування та зупинку. Четверта перевіряє промпти про баги й фічі, випадки мовчання та реєстрацію хука. Перевірки reuse запускають `hooks/reuse.sh` з фейковим `te` і покривають правило, підказку, карту й фільтр субагентів, таймаут, випадки мовчання та реєстрацію хука. Перевірки Codex запускають `hooks/codex.sh` з фейковим `codex` і покривають доступність, прапорці кожної підкоманди, лог сесії, зупинку за простоєм і маркер вичерпаного ліміту. Перевірки ub-tools запускають `hooks/ub-tools.sh` з фейковими інструментами й покривають пороги, абсолютні шляхи, тимчасовий корінь, кількість неперевірених файлів для кожної мови codemaster, попередження про gitignore, команду тестів, випадки недоступності та встановлення зафіксованих комітів. Перевірки sync створюють bare-remote з linked worktree і покривають fast-forward до trunk і до upstream, брудне дерево й розбіжність, вибір trunk, випадки мовчання та реєстрацію хука.

Специфікації та плани кожної зміни лежать у [docs/sdd/specs](docs/sdd/specs) і [docs/sdd/plans](docs/sdd/plans).

## Ліцензія

Pasadena ліцензований під MIT. Модифіковані частини `proto/server.cjs` і `proto/frame.css` походять з obra/superpowers; дивіться [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
