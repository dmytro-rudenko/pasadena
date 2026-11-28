# npm-інсталятор `pasadena` для кількох платформ — design

**Date:** 2026-11-28
**Status:** agreed

## 1. Problem

Pasadena зараз встановлюється тільки як плагін Claude Code: через marketplace
або через полегшену версію для каталогу (`directory/pasadena/`, PR #64). Codex,
OpenCode, Gemini CLI і Cursor отримати її не можуть, хоч формат `SKILL.md` вони
вже читають.

Стандартний `npx skills add <owner/repo> -a <agent>` (vercel-labs) ставить на
~40 агентів лише теки `SKILL.md`. Хуків, команд і скриптів він не ставить.
Тому без хуків на іншій платформі не працюють журнал, зведення на старті сесії,
nudge та reuse. Крім того, скіли там ламаються:

- скіли викликають одне одного як `pasadena:<name>` (34 рядки у `skills/`), а
  `npx skills` ставить їх під голими іменами `amy`, `raj` тощо;
- 15 записів `allowed-tools` містять `${CLAUDE_PLUGIN_ROOT}/hooks/…`, а поза
  плагіном цієї змінної немає.

## 2. Constraint that shapes the solution

Скіли ставить `npx skills` (рішення користувача). Наш CLI сам запускає
`npx skills add`, а ставить лише те, чого `npx skills` не вміє: хуки, команди
й скрипти. Звідси випливає, що текст
скілів має працювати **без змін** і в плагіні Claude, і після `npx skills` на
будь-якій платформі. Переписувати скіли під час встановлення не можна, бо їх
ставимо не ми.

Що встановлено перевіркою в контейнері (встановлені пакети, їхні схеми й
документація, що йде в пакеті; офіційні сайти недоступні, бо створення
середовища з доступом до них користувач відхилив):

| Платформа | Конфіг хуків | Події (наша → їхня) | Контекст | Команди | Офлайн-перевірка |
|---|---|---|---|---|---|
| Claude Code | `settings.json` → `hooks` | 1:1 | `hookSpecificOutput.additionalContext` | `commands/*.md` | — |
| Codex 0.172.0 | `config.toml` → `[[hooks.<Event>]]` / `[[hooks.<Event>.hooks]]` (`type`, `command`, `timeout`) | SessionStart, UserPromptSubmit, PostToolUse, SessionEnd; StopFailure → немає; SubagentStart → SubagentStart | те саме, `hookEventName` обов'язковий, `additionalProperties:false` | немає (custom prompts не знайдено) | `HOME=<tmp> codex doctor --json` → `checks."config.load".status == "ok"` |
| Gemini CLI 0.71.1 | `settings.json` → `hooks.<Event>[{matcher,hooks:[{name,type:"command",command,timeout(ms)}]}]` | SessionStart; UserPromptSubmit → BeforeAgent; PostToolUse → AfterTool; SessionEnd; StopFailure → немає; SubagentStart → немає | `hookSpecificOutput.additionalContext`; stdout лише JSON | `commands/*.toml`: `description`, `prompt`, `{{args}}` | немає |
| OpenCode 1.19.6 | JS-плагін `plugin/*.js` (глобально в `$XDG_CONFIG_HOME/opencode`, у проєкті `.opencode/`), підхоплюється без запису в конфігу | `event` `session.created`; хук `chat.message`; хук `tool.execute.after`; `event` `session.idle` | хук `experimental.chat.system.transform` (`output.system.push`) | `command/*.md` з frontmatter `description` і `$ARGUMENTS` | `HOME=<tmp> XDG_CONFIG_HOME=<tmp>/.config opencode debug config` (виконує плагін) |
| Cursor | **не підтверджено**: `~/.cursor/hooks.json` `{"version":1,"hooks":{"sessionStart":[{"command"}],"afterShellExecution":[…],"stop":[…]}}` | sessionStart, afterShellExecution, stop | не підтверджено | `.cursor/commands/*.md`, не підтверджено | CLI недоступний |

Вхід на stdin у Codex і Gemini має ті самі поля, що й у Claude: `cwd`,
`prompt`, `source`, `tool_name` і `tool_input`. Скрипти `hooks/*.sh` уже
друкують `{"hookSpecificOutput":{"hookEventName":…,"additionalContext":…}}`.
Цей формат приймають Codex і Gemini, тож логіку скриптів міняти не треба. Для
Gemini змінюється лише значення `hookEventName`.

Обмеження середовища: не стосується, важкої збірки немає.

## 3. Solution

### 3.1 Зміни в спільних скілах (`skills/`, `.claude/commands/`)

1. Кожне посилання `pasadena:<name>` у тексті тіла стає «скіл `<name>`
   (`pasadena:<name>` у плагіні Claude)» при першій згадці в розділі. Далі в
   тому самому розділі лишається просто `<name>`. У frontmatter `allowed-tools`
   записи `Skill(pasadena:<name>)` не змінюються, бо вони діють лише в плагіні.
2. Текст «beside `journal.sh`» / «`${CLAUDE_PLUGIN_ROOT}/hooks/…`» у тілі
   скілів замінюється на «шлях зі зведення на старті сесії (рядок `Plugin
   scripts live beside …`)». Записи `Bash(bash ${CLAUDE_PLUGIN_ROOT}/hooks/…)`
   у frontmatter лишаються: поза плагіном вони просто нічого не схвалюють
   заздалегідь.
3. `skills/skills.test.sh` перевіряє пункт 1: жодного `pasadena:<name>` у тілі
   без поруч голого імені `<name>`.

### 3.2 Зміни в скриптах `hooks/*.sh`

1. Нова змінна середовища `PASADENA_PLATFORM`: `claude` (за замовчуванням),
   `codex`, `gemini`, `opencode` або `cursor`.
2. Новий спільний `hooks/emit.sh` з функцією `pasadena_emit <claude-event>
   <ctx>`. Вона друкує JSON для поточної платформи:
   - `claude` і `codex` — як зараз;
   - `gemini` — з `hookEventName`, перейменованим за таблицею §2
     (`UserPromptSubmit` → `BeforeAgent`, `PostToolUse` → `AfterTool`);
   - `opencode` — те саме, що для `claude` (плагін сам розбирає JSON);
   - `cursor` — `{"additional_context": <ctx>}` (не підтверджено).

   `journal.sh` друкує рядок про Codex (`codex_line`) лише при
   `PASADENA_PLATFORM=claude` (моє рішення: делегувати Codex з самого Codex не
   має сенсу, а на інших платформах цю гілку не перевірено).

   Чотири місця з `jq -n … hookSpecificOutput` (`journal.sh:120`,
   `nudge.sh:33`, `reuse.sh:31`, `sync.sh:47`) переходять на
   `pasadena_emit`.
3. `journal.sh commit` (PostToolUse) спрацьовує лише на shell-команди. Імена
   shell-інструментів: `Bash` (claude, codex), `run_shell_command` (gemini),
   `bash` (opencode), будь-яке (cursor `afterShellExecution`).
4. Скрипти не залежать від `CLAUDE_PLUGIN_ROOT`: його значення за
   замовчуванням (`$(dirname "$0")/..`) уже вказує на встановлену теку.

### 3.3 Пакет `packages/cli/`

```
packages/cli/
  package.json          name "pasadena", bin {"pasadena":"dist/cli.js"}, engines node>=18, type module
  tsconfig.json         target ES2022, module NodeNext, outDir dist, strict
  src/cli.ts            точка входу: args → command
  src/args.ts           parseArgs (node:util) → Command
  src/paths.ts          resolvePaths(platform, scope, env) → Paths (чиста функція)
  src/adapters/{claude,codex,gemini,opencode,cursor}.ts
  src/adapters/types.ts Adapter = { name; render(existing, ctx) → Files; remove(existing) → Files }
  src/fsops.ts          readOptional, writeAtomic, mergeJson, mergeToml (мінімальний серіалізатор для [[hooks.*]])
  src/manifest.ts       ~/.local/share/pasadena/manifest.json: що й куди встановлено
  test/*.test.ts        node:test через tsx або після tsc
  assets/               при збірці копіюються ../../hooks/*.sh і ../../proto/* (крім *.test.sh)
                        та ../../.claude/commands/{bazinga,issue}.md
```

Runtime-залежностей немає; на етапі розробки потрібні `typescript`, `tsx` і
`@types/node`.

### 3.4 Що встановлюється

- **Скрипти:** `<data>/pasadena/<version>/hooks/*.sh` і
  `<data>/pasadena/<version>/proto/*`, де `<data>` — `$XDG_DATA_HOME` або
  `~/.local/share`. Розкладка така сама, як корінь плагіна, тож
  `CLAUDE_PLUGIN_ROOT` за замовчуванням (`$(dirname "$0")/..`) і шляхи `penny`
  (`proto/start.sh`) працюють без змін. Скрипти спільні для всіх платформ.
  Новий `install` записує нову версію і видаляє теку попередньої версії з
  manifest, якщо вона вже не згадується в жодному конфігу з manifest (моє
  рішення).
- **Скіли:** `install` запускає
  `npx --yes skills add dmytro-rudenko/pasadena#v<version> -a <agent-id> [-g]`
  (з `-g` для глобального встановлення, без нього для `--project`), один раз
  на всі вибрані платформи, з кількома `-a`. Відповідність ідентифікаторів:
  claude → `claude-code`, codex → `codex`, gemini → `gemini-cli`, opencode →
  `opencode`, cursor → `cursor`. Синтаксис `#v<version>` для прив'язки до тегу
  не підтверджено: якщо `skills add` його не приймає, береться
  `dmytro-rudenko/pasadena` без ref, і вивід про це попереджає. `--no-skills`
  пропускає цей крок. Якщо `npx skills` завершився з ненульовим кодом,
  `install` усе одно ставить хуки, друкує помилку й команду для ручного
  запуску і завершується з кодом 1. Запуск процесу абстраговано (`runner`),
  щоб тести не ходили в мережу.
- **Плагін Claude вже встановлено:** якщо в
  `~/.claude/plugins/installed_plugins.json` є `pasadena@…`, то
  `install --platform claude` пропускає хуки й команди з попередженням
  `pasadena plugin already installed; hooks would run twice` (моє рішення).
  `--force` ставить усе одно.
- **Хуки:** кожен запис має команду
  `PASADENA_PLATFORM=<p> bash "<data>/pasadena/<version>/hooks/<script>" <args>`
  і маркер `pasadena` (ключ `name` для gemini, коментар `# pasadena` для
  TOML у codex, `statusMessage:"pasadena"` у claude, поле `"pasadena":true`
  для cursor). За маркером `uninstall` знаходить свої записи.
- **Відповідність подій** — таблиця §2. Подій, яких платформа не має, адаптер
  не пише.
- **Відповідність подій для OpenCode і Cursor** (моє рішення: `session.idle`
  і `stop` спрацьовують щоходу, а не в кінці сесії, тож на `session-end` їх не
  мапимо):
  - OpenCode: `session.created` → `journal.sh session-start`, `reuse.sh
    session-start`, `sync.sh session-start` з `{"source":"startup","cwd":
    <directory>}`; `chat.message` → `nudge.sh` з `{"prompt":<текст>,"cwd":…}`;
    `tool.execute.after` з `tool == "bash"` → `journal.sh commit`;
    `session.deleted` → `journal.sh session-end exit`.
  - Cursor: `sessionStart` → session-start; `afterShellExecution` →
    `journal.sh commit`; `stop` → не мапиться.
  - Codex і Gemini: `SessionEnd` → `journal.sh session-end exit`.
- **Команди:** лише `bazinga` і `issue` (`codex-mode` лишається тільки в
  плагіні Claude, бо він керує `codex.sh` через `${CLAUDE_PLUGIN_ROOT}`). Для
  claude, opencode і cursor — як `.md`
  (для opencode `$0` стає `$1`); для gemini — як `.toml` (`$ARGUMENTS` і `$0`
  стають `{{args}}`); для codex — пропускаються з повідомленням.
- **OpenCode:** генерується файл `plugin/pasadena.js`. Він на кожну подію
  запускає скрипт через `Bun.spawn` / `$`, передає на stdin JSON у форматі
  Claude і додає отриманий `additionalContext` до наступного
  `experimental.chat.system.transform`.

### 3.5 Public interface

```
npx pasadena install   --platform <p>[,<p>...] [--project] [--dry-run]
npx pasadena uninstall --platform <p>[,<p>...] [--project]
npx pasadena status
```

- `<p>` ∈ `claude codex gemini opencode cursor`, з псевдонімами
  `claude-code` і `gemini-cli` (як у `npx skills`). Значення `all` означає
  всі п'ять. Формулювання користувача — «вибір платформи: claude code/codex/
  opencode та інші». Альтернативне прочитання — інтерактивний вибір без
  прапорця. Рішення: без `--platform` CLI питає інтерактивно, якщо stdin є
  TTY: нумерований список через `node:readline`, без попереднього вибору,
  вибір через номери через кому. Інакше завершується з кодом 2 і
  повідомленням `--platform is required`.
- `--project` пише в `.codex/`, `.gemini/`, `.opencode/`, `.cursor/`
  поточної теки, а для claude — у `.claude/settings.local.json` (не в
  `settings.json`: команди містять абсолютний шлях до `<data>`, і він не має
  потрапити в спільний репозиторій). Команди claude пишуться в
  `.claude/commands/`. Скрипти все одно кладуться в `<data>`. Після
  встановлення CLI друкує, які з цих файлів містять машинно-специфічні шляхи.
- `--no-skills` пропускає `npx skills add`. `--force` див. «Плагін Claude вже
  встановлено».
- `--dry-run` друкує рядки `would create <path>` / `would modify <path>` і
  для кожного зміненого конфігу — лише записи Pasadena, які буде додано,
  нічого не записуючи і не запускаючи `npx skills`.
- Вивід `install` — блок на платформу: `✓ <p>`, а під ним по рядку на кожен
  записаний шлях (`  hooks    <path>`, `  commands <path>`, `  plugin   <path>`).
  Наприкінці рядок про скіли (`✓ skills: <agent-ids>` або помилка) і
  нагадування:
  - для codex і gemini: «схваліть хуки через `/hooks`»;
  - для cursor: «experimental: формат не перевірено»;
  - для `--no-skills`: точна команда `npx skills add …` для ручного запуску.
- Коди виходу: `0` — успіх, `1` — помилка запису або розбору чужого конфігу
  (файл лишається без змін), `2` — неправильні аргументи.
- Повторний `install` нічого не дублює. `uninstall` прибирає лише записи з
  маркером і файли з manifest. Скіли `uninstall` не прибирає: друкує
  `npx skills remove …` для ручного запуску.
- `status` читає manifest і для кожного запису перевіряє, що файл і маркер
  на місці. Друкує `<p> <global|project:<dir>> <version> ok|missing <path>`.
  Прапорців немає.
- Manifest: `<data>/pasadena/manifest.json` (той самий `<data>`, що для
  скриптів), масив записів `{platform, scope, projectDir|null, version,
  files:[path], configs:[path]}`. `uninstall --project` вибирає записи з
  `projectDir` поточної теки.

## 4. Out of scope

- Публікація в npm: `npm publish` робить користувач. Перед публікацією версії `X` на GitHub має бути тег `vX`, бо на нього посилається `npx skills add …#vX`; README пакета описує цей порядок.
- Власне встановлення скілів: їх ставить `npx skills`, наш CLI лише
  запускає його.
- Окремий вибір «лише хуки» чи «лише команди»: обидва ставляться разом.
- Windows (шляхи й `bash`).
- Платформи поза п'ятьма названими.
- Зміни полегшеного плагіна `directory/pasadena/`: його синхронізує
  `tools/check-lean.sh` після злиття PR #64 (окрема задача).
- Автоматичне оновлення: це той самий `install` з новою версією.

## 5. Trade-offs accepted

- **Cursor експериментальний:** формат узято з результатів пошуку, і він може
  не збігтися з дійсністю. Позначено в виводі й README.
- **Codex:** без команд `/bazinga` і `/issue`.
- **Gemini:** без SubagentStart і StopFailure, тому журнал не отримує
  `reuse`-підказок для субагентів і позначок збою.
- **Правки CLI:** CLI змінює чужі конфіги (`settings.json`, `config.toml`).
  Захист — злиття з маркером, атомарний запис і `--dry-run`.
- **Скіли в плагіні Claude:** вони стають трохи багатослівнішими через
  подвійні імена.

## 6. Verification

1. `npm --prefix packages/cli test` — усі тести `node:test` зелені, по
   меншій мірі:
   - `paths`: для кожної платформи × `global`/`--project` при `HOME=/h`,
     `XDG_DATA_HOME` заданому й не заданому;
   - кожен адаптер: `render` на порожньому конфігу, на конфігу з чужими хуками
     (лишаються без змін), повторний `render` (ідемпотентність), `remove`
     (лишаються лише чужі записи);
   - `install` викликає runner рівно з
     `npx --yes skills add dmytro-rudenko/pasadena#v<version> -a claude-code -a codex -a gemini-cli -a opencode -a cursor -g`
     для `--platform all`; без `-g` для `--project`; не викликає з
     `--no-skills` і `--dry-run`; при коді 1 від runner хуки все одно
     встановлено, а вихід 1;
   - плагін Claude у фікстурі `installed_plugins.json` → хуки claude не
     пишуться без `--force`;
   - CLI end-to-end на тимчасовому `HOME` з `--no-skills`: `install --platform all`, потім
     `status`, повторний `install`, `uninstall --platform all`. Після цього в
     тимчасовому `HOME` немає файлів Pasadena, а чужі записи збережено.
2. `bash hooks/journal.test.sh`, `bash hooks/nudge.test.sh`,
   `bash hooks/reuse.test.sh`, `bash hooks/sync.test.sh` — зелені, з
   новими випадками для `PASADENA_PLATFORM=codex|gemini|cursor`.
3. `bash skills/skills.test.sh` — зелений, разом з перевіркою §3.1.3.
4. Codex: `npx pasadena install --platform codex` у тимчасовому `HOME`, потім
   `codex doctor --json` → `checks."config.load".status` дорівнює `"ok"`.
5. OpenCode: `install --platform opencode` у тимчасовому `HOME`, потім
   `opencode debug config` показує `plugin_origins` з `pasadena.js` і команди
   `bazinga` та `issue`.
6. Gemini: згенерований `settings.json` відповідає схемі з документації пакета
   (`hooks.<Event>[].hooks[].type == "command"`, `timeout` — ціле в мс).
7. `npm --prefix packages/cli pack --dry-run` — tarball містить `dist/`,
   `assets/hooks/*.sh` і `assets/proto/*` (без `*.test.sh`),
   `assets/commands/{bazinga,issue}.md`, `README.md`, і нічого з `test/` чи
   `src/`.
8. Останнім кроком: `git status --porcelain` після всіх перевірок показує
   лише зміни, які мали бути закомічені (жодних `dist/`, `node_modules/`,
   `*.tgz` у робочому дереві поза `.gitignore`).
