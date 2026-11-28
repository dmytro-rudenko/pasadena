# Полегшений плагін для каталогу — design

**Date:** 2026-11-28
**Status:** agreed

## 1. Problem

Версію v0.31.1 (`9b24dd5`), подану до каталогу плагінів Claude, автоматична
перевірка відхилила з позначкою «Directory policy failed». Для організації без
статусу Verified блокують знахідки:

| Знахідка | Що спричиняє в репозиторії |
|---|---|
| `LOCAL_CODE_HOOK_COMMAND` | `hooks/claude-hooks.json`: 8 хуків типу `command` (SessionStart, SubagentStart, UserPromptSubmit, PostToolUse, SessionEnd×2, StopFailure); `plugin.json` → `"hooks"` |
| `LOCAL_CODE_TOOL_GRANT` | `allowed-tools` у 10 `SKILL.md` і в `.claude/commands/{codex-mode,issue}.md` містять `Skill(...)`, `Edit(...)`, `Bash(...)`, `Agent`, `TodoWrite`, `AskUserQuestion`, `mcp__*`, `EnterPlanMode` тощо |
| `LOCAL_CODE_FILE_TYPE` | 13 `.sh` у `hooks/` і `skills/skills.test.sh`; `proto/*.{js,cjs,css,sh}`; тека `.claude/commands` |
| `MCP_FORWARDS_CREDENTIAL_ENV` | `plugin.json`, `hooks/ub-tools.sh`, `hooks/ub-tools.test.sh`, `proto/server.cjs`, `docs/sdd/plans/2026-11-13-ub-mode-quality-gates.md`; `$PWD` у `docs/sdd/plans/2026-10-21-testing-skills.md` |
| `LOCAL_CODE_NOT_READ`, `AUTO_REFUSED` | випливають з попередніх |

Наслідок: плагін не публікується в каталозі, хоч безпекове сканування пройдено.

## 2. Constraint that shapes the solution

Для організації без статусу Verified каталог приймає лише Markdown, текст,
JSON, YAML і зображення. Він не приймає хуків, скриптів чи `allowed-tools` поза
`Read`, `Grep`, `Glob`, `LS`. Також не можна посилатися на скрипт, що завантажує
код, або показувати команду встановлення. Повний плагін тримається саме на хуках
і скриптах: журнал, Codex, сервер прототипів.

Очевидна альтернатива — вирізати все з кореневого плагіна. Її відкинуто: тоді
користувачі, що ставлять плагін з GitHub через `marketplace.json`, втратили б
усі автоматичні функції. Тому полегшений плагін живе **окремою текою**. Саме цю
теку подаємо до каталогу; за підказкою самої перевірки: «put the plugin in a
subfolder and submit that folder».

Встановлення через npx (задача B) теж відкинуто для цієї версії: команда
встановлення в поданій теці сама по собі дає `AUTO_REFUSED`.

Обмеження середовища: не стосується, нічого не збирається.

## 3. Solution

### 3.1 Структура

Кореневий плагін (`.claude-plugin/`, `hooks/`, `proto/`, `skills/`,
`.claude/commands/`, `marketplace.json`) **не змінюється**.

Нова тека — весь полегшений плагін:

```
directory/pasadena/
  .claude-plugin/plugin.json
  .claude-plugin/icon.png                 копія кореневого
  skills/pasadena/SKILL.md
  skills/sheldon/SKILL.md
  skills/sheldon/builder-check-prompt.md
  skills/penny/SKILL.md
  skills/leonard/SKILL.md
  skills/wolowitz/SKILL.md
  skills/wolowitz/implementer-prompt.md
  skills/wolowitz/reviewer-prompt.md
  skills/wolowitz/test-writer-prompt.md
  skills/wolowitz/references/finish.md
  skills/wolowitz/references/grouped-review.md
  skills/wolowitz/references/make-it-right.md
  skills/wolowitz/references/two-dispatch.md
  skills/amy/SKILL.md
  skills/leslie/SKILL.md
  skills/bernie/SKILL.md
  skills/stuart/SKILL.md
  skills/raj/SKILL.md
  skills/journal/SKILL.md
  commands/bazinga.md
  commands/issue.md
  README.md
  LICENSE
  PRIVACY.md
  THIRD_PARTY_NOTICES.md
```

