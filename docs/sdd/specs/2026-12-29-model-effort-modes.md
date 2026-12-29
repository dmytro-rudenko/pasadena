# Режими model і effort для skills: design

**Date:** 2026-12-29
**Status:** agreed

## 1. Problem

Матриця `model`/`effort` у skills підбиралась під Opus 5.5 і Sonnet 5.5. Зараз `opus` і
`sonnet` резолвляться в 5.6, а рівні effort між поколіннями не еквівалентні.

| Бенчмарк (бал, $ за задачу) | Opus 5.6 low | Opus 5.6 medium | Sonnet 5.6 xhigh | Opus 5.5 max |
|---|---|---|---|---|
| AA Intelligence Index v5.1 | 59, 1.69 | 59, 1.91 | 57, 3.11 | 55, 12.22 |
| FrontierCode 2.0 | 56.2%, 1.28 | 56.0%, 1.35 | 52.1%, 1.61 | 47.3%, 12.87 |

Отже всі рядки `sonnet`/`xhigh` дорожчі й слабші за `opus`/`low`. Джерела:
[пост Anthropic](https://www.anthropic.com/claude-opus-5-6-and-sonnet-5-6),
[Artificial Analysis](https://artificialanalysis.ai/articles/claude-opus-5-6-and-sonnet-5-6),
[зведення по effort](https://chotaai.com/en/insights/claude-opus-sonnet-5-6-effort.html)
(стороннє; `medium` і `max` збігаються з постом Anthropic).

Друга проблема: `model` у frontmatter діє лише коли користувач сам набирає `/skill`. Коли
skill викликає Claude, модель сесії не змінюється (`effort` змінюється). У транскриптах за
тиждень жоден із 7 викликів через Skill tool не перемкнув модель, а після
`/pasadena:pasadena` (`sonnet`) весь хід, включно з `sheldon`, ішов на Sonnet.

## 2. Constraint that shapes the solution

Frontmatter статичний, тому перемикати режим під час роботи він не може. Це може mod:
подія `turn.step` дозволяє підмінити `model` і `effort` окремого запиту.

Одноразовий прототип (Claude Code 2.1.358, `claude -p`, debug log) показав:

- `skill.prompt` спрацьовує і для набраного `/skill`, і для виклику через Skill tool;
- `tool.call` інструмента `Skill` у субагента має `agentId`;
- підмінені `model` і `effort` доходять до API (`sonnet`/`high` → `opus`/`low`);
- `$` можна передавати лише у функції верхнього рівня файлу, інакше mod не проходить
  `claude plugin validate`;
- підміна самого `effort` без зміни моделі теж доходить (`opus`/`high` → `opus`/`low`);
- `effort` у транскрипті сесії не є доказом: фактичний рівень видно в debug log
  (`API REQUEST DETAIL`, `output_config.effort`);
- інший mod, що переписує `effort` у `turn.step`, може перемогти: у прототипі так зробив
  `autoeffort`.

За типами mods API, `prompt.submit` має `origin.kind`, і `task-notification` відрізняє
сповіщення фонової задачі від повідомлення користувача. Прототип цього не перевіряв.

## 3. Solution

### 3.1. Режими

Два незалежні глобальні режими, кожен `auto` або `inherit`, типово `auto`.

- `auto`: значення обирає Pasadena за матрицею.
- `inherit`: Pasadena не задає це значення, лишається значення сесії.

Зберігаються в `${XDG_STATE_HOME:-$HOME/.local/state}/pasadena/model-mode` і
`.../effort-mode`. Відсутній файл або інший вміст означає `auto`.

Скрипт `plugins/pasadena/hooks/mode.sh`: `get <model|effort>`,
`set <model|effort> <auto|inherit>`; неправильні аргументи дають exit 2.

### 3.2. Frontmatter

З усіх 11 `plugins/pasadena/skills/*/SKILL.md` і з усіх 11
`directory/pasadena/skills/*/SKILL.md` прибираються рядки `model:` і `effort:`.

### 3.3. Mod `plugins/pasadena/hooks/route.ts`

Що робить: у головній сесії підставляє `model` і `effort` активного skill. Залежить від
`mode.sh`-файлів режимів. Підключається полем `"modules": ["./route.ts"]` у
`hooks/claude-hooks.json`. Якщо mod не вантажиться з цього файлу, поле переїжджає в
`hooks/hooks.json`, а перевірка в `skills.test.sh`, що забороняє цей файл, змінюється. Це
з'ясовує перша задача плану.

Матриця головної сесії, `model` для всіх `opus`:

| Skill | `effort` |
|---|---|
| `sheldon`, `leonard`, `leslie`, `amy` | `medium` |
| `pasadena`, `raj`, `journal`, `wolowitz`, `penny`, `bernie`, `stuart` | `low` |

Поведінка:

- Skill стає активним, коли головний цикл викликає його через Skill tool (`tool.call` без
  `agentId`), або коли `prompt.submit` від користувача несе `command` з іменем skill (набраний `/skill`).
- Виклики skills із субагентів (`agentId` є) активний skill не змінюють.
- Останній активований skill перемагає, з одним винятком: `raj` і `journal` не замінюють уже
  активний skill. Інакше `sheldon`, який на старті викликає `raj`, далі працював би на `low`.
- Skill не з Pasadena активний skill не змінює. Виняток: `security-review`, викликаний за
  активного skill, отримує `medium` до наступної активації.
- `turn.step` без `agentId` отримує `model` і/або `effort` активного skill, кожне лише якщо
  його режим `auto`. Субагентів mod не чіпає.
- Якщо запит уже йде на будь-яку модель Opus (зокрема `[1m]` чи закріплену версію), `model` не
  змінюється.
- Активний skill скидає `prompt.submit` з будь-яким `origin.kind`, крім `task-notification`, `peer` і `peer-send-message`.
  Повідомлення чи команда, набрані посеред ходу, діють з наступного ходу. `session.end`
  також скидає маршрут.
  Хід, який почало сповіщення фонової задачі, зберігає маршрут: `wolowitz` чекає на фонові
  ревʼю та Codex.
- Якщо задано `CLAUDE_CODE_EFFORT_LEVEL`, `effort` не змінюється.
- Помилка всередині mod залишає запит без змін.

### 3.4. Dispatch субагентів

Перед dispatch skill читає режими командами `mode.sh get model` і `mode.sh get effort`
(скрипт лежить поруч із `journal.sh`), тож зміна режиму діє в тій самій сесії. У режимі
`inherit` виклик `Agent` не передає відповідний параметр. Якщо скрипта немає, режим `auto`.
Правило записане в `SKILL.md` трьох skills, що роблять dispatch: `wolowitz`, `sheldon`,
`amy`; їхні `allowed-tools` дозволяють `mode.sh get`, де цей список є. Digest не змінюється.

Таблиця `## Models` у `wolowitz/SKILL.md`:

| Dispatch | `model` | `effort` |
|---|---|---|
| Task agent, `routine` | `opus` | `low` |
| Task agent, `complex` | `opus` | `medium` |
| Task agent or test writer: round 3, Finish | `opus` | `high` |
| Test writer alone: Task 0, covering existing code | `opus` | `medium` |
| Implementer alone, `routine` | `opus` | `low` |
| Implementer alone, `complex` | `opus` | `medium` |
| Wave 0 review and grouped wave review | `opus` | `low` |
| Whole-branch review | `opus` | `medium` |
| `Explore`, when `codex.sh available` exits non-zero | `sonnet` | `low` |

`Explore` свідомо лишається на `sonnet`: це дешеве читання без рішень.

Builder check у `sheldon` і reviewer в `amy`: `opus`/`low`. Старі значення також замінюються в
`sheldon/builder-check-prompt.md`, `wolowitz/references/grouped-review.md` і
`wolowitz/references/finish.md`. Речення в `wolowitz` про те, що
рядки `opus`/`high` дорівнюють frontmatter `amy`, прибирається.

### 3.5. Lean-копія `directory/pasadena`

Отримує ті самі зміни frontmatter і тексту dispatch. Mod, команд режимів і `mode.sh` там
немає: її skills працюють на моделі сесії, а dispatch іде за режимом `auto`.

### 3.6. Документи й версії

- `README.md` і `README.uk.md`: дві таблиці з 3.3 і 3.4, команди режимів, поведінка без
  mods, мінімальна версія Claude Code 2.1.354 (Opus 5.6; mods з 2.1.287), примітка про
  конфлікт з іншими mods, що переписують `effort`.
- Плагін `pasadena` версії `0.35.0` (`plugin.json`, `marketplace.json`,
  `skills/skills.test.sh`); версія lean-плагіна `directory/pasadena` підіймається на minor.
- У `docs/sdd/specs/2026-11-02-skill-frontmatter-models.md` рядок `**Status:**` отримує
  посилання на цю специфікацію.

### Public interface

| Інтерфейс | Фраза, на якій він стоїть | Альтернативне прочитання |
|---|---|---|
| `/pasadena:model [auto\|inherit]` | «skills /pasadena:effort auto\|inherit та /pasadena:model auto\|inherit» | skills замість commands; обрано commands, як `codex-mode`: той самий `/pasadena:…` виклик |
| `/pasadena:effort [auto\|inherit]` | та сама | та сама |

Без аргументу команда відповідає одним рядком `model: <mode>` або `effort: <mode>`. Із
`auto` чи `inherit` зберігає значення й повідомляє його. З іншим аргументом показує
дозволені форми й нічого не змінює.

## 4. Out of scope

- Режими на окрему гілку (`--branch`).
- Власні матриці користувача.
- Узгодження з `autoeffort` та іншими mods.
- Codex-задачі й `codex.sh`.
- `packages/cli`: інші платформи не читають `model` і `effort`.

## 5. Trade-offs accepted

- Без mods (старий Claude Code, `disableAllHooks`, `allowManagedModsOnly`, інші платформи)
  головна сесія поводиться як `inherit`; раніше `effort` там задавав frontmatter.
- Набраний `/skill` на сесії з іншою моделлю перемикає модель на хід і коштує prompt cache.
  Тепер це так і для skills, які викликає Claude. Хто цього не хоче, ставить
  `model inherit`.
- Маршрут діє до наступного повідомлення користувача, яке повертає значення сесії.
- Типове `auto` переводить на Opus і тих, хто оновився й нічого не вибирав; про це пише README.
- `low` означає менше tool calls і перевірок. Якщо skill на `low` пропускає кроки, його
  рядок підіймається до `medium`.

## 6. Verification

1. `bash plugins/pasadena/skills/skills.test.sh` і всі `plugins/pasadena/hooks/*.test.sh`
   зелені; є `hooks/mode.test.sh`.
2. `bash tools/check-lean.sh` завершується з 0.
3. `claude plugin validate plugins/pasadena` без помилок, `claude plugin test
   plugins/pasadena` зелений. Тести mod покривають: виклик через Skill tool, набраний
   `/skill`, виклик із субагента, `raj` після `sheldon`, `security-review`, сесію на Opus,
   скидання повідомленням користувача і збереження після `task-notification`, обидва режими
   `inherit`,
   `CLAUDE_CODE_EFFORT_LEVEL`.
4. `claude -p` із `--plugin-dir plugins/pasadena --model sonnet --effort high`,
   `--debug-file` і `CLAUDE_CODE_DEBUG_LOG_LEVEL=verbose`, виклик `raj` через Skill tool:
   наступні запити в `API REQUEST DETAIL` мають модель Opus і `output_config.effort` `low`. Після
   `mode.sh set model inherit` та `set effort inherit` лишаються `sonnet`/`high`, а з `model inherit` і `effort auto`
   виходить `sonnet`/`low`.