Не копіюються: `hooks/`, `proto/`, `skills/skills.test.sh`, `docs/`,
`skills/wolowitz/implementer-prompt-codex.md`,
`skills/wolowitz/references/codex-tasks.md`, `.claude/commands/codex-mode.md`.

### 3.2 `directory/pasadena/.claude-plugin/plugin.json`

Поля кореневого `plugin.json`, крім таких змін:

- без `"hooks"` і без `"commands"`: Claude Code сам бере `commands/` і
  `skills/` з кореня плагіна;
- `"version": "0.32.0"`;
- `"name": "pasadena"`: скіли лишаються `pasadena:*`. Користувач ставить або
  повний плагін, або полегшений;
- `description` без згадок хуків, Codex і сервера;
- `keywords` без `"hooks"` і `"worktree"`;
- `privacyPolicyUrl` →
  `https://github.com/dmytro-rudenko/pasadena/blob/main/directory/pasadena/PRIVACY.md`,
  `termsOfServiceUrl` → `…/blob/main/directory/pasadena/LICENSE`
  (моє рішення: політика має описувати саме полегшений плагін);
- жодних змінних середовища.

### 3.3 Правила переписування скілів

Кожен файл із 3.1 — копія кореневого з такими змінами:

1. **Frontmatter.** `allowed-tools` або видаляється, або містить лише
   `Read`, `Grep`, `Glob`, `LS` без шляхів. Блоки `disallowed-tools`
   лишаються: вони звужують права, а не розширюють. `name`, `description`,
   `model`, `effort` не змінюються.
2. **Скрипти.** Жодних `journal.sh`, `codex.sh`, `ub-tools`, `proto/`,
   `start.sh`, `stop.sh`, `${CLAUDE_PLUGIN_ROOT}`, `$PWD`, `$HOME`. Кожна
   згадка замінюється дією, яку Claude виконує звичайними інструментами, або
   видаляється разом із гілкою, що від неї залежить.
3. **Codex.** Розділ «Codex mode» у `sheldon`, гілки
   `Codex: available` / `codex.sh explore` / `codex.sh mode` у `sheldon`,
   `leonard`, `leslie`, `amy`, `wolowitz`, поле `codex-mode` журналу та
   посилання на `implementer-prompt-codex.md` і `codex-tasks.md`
   видаляються. Читання коду завжди виконує Claude.
3a. **`ub-tools`.** Кроки з `ub-tools.sh dryer|crapper|mutator|install` у
   `amy` (рядок «Duplication is measured…»), `leonard` («Reuse what is
   already duplicated»), `wolowitz`, `references/two-dispatch.md` (пункт
   «the mutation check») видаляються. `references/make-it-right.md`
   переписується коротко: пошук дублікатів через Grep у змінених файлах і
   одна хвиля рефакторингу через `pasadena:amy`; крок Finish у `wolowitz`
   далі посилається на нього. Замість `dryer` лишається одне речення: знайти дублікати
   через Grep за назвою й роллю коду. Метрики crapper і мутаційне
   тестування в полегшеному плагіні не виконуються.
3b. **`bernie`.** `npx playwright test <file>` замінюється на «команду e2e,
   яку проєкт уже має (скрипт у його конфігурації або документації)»,
   слово `npx` не вживається (моє рішення: перевірка каталогу трактує
   npx-команди як можливе встановлення).
4. **Журнал (`raj`, `journal`).** Формат файлу
   `.pasadena/journal/<branch>.md` той самий: frontmatter `branch`, `spec`,
   `plan`, `status`, `started` і заголовки `## Goal`, `## Now`, `## Timeline`.
   Різниця з повним плагіном:
   - рядки timeline Claude додає сам через Edit наприкінці файлу, під
     заголовком `### YYYY-MM-DD` (створює його, якщо дати ще немає), у
     форматі `- ✎ <текст>` — **без часу** (моє рішення: годинника в Claude
     немає, а `date` через Bash означав би запит дозволу на кожен запис).
     Повний плагін читає такі рядки без проблем: його хуки шукають лише
     заголовки;
   - фраз про те, що хуки пишуть старт, коміти, паузу, `↳`-копію чи digest,
     немає;
   - «Resume» означає: прочитати журнал (`## Now` і frontmatter) і
     `git log --since=<дата останнього заголовка ### YYYY-MM-DD>`;
   - `## Now` оновлюється на межах фаз і перед кожною свідомою зупинкою:
     автоматичного запасного запису немає.
5. **`penny`.** Шляхи як у повному скілі:
   `docs/sdd/proto/<slug>/variants/<x>/index.html` (літери, копії на зразок
   `c2`), `screens/<name>.html`, `shared/`. Шлях за замовчуванням теж як
   у повному скілі: публікація варіантів через `Artifact` і `artifact-design`,
   а якщо їх немає — користувач відкриває файли сам або Claude відкриває їх
   через Playwright/Chrome. Видаляються: розділ «Start the server», посилання
   на `/_sdd/frame.css` і його класи, події кліків. Екрани вибору мають
   власний інлайн-CSS, а вибір користувач називає в чаті. `decision.md` і
   ворота прототипу в `sheldon` лишаються.
6. **Підказки замість хуків.**
   - `sheldon` (розділ «Present the design») і `wolowitz` (підказка
     імплементатору): абзац «перш ніж створити компонент, хелпер, layout чи
     сторінку — знайди найближчий наявний, прочитай і розшир його; новий код
     лише якщо нічого не підходить, і скажи, що перевірено».
   - `pasadena` (заміна хука `nudge.sh`): якщо запит схожий на баг або
     червону перевірку — спершу `pasadena:leslie`; якщо на нову поведінку —
     спершу `pasadena:amy` (тест перед кодом). Описи `leslie` і `amy` уже
     покривають ці слова, тож `description` не змінюється.
7. **Команди.** `commands/bazinga.md` — копія без змін. `commands/issue.md`
   — без `allowed-tools`; текст кроків той самий (команда `gh issue view`
   описує дію Claude, а не встановлення).
8. **`PRIVACY.md`** — переписаний під полегшений плагін: лише скіли,
   жодних хуків, сервера, Codex-логу; дані — лише файли журналу, специфікацій
   і прототипів у проєкті користувача. **`THIRD_PARTY_NOTICES.md`** — лише
   записи про запозичений текст скілів (obra/superpowers тощо); розділ про
   `ub-tools` видаляється. **`LICENSE`** — копія без змін: політика дозволяє
   ліцензію як UTF-8 текст.
9. **`README.md`** у полегшеній теці: що це за плагін, перелік скілів і
   абзац «Відмінності від повного плагіна» (див. розділ 5). Без команд
   встановлення: лише посилання на репозиторій.

### 3.4 Перевірка дрейфу: `tools/check-lean.sh`

Скрипт у корені репозиторію, поза поданою текою. Bash, без залежностей,
крім `git`, `grep`, `find` і `file`.

Виклик: `tools/check-lean.sh [lean-dir]`. Без аргументу перевіряє
`directory/pasadena`; корінь повного плагіна визначає за розташуванням
скрипта (`<script dir>/..`). Шляхи у виводі — відносно кореня репозиторію.
Він завершується з кодом `1` і друкує `шлях: причину` для кожного порушення,
інакше дає `0`. Порушення:

1. файл у `directory/pasadena/` з розширенням поза `.md`, `.json`, `.yaml`,
   `.yml`, `.txt`, `.png`, `.jpg`, `.jpeg`, `.gif`, `.webp`, `.ico` (крім
   `LICENSE`, який політика дозволяє як UTF-8 текст);
2. текстовий файл, що починається з `#!`, не UTF-8 чи містить NUL;
3. імена `CLAUDE.md`, `AGENTS.md`, `CLAUDE.local.md` (без урахування
   регістру), `hooks.json`, `.mcp.json`, `.lsp.json`, `monitors.json`,
   `package.json`, `package-lock.json`, теки `node_modules`, `.claude`;
4. у `.claude-plugin/` будь-що, крім `plugin.json` і зображень;
5. `plugin.json` має ключ `hooks`, `mcpServers`, `lspServers` або
   `commands` зі шляхом у `.claude/`;
6. у будь-якому `allowed-tools` (YAML-список або рядок) значення поза
   `Read`, `Grep`, `Glob`, `LS`;
7. у тексті є `journal.sh`, `codex.sh`, `ub-tools`, `CLAUDE_PLUGIN_ROOT`,
   `$PWD`, `$HOME`, `npx `, `npm install`, `curl `, `wget `;
8. набір тек у `directory/pasadena/skills/` не збігається з набором у
   `skills/` кореня;
9. посилання `pasadena:<name>` на скіл, якого немає в
   `directory/pasadena/skills/`;
10. поля frontmatter `name`, `description`, `model`, `effort` у
    `SKILL.md` відрізняються від кореневого;
11. файл зі списку дослівних копій відрізняється від кореневого:
    `commands/bazinga.md`, `.claude-plugin/icon.png`, `LICENSE`,
    `skills/wolowitz/{implementer,reviewer,test-writer}-prompt.md`,
    `skills/sheldon/builder-check-prompt.md`.

Тести скрипта: `tools/check-lean.test.sh` створює тимчасову копію
полегшеної теки, вносить по одному порушенню з кожного пункту 1–11 і
перевіряє, що скрипт його ловить. Без порушень скрипт дає `0`.

## 4. Out of scope

- Будь-які зміни повного плагіна в корені, зокрема `marketplace.json`.
- Задача B: npm-пакет із CLI `npx pasadena install --platform …` для
  Claude Code, Codex, OpenCode тощо. Це окремий цикл shaping.
- Отримання статусу Verified або апеляція.
- Зміни логіки скілів поза правилами 3.3.
- Автоматична генерація полегшеної копії з повної.
- CI-workflow для `tools/check-lean.sh`: його запускають вручну перед
  подачею (моє рішення; додати в CI можна окремо).

## 5. Trade-offs accepted

- **Журнал без автоматики.** Немає digest на старті, запису комітів, мітки
  паузи, `↳`-копії при зупинці. Якщо Claude забуде оновити `## Now`,
  наступна сесія стартує зі старого стану. Компроміс прийнятий, бо інакше
  немає публікації в каталозі.
- **Без Codex, `ub-tools` і живого сервера прототипів.** Уся робота з
  читання коду лягає на Claude; дублікати шукають Grep-ом, а не виміряним
  `dryer`; немає crapper і мутаційного тестування; прототипи без гарячого
  перезавантаження.
- **Більше запитів на дозвіл.** Жоден інструмент поза Read/Grep/Glob/LS не
  схвалено заздалегідь.
- **Дві копії скілів.** Правка скіла робиться двічі. Перевірка дрейфу ловить
  лише структурні розбіжності (набір скілів, заборонений вміст), а не
  смислові.

## 6. Verification

1. `bash tools/check-lean.test.sh` завершується з кодом `0`.
2. `bash tools/check-lean.sh` завершується з кодом `0`.
3. `claude plugin validate directory/pasadena` не показує помилок.
4. Кореневий плагін не змінено: `git diff main -- .claude-plugin hooks proto skills .claude`
   порожній.
5. Вручну, після злиття: нова подача з того самого репозиторію, тека
   `directory/pasadena`, гілка `main` — у валідаторі каталогу немає жодної
   знахідки `LOCAL_CODE_*`, `MCP_FORWARDS_CREDENTIAL_ENV` чи `AUTO_REFUSED`.
6. Останнім кроком: у `directory/pasadena/` немає файлів поза переліком 3.1
   (`find directory/pasadena -type f | sort` збігається з ним).
