# Режими model і effort для skills: implementation plan

**Goal:** mod маршрутизує skills Pasadena за новою матрицею; `/pasadena:model` і `/pasadena:effort` перемикають `auto|inherit`; frontmatter без `model`/`effort`; версія 0.35.0.
**Spec:** docs/sdd/specs/2026-12-29-model-effort-modes.md (PR #69)
**Verification:** `bash plugins/pasadena/skills/skills.test.sh && bash plugins/pasadena/hooks/mode.test.sh && bash tools/check-lean.sh && claude plugin test plugins/pasadena`, перші два друкують `All checks passed.`, усі завершуються з 0. Один раз наприкінці: `bash plugins/pasadena/hooks/route.e2e.sh` (три платні виклики `claude -p`), останній рядок `All checks passed.`

Codex budget: weekly 100% left, reserve 10%, 3/4 tasks to codex (estimate 3%). Task 1 робить Claude: їй потрібні `claude` і мережа.
Dryer: `No source files to analyze` (bash і Markdown він не читає).

## Waves

- **Wave 0:** Task 0, сам. Тести, червоні до кінця Wave 1.
- **Wave 1:** Tasks 1, 2, 3, 4. Файли не перетинаються: mod / скрипт і команди / skills / документи й версії. Codex-задачі йдуть по одній.

## Global constraints

- Матриця: `medium` для `sheldon`, `leonard`, `leslie`, `amy`; `low` для `pasadena`, `raj`, `journal`, `wolowitz`, `penny`, `bernie`, `stuart`; `model` завжди `opus`.
- Режими глобальні, `auto|inherit`, типово `auto`; файли `${XDG_STATE_HOME:-$HOME/.local/state}/pasadena/model-mode` і `effort-mode`.
- Mod не змінює запити субагентів.
- `.pasadena/` не потрапляє в жоден коміт: репозиторій публічний.
- Коментарів у коді типово немає. README англійською, `README.uk.md` українською.
- Коміти без `Co-Authored-By`.
- Environment limits: 24 CPU, 31 GB RAM, cgroup limit `not found`, timeout `not found`.

Constraint check: 7 constraints, end state covered by Task 0: `skills.test.sh` розділ `Model modes` (матриця, `.pasadena/` не в git), `route.test.ts` (субагенти, матриця), `mode.test.sh` (файли режимів).

## Review Focus

- Повідомлення, набране посеред ходу: маршрут поточного ходу не скидається (тест у Task 0).
- Звіт субагента, що приходить як `peer-send-message`: маршрут зберігається (тест у Task 0).
- Відхилений виклик Skill: маршрут не змінюється (тест у Task 0).
- Сесія на моделі без effort: `effort` додається лише разом із переходом на Opus.
- Файл режиму з переносом рядка чи сміттям: `auto`, якщо перший рядок не `inherit`.

## Відхилення від spec, які я пропоную

- Набраний `/skill` визначається за `prompt.submit` і його `command.name`, а не за `skill.prompt`. Остання подія не каже, чий це виклик, і skill субагента міг би перебити маршрут головної сесії.
- Маршрут зберігають також `peer` і `peer-send-message`, бо так приходять звіти субагентів.
- Task 4 вносить обидва пункти в spec.

---

### Task 0: acceptance tests

**Writes:** `plugins/pasadena/hooks/mode.test.sh`, `plugins/pasadena/hooks/route.test.ts`, `plugins/pasadena/hooks/route.e2e.sh`, `plugins/pasadena/skills/skills.test.sh`
**Executor:** claude
**Covers:** усі чотири пункти Verification у spec.

- [ ] **Step 1: `mode.test.sh`**

```bash
#!/usr/bin/env bash
# Self-check for the model and effort modes. Run: bash hooks/mode.test.sh
set -uo pipefail

MODE_SH="$(cd "$(dirname "$0")" && pwd)/mode.sh"
fails=0
assert_eq() {
  if [ "$1" = "$2" ]; then echo "  ok  — $3"; else
    echo "  FAIL — $3 (expected: $2, got: $1)"; fails=$((fails + 1)); fi
}
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
export XDG_STATE_HOME="$tmp/state"

for name in model effort; do
  assert_eq "$(bash "$MODE_SH" get $name)" auto "$name: auto by default"
  bash "$MODE_SH" set $name inherit
  assert_eq "$?" 0 "$name: set exits 0"
  assert_eq "$(bash "$MODE_SH" get $name)" inherit "$name: set is kept"
  assert_eq "$(cat "$tmp/state/pasadena/$name-mode")" inherit "$name: state file"
  echo junk >"$tmp/state/pasadena/$name-mode"
  assert_eq "$(bash "$MODE_SH" get $name)" auto "$name: junk reads as auto"
done
bash "$MODE_SH" set model inherit
assert_eq "$(bash "$MODE_SH" get effort)" auto "modes are independent"
for args in "" "get" "get speed" "set model" "set model full" "set speed auto"; do
  # shellcheck disable=SC2086
  bash "$MODE_SH" $args >/dev/null 2>&1
  assert_eq "$?" 2 "usage error: '$args'"
done
unset XDG_STATE_HOME
HOME="$tmp/home" bash "$MODE_SH" set effort inherit
assert_eq "$(cat "$tmp/home/.local/state/pasadena/effort-mode")" inherit "HOME fallback"

if [ "$fails" -gt 0 ]; then echo "FAILED: $fails"; exit 1; fi
echo "All checks passed."
```

- [ ] **Step 2: `route.test.ts`**

```ts
import { expect, mock, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'
import type { On } from 'claude-code'

type Sent = { model: string; effort: unknown }
type World = { modes?: Record<string, string>; env?: Record<string, string>; deny?: boolean }

function world(on: On, { modes = {}, env = {}, deny = false }: World = {}) {
  const sent: Sent[] = []
  mock.env(on, { HOME: '/h', ...env })
  on('fs.read', (_$, e) => ({ value: modes[e.path] ?? '' }))
  on('prompt.submit', (_$, e) => ({ text: e.text }))
  on('tool.call', () => (deny ? { deny: 'no' } : { result: {} }))
  on('turn.step', async function* (_$, e) {
    sent.push({ model: e.model, effort: e.effort })
    return { turnId: e.turnId, index: e.index, answer: '', toolUses: [], stopReason: 'end_turn', usage: null }
  })
  return sent
}

const say = ($: Engine, kind: string, extra: object = {}) =>
  $.prompt.submit({ text: 'x', wait: false, origin: { kind }, ...extra } as never)
const typed = ($: Engine, name: string) => say($, 'composer', { command: { name, args: '' } })
const call = ($: Engine, skill: string, extra: object = {}) =>
  $.tool.call({ tool: 'Skill', skill, ...extra } as never)
async function step($: Engine, extra: object = {}) {
  const s = $.turn.step({ turnId: 't', index: 0, model: 'claude-sonnet-5-6', effort: 'high', messageCount: 1, ...extra } as never)
  while (!(await s.next()).done);
}

const MEDIUM = ['sheldon', 'leonard', 'leslie', 'amy']
const LOW = ['pasadena', 'raj', 'journal', 'wolowitz', 'penny', 'bernie', 'stuart']

test('the matrix holds for typed and called skills', async ($, on) => {
  const sent = world(on)
  for (const skill of [...MEDIUM, ...LOW]) {
    const effort = MEDIUM.includes(skill) ? 'medium' : 'low'
    for (const run of [typed, call]) {
      await say($, 'composer')
      await run($, `pasadena:${skill}`)
      await step($)
      expect(sent.at(-1)).toEqual({ model: 'opus', effort })
    }
  }
})

test('no active skill, a foreign skill or a denied call changes nothing', async ($, on) => {
  const sent = world(on, { deny: true })
  await say($, 'composer')
  await step($)
  await call($, 'other:sheldon')
  await step($)
  await call($, 'pasadena:sheldon')
  await step($)
  for (const s of sent) expect(s).toEqual({ model: 'claude-sonnet-5-6', effort: 'high' })
})

test('raj and journal keep the active skill, the last other skill wins', async ($, on) => {
  const sent = world(on)
  await typed($, 'pasadena:pasadena')
  await call($, 'pasadena:sheldon')
  await call($, 'pasadena:raj')
  await call($, 'pasadena:journal')
  await step($)
  expect(sent.at(-1)?.effort).toBe('medium')
  await call($, 'pasadena:wolowitz')
  await step($)
  expect(sent.at(-1)?.effort).toBe('low')
})

test('security-review is medium only under an active skill', async ($, on) => {
  const sent = world(on)
  await say($, 'composer')
  await call($, 'security-review')
  await step($)
  expect(sent.at(-1)?.effort).toBe('high')
  await call($, 'pasadena:wolowitz')
  await call($, 'security-review')
  await step($)
  expect(sent.at(-1)?.effort).toBe('medium')
})

test('subagents are neither routed nor able to change the route', async ($, on) => {
  const sent = world(on)
  await typed($, 'pasadena:wolowitz')
  await call($, 'pasadena:amy', { agentId: 'a1' })
  await step($, { agentId: 'a1' })
  expect(sent.at(-1)).toEqual({ model: 'claude-sonnet-5-6', effort: 'high' })
  await step($)
  expect(sent.at(-1)?.effort).toBe('low')
})

test('a user message ends the route, machine messages and mid-turn text keep it', async ($, on) => {
  const sent = world(on)
  await typed($, 'pasadena:sheldon')
  for (const kind of ['task-notification', 'peer', 'peer-send-message']) await say($, kind)
  await say($, 'composer', { turnId: 't' })
  await step($)
  expect(sent.at(-1)?.effort).toBe('medium')
  await say($, 'composer')
  await step($)
  expect(sent.at(-1)?.effort).toBe('high')
})

test('each mode is honoured on its own', async ($, on) => {
  const modes: Record<string, string> = { '/h/.local/state/pasadena/model-mode': 'inherit\n' }
  const sent = world(on, { modes })
  await typed($, 'pasadena:raj')
  await step($)
  expect(sent.at(-1)).toEqual({ model: 'claude-sonnet-5-6', effort: 'low' })
  delete modes['/h/.local/state/pasadena/model-mode']
  modes['/h/.local/state/pasadena/effort-mode'] = 'inherit\n'
  await step($)
  expect(sent.at(-1)).toEqual({ model: 'opus', effort: 'high' })
})

test('XDG_STATE_HOME and CLAUDE_CODE_EFFORT_LEVEL are honoured', async ($, on) => {
  const sent = world(on, {
    env: { XDG_STATE_HOME: '/x', CLAUDE_CODE_EFFORT_LEVEL: 'high' },
    modes: { '/x/pasadena/model-mode': 'inherit' },
  })
  await typed($, 'pasadena:raj')
  await step($)
  expect(sent.at(-1)).toEqual({ model: 'claude-sonnet-5-6', effort: 'high' })
})

test('a session on any Opus keeps its model', async ($, on) => {
  const sent = world(on)
  await typed($, 'pasadena:raj')
  await step($, { model: 'claude-opus-5-5[1m]' })
  expect(sent.at(-1)).toEqual({ model: 'claude-opus-5-5[1m]', effort: 'low' })
})

test('effort is added to an effort-less model only when it moves to Opus', async ($, on) => {
  const modes: Record<string, string> = {}
  const sent = world(on, { modes })
  await typed($, 'pasadena:raj')
  await step($, { effort: undefined })
  expect(sent.at(-1)).toEqual({ model: 'opus', effort: 'low' })
  modes['/h/.local/state/pasadena/model-mode'] = 'inherit'
  await step($, { effort: undefined })
  expect(sent.at(-1)?.effort).toBeUndefined()
})
```

- [ ] **Step 3: `route.e2e.sh`**, реальні запити в тимчасовій теці й тимчасовому state

```bash
#!/usr/bin/env bash
# Paid check: three claude -p calls. Run: bash hooks/route.e2e.sh
set -uo pipefail

PLUGIN="$(cd "$(dirname "$0")/.." && pwd)"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
export XDG_STATE_HOME="$tmp/state"
export CLAUDE_CODE_PLUGIN_DIRS= CLAUDE_CODE_DEBUG_LOG_LEVEL=verbose
unset CLAUDE_CODE_EFFORT_LEVEL
cd "$tmp" || exit 1
fails=0

check() {
  local want_model="$1" want_effort="$2" label="$3" last
  rm -f d.log
  timeout 150 claude -p 'Invoke the pasadena:raj skill with the Skill tool, then reply DONE without any other tool.' \
    --plugin-dir "$PLUGIN" --setting-sources project,local --model sonnet --effort high \
    --allowedTools Skill --debug-file d.log </dev/null >/dev/null 2>&1
  last="$(grep 'API REQUEST DETAIL' d.log | tail -1)"
  if [[ "$last" == *"\"model\":\"claude-$want_model"* && "$last" == *"\"stated_effort\":\"$want_effort\""* ]]; then
    echo "  ok  — $label"
  else
    echo "  FAIL — $label: $(grep -oE '"(model|stated_effort)":"[^"]+"' <<<"$last" | tr '\n' ' ')"
    fails=$((fails + 1))
  fi
}

check opus low "auto, auto"
bash "$PLUGIN/hooks/mode.sh" set model inherit
check sonnet low "model inherit"
bash "$PLUGIN/hooks/mode.sh" set effort inherit
check sonnet high "both inherit"

if [ "$fails" -gt 0 ]; then echo "FAILED: $fails"; exit 1; fi
echo "All checks passed."
```

- [ ] **Step 4: `skills.test.sh`**
  - Усі чотири `0.34.1` замінити на `0.35.0` (рядки 300, 422, 443, 455, разом із текстами помилок).
  - Тіло розділу `Frontmatter models` (рядки 224–249) замінити на:

```bash
echo "Model modes"
before=$fails
for file in "$SKILLS"/*/SKILL.md "$ROOT"/directory/pasadena/skills/*/SKILL.md; do
  ! awk 'NR > 1 && /^---$/ { exit } NR > 1' "$file" | grep -qE '^(model|effort):' ||
    fail "$file: model or effort in frontmatter, the mod sets them"
done
for name in model effort; do
  command="$ROOT/plugins/pasadena/.claude/commands/$name.md"
  grep -qF "hooks/mode.sh set $name" "$command" 2>/dev/null || fail "commands/$name.md: does not set the mode"
  for readme in README.md README.uk.md; do
    grep -qF "/pasadena:$name auto|inherit" "$ROOT/$readme" || fail "$readme: no /pasadena:$name"
  done
done
jq -e '.modules == ["./route.ts"]' "$ROOT/plugins/pasadena/hooks/claude-hooks.json" >/dev/null ||
  fail "claude-hooks.json: route.ts is not a module"
for skill in wolowitz sheldon amy; do require "$skill" 'mode.sh get'; done
stale="$(grep -rnE 'sonnet.*(xhigh|"high"|reviewer|dispatch|verdict)|opus.*frontmatter|Opus at high effort' \
  --include=*.md "$SKILLS" "$ROOT/directory/pasadena/skills")"
[ -z "$stale" ] || fail "stale model text: $stale"
[ -z "$(git -C "$ROOT" ls-files .pasadena)" ] || fail ".pasadena is tracked in a public repository"
[ "$fails" -eq "$before" ] && ok "model modes checked"
```

  - У `Model routing` і `Grouped review` замість старих рядків таблиці `wolowitz` перевіряти нові:

```bash
require wolowitz '| Task agent, `routine` | `opus` | `low` |'
require wolowitz '| Task agent, `complex` | `opus` | `medium` |'
require wolowitz '| Task agent or test writer: round 3, Finish | `opus` | `high` |'
require wolowitz '| Test writer alone: Task 0, covering existing code | `opus` | `medium` |'
require wolowitz '| Implementer alone, `routine` | `opus` | `low` |'
require wolowitz '| Implementer alone, `complex` | `opus` | `medium` |'
require wolowitz '| Wave 0 review and grouped wave review | `opus` | `low` |'
require wolowitz '| Whole-branch review | `opus` | `medium` |'
require wolowitz '| `Explore`, when `codex.sh available` exits non-zero | `sonnet` | `low` |'
```

  - Перевірки рядків README замінити на: в обох README рядок `` | `sheldon`, `leonard`, `leslie`, `amy` | `opus` | `medium` | ``; у `README.md` `` | Task agent, `complex` task | `opus` | `medium` | ``; у `README.uk.md` `` | Task agent, `complex`-задача | `opus` | `medium` | ``. Перевірку `--advisor` лишити.
  - Додати перевірку, що `docs/sdd/specs/2026-11-02-skill-frontmatter-models.md` містить `2026-12-29-model-effort-modes.md`.
- [ ] **Step 5: побачити red.** `bash plugins/pasadena/hooks/mode.test.sh` → `FAILED:`; `bash plugins/pasadena/skills/skills.test.sh | tail -1` → `FAILED:`; `claude plugin test plugins/pasadena` → ненульовий код, бо mod немає. `route.e2e.sh` зараз не запускати, він платний.

### Task 1: mod `route.ts`

**Writes:** `plugins/pasadena/hooks/route.ts`, `plugins/pasadena/hooks/claude-hooks.json`
**Reads:** `plugins/pasadena/hooks/route.test.ts`
**Depends on:** Task 0
**Executor:** claude
**Complexity:** complex
**Satisfies:** `route.test.ts`; у `skills.test.sh` перевірка `modules`; разом із Tasks 2 і 3 `route.e2e.sh`
**Interfaces:**
- Consumes: файли `<state>/pasadena/model-mode` і `effort-mode`, перший рядок `auto` або `inherit` (Task 2).
- Produces: маршрут головної сесії; нічого не експортує, крім `register`.

- [ ] **Step 1:** `claude plugin test plugins/pasadena`, очікувано red.
- [ ] **Step 2:** у `claude-hooks.json` поруч із `"hooks"` додати ключ верхнього рівня `"modules": ["./route.ts"]`.
- [ ] **Step 3:** написати `route.ts`:

```ts
import type { EngineInterface, Register, TurnStepInput } from 'claude-code'

type Level = 'low' | 'medium'

const EFFORT = new Map<string, Level>([
  ['pasadena:sheldon', 'medium'],
  ['pasadena:leonard', 'medium'],
  ['pasadena:leslie', 'medium'],
  ['pasadena:amy', 'medium'],
  ['pasadena:pasadena', 'low'],
  ['pasadena:raj', 'low'],
  ['pasadena:journal', 'low'],
  ['pasadena:wolowitz', 'low'],
  ['pasadena:penny', 'low'],
  ['pasadena:bernie', 'low'],
  ['pasadena:stuart', 'low'],
])
const HELPERS = new Set(['pasadena:raj', 'pasadena:journal'])
const MACHINE_ORIGINS = new Set<string>(['task-notification', 'peer', 'peer-send-message'])

let active: Level | null = null

function activate(skill: string) {
  if (skill === 'security-review') {
    if (active !== null) active = 'medium'
    return
  }
  const level = EFFORT.get(skill)
  if (level === undefined || (active !== null && HELPERS.has(skill))) return
  active = level
}

async function isAuto($: EngineInterface, name: 'model' | 'effort') {
  const state = (await $.env.get('XDG_STATE_HOME')) || `${await $.env.get('HOME')}/.local/state`
  const text = await $.fs.read(`${state}/pasadena/${name}-mode`).catch(() => '')
  return text.split('\n')[0]?.trim() !== 'inherit'
}

async function routed($: EngineInterface, e: TurnStepInput, level: Level): Promise<TurnStepInput> {
  const toOpus = !/opus/i.test(e.model) && (await isAuto($, 'model'))
  const isPinned = Boolean(await $.env.get('CLAUDE_CODE_EFFORT_LEVEL'))
  const hasEffort = toOpus || e.effort !== undefined
  const setEffort = hasEffort && !isPinned && (await isAuto($, 'effort'))
  return { ...e, ...(toOpus && { model: 'opus' }), ...(setEffort && { effort: level }) }
}

export const register: Register = on => {
  on('prompt.submit', ($, e, next) => {
    const isMidTurn = e.turnId !== undefined && e.command === undefined
    if (!MACHINE_ORIGINS.has(e.origin.kind) && !isMidTurn) {
      active = null
      if (e.command) activate(e.command.name)
    }
    return next(e)
  })

  on('tool.call', { tool: 'Skill' }, async ($, e, next) => {
    const result = await next(e)
    if (e.agentId === undefined && result.deny === undefined && result.isError !== true) activate(e.skill)
    return result
  })

  on('turn.step', async function* ($, e, next) {
    let out = e
    if (e.agentId === undefined && active !== null) {
      try {
        out = await routed($, e, active)
      } catch {
        out = e
      }
    }
    return yield* next(out)
  })
}
```

- [ ] **Step 4:** `claude plugin validate plugins/pasadena` без помилок у hooks module; `claude plugin test plugins/pasadena` зелений.
- [ ] **Step 5: перевірити завантаження і набраний skill.** У тимчасовій теці: `CLAUDE_CODE_PLUGIN_DIRS= CLAUDE_CODE_DEBUG_LOG_LEVEL=verbose claude -p '/pasadena:raj reply DONE, use no tools' --plugin-dir <root>/plugins/pasadena --setting-sources project,local --model sonnet --effort high --debug-file d.log`. У `d.log` має бути `hooks module pasadena@inline loaded` з подіями `prompt.submit,tool.call,turn.step`, а в `API REQUEST DETAIL` `"model":"claude-opus-` і `"stated_effort":"low"`.
- [ ] **Step 6: якщо модуль не завантажився.** Повернути `BLOCKED: modules`. Тоді контролер переносить `modules` у новий `plugins/pasadena/hooks/hooks.json` з умістом `{"modules":["./route.ts"]}`, прибирає ключ із `claude-hooks.json`, а в `skills.test.sh` прибирає `plugins/pasadena/hooks/hooks.json` зі списку `Claude Code only` і скеровує перевірку `modules` на новий файл. Якщо завантажився, але `/skill` не розпізнано, `BLOCKED: typed` із рядками журналу про `prompt.submit`.

### Task 2: `mode.sh` і дві команди

**Writes:** `plugins/pasadena/hooks/mode.sh`, `plugins/pasadena/.claude/commands/model.md`, `plugins/pasadena/.claude/commands/effort.md`
**Reads:** `plugins/pasadena/hooks/mode.test.sh`
**Depends on:** Task 0
**Executor:** codex
**Complexity:** routine
**Satisfies:** `mode.test.sh`; у `skills.test.sh` перевірки `commands/model.md` і `commands/effort.md`
**Interfaces:**
- Produces: `mode.sh get <model|effort>` друкує `auto` або `inherit`; `mode.sh set <model|effort> <auto|inherit>` мовчить; exit 2 на інші аргументи.

- [ ] **Step 1:** `bash plugins/pasadena/hooks/mode.test.sh`, очікувано `FAILED:`.
- [ ] **Step 2:** створити `mode.sh`:

```bash
#!/usr/bin/env bash
# Global model and effort modes, read by route.ts and by skills before a dispatch.
set -uo pipefail

usage() {
  echo "usage: mode.sh get <model|effort> | set <model|effort> <auto|inherit>" >&2
  exit 2
}

case "${2:-}" in model | effort) ;; *) usage ;; esac
file="${XDG_STATE_HOME:-$HOME/.local/state}/pasadena/$2-mode"

case "${1:-}" in
  get)
    m=""
    [ -f "$file" ] && m="$(head -1 "$file")"
    [ "$m" = inherit ] || m=auto
    echo "$m"
    ;;
  set)
    case "${3:-}" in auto | inherit) ;; *) usage ;; esac
    mkdir -p "$(dirname "$file")" && echo "$3" >"$file"
    ;;
  *) usage ;;
esac
```

- [ ] **Step 3:** створити `model.md`:

```markdown
---
description: Show or set who picks the model for Pasadena skills — auto or inherit
argument-hint: "[auto|inherit]"
allowed-tools: Bash(bash ${CLAUDE_PLUGIN_ROOT}/hooks/mode.sh *)
---

Arguments: `$ARGUMENTS`

- `auto` — Pasadena picks the model for its skills and subagents.
- `inherit` — Pasadena sets no model; the session's model stays.

Do exactly one of these, by the arguments:

1. **No arguments.** Run `bash ${CLAUDE_PLUGIN_ROOT}/hooks/mode.sh get model`
   and reply with one line: `model: <mode>`.
2. **`auto` or `inherit`.** Run
   `bash ${CLAUDE_PLUGIN_ROOT}/hooks/mode.sh set model <mode>` and reply with
   `model: <mode>`, adding that it applies to every project from the next
   request on.
3. **Anything else.** Name the two valid values; run nothing.
```

- [ ] **Step 4:** створити `effort.md`:

```markdown
---
description: Show or set who picks the effort for Pasadena skills — auto or inherit
argument-hint: "[auto|inherit]"
allowed-tools: Bash(bash ${CLAUDE_PLUGIN_ROOT}/hooks/mode.sh *)
---

Arguments: `$ARGUMENTS`

- `auto` — Pasadena picks the effort for its skills and subagents.
- `inherit` — Pasadena sets no effort; the session's effort stays.

Do exactly one of these, by the arguments:

1. **No arguments.** Run `bash ${CLAUDE_PLUGIN_ROOT}/hooks/mode.sh get effort`
   and reply with one line: `effort: <mode>`.
2. **`auto` or `inherit`.** Run
   `bash ${CLAUDE_PLUGIN_ROOT}/hooks/mode.sh set effort <mode>` and reply with
   `effort: <mode>`, adding that it applies to every project from the next
   request on. When `CLAUDE_CODE_EFFORT_LEVEL` is set in the environment, add
   that it wins over `auto` in the main session.
3. **Anything else.** Name the two valid values; run nothing.
```

- [ ] **Step 5:** `bash plugins/pasadena/hooks/mode.test.sh` → `All checks passed.`

### Task 3: frontmatter і dispatch у skills

**Writes:** `plugins/pasadena/skills/{amy,bernie,journal,leonard,leslie,pasadena,penny,raj,sheldon,stuart,wolowitz}/SKILL.md`, `plugins/pasadena/skills/sheldon/builder-check-prompt.md`, `plugins/pasadena/skills/wolowitz/references/grouped-review.md`, `plugins/pasadena/skills/wolowitz/references/finish.md` і ті самі 14 шляхів під `directory/pasadena/skills/`
**Depends on:** Task 0
**Executor:** codex
**Complexity:** routine
**Satisfies:** у `skills.test.sh` перевірки frontmatter, `mode.sh get`, застарілого тексту і рядків таблиці; `tools/check-lean.sh`

- [ ] **Step 1:** в усіх 22 `SKILL.md` видалити рядки `model: …` і `effort: …` із frontmatter (рядки 4 і 5).
- [ ] **Step 2:** в обох `wolowitz/SKILL.md` розділ `## Models` отримує таблицю нижче. У lean-копії рядка `Explore` немає.

```markdown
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
```

- [ ] **Step 3:** в обох `wolowitz/SKILL.md` прибрати речення від ``The `opus`/`high` rows equal`` до `` `amy`'s. `` включно. Решту абзацу лишити.
- [ ] **Step 4:** лише в `plugins/pasadena/skills/wolowitz/SKILL.md` перший абзац `## Models` (від `Every dispatch sets` до `save cost:`) замінити на:

```markdown
Before each wave run `mode.sh get model` and `mode.sh get effort` (beside
`journal.sh`): on `inherit`, omit that parameter in every dispatch. Otherwise
set both **explicitly**, never another level to save cost:
```

  У `allowed-tools` цього файлу й `plugins/pasadena/skills/sheldon/SKILL.md` додати ``  - Bash(bash ${CLAUDE_PLUGIN_ROOT}/hooks/mode.sh get *)``. Ліміт 20 000 байт перевіряє `skills.test.sh`; на копіях із цими правками вийшло 19 940 (`wolowitz`) і 19 980 (`sheldon`), тож зайвого тексту не додавати.
- [ ] **Step 5:** в обох деревах замінити значення в тексті:
  - `wolowitz/SKILL.md` (два місця) і `references/grouped-review.md` (два місця): ``on `sonnet` at `effort: "high"` `` → ``on `opus` at `effort: "low"` ``
  - `wolowitz/SKILL.md`, whole-branch review: ``on `sonnet` at`` + ``  `effort: "xhigh"` `` → ``on `opus` at`` + ``  `effort: "medium"` ``
  - `sheldon/builder-check-prompt.md`: ``on `sonnet` at `effort: "xhigh"` `` → ``on `opus` at `effort: "low"` ``; обидві копії лишаються побайтно однаковими
  - `references/finish.md`: кожне `` `sonnet` `` → `Claude` без зворотних лапок
  - `leonard/SKILL.md`: `it always runs on Opus at high effort` → `it always runs on Opus at medium effort`
- [ ] **Step 6:** лише в `plugins/pasadena/skills/sheldon/SKILL.md`, розділ `## Builder check`:
  - після `read the spec as that builder yourself.` вставити ``Omit `model` or `effort` when `mode.sh get <name>` beside `journal.sh` prints `inherit`.``
  - щоб вкластися в ліміт, видалити `This is the one exception to one question per message.` і останній абзац `This is the only round of questions the check produces.`
- [ ] **Step 7:** у `plugins/pasadena/skills/amy/SKILL.md` фразу ``dispatch a `sonnet` reviewer with`` замінити на ``dispatch a reviewer on `opus` at `effort: "low"` with``, а в кінець пункту 4 додати: ``Before it, run `mode.sh get model` and `mode.sh get effort` beside `journal.sh`; on `inherit`, leave that parameter out.``
- [ ] **Step 8:** `bash tools/check-lean.sh` → exit 0. `bash plugins/pasadena/skills/skills.test.sh | grep FAIL` не згадує frontmatter, `wolowitz`, `sheldon`, `amy` чи `stale`.

### Task 4: документи, spec, версії

**Writes:** `README.md`, `README.uk.md`, `docs/sdd/specs/2026-12-29-model-effort-modes.md`, `docs/sdd/specs/2026-11-02-skill-frontmatter-models.md`, `plugins/pasadena/.claude-plugin/plugin.json`, `.claude-plugin/marketplace.json`, `directory/pasadena/.claude-plugin/plugin.json`, `packages/cli/package.json`, `packages/cli/package-lock.json`
**Depends on:** Task 0
**Executor:** codex
**Complexity:** routine
**Satisfies:** у `skills.test.sh` перевірки README, версій і посилання зі старої spec

- [ ] **Step 1:** версія `0.34.1` → `0.35.0` у `plugin.json`, `marketplace.json`, `packages/cli/package.json` і двічі в `package-lock.json`; `directory/pasadena/.claude-plugin/plugin.json` `0.32.0` → `0.33.0`.
- [ ] **Step 2:** у `README.md` текст розділу `## Models` до абзацу `The advisor` замінити на:

```markdown
In the main session, a mod (`hooks/route.ts`) sets the model and effort of the running Pasadena skill, whether you type it or Claude invokes it. The route lasts until your next message. The last skill wins, except that `raj` and `journal` never replace a running one.

| Skill | Model | Effort |
|---|---|---|
| `sheldon`, `leonard`, `leslie`, `amy` | `opus` | `medium` |
| `pasadena`, `raj`, `journal`, `wolowitz`, `penny`, `bernie`, `stuart` | `opus` | `low` |

`wolowitz` sets `model` and `effort` on every dispatch. A Claude task goes to one task agent: it invokes `amy`, writes the tests and stops on red, then, once the controller has checked and frozen them, writes the code in the same context and passes a mutation check. A task that writes only tests or only code takes a test writer or an implementer alone, and a wave of one task runs in the main session. `leonard` marks each task `routine` or `complex` in the plan.

| Dispatch | Model | Effort |
|---|---|---|
| Task agent, `routine` task | `opus` | `low` |
| Task agent, `complex` task | `opus` | `medium` |
| Round 3, final fix | `opus` | `high` |
| Test writer alone (acceptance tests, covering existing code) | `opus` | `medium` |
| Implementer alone, `routine` / `complex` task | `opus` | `low` / `medium` |
| Wave 0 and grouped wave reviews, builder check | `opus` | `low` |
| Whole-branch review | `opus` | `medium` |
| `Explore` fallback | `sonnet` | `low` |

Two commands turn this off, separately and for every project:

- `/pasadena:model auto|inherit` — `inherit` keeps your session's model.
- `/pasadena:effort auto|inherit` — `inherit` keeps your session's effort.

Without an argument each shows its current mode. The default is `auto`, so Pasadena skills run on Opus until you choose `inherit`. A session already on any Opus version keeps it. `CLAUDE_CODE_EFFORT_LEVEL` wins over `auto` in the main session.

The matrix is tuned for Opus 5.6, which `opus` means from Claude Code 2.1.354. Mods need 2.1.287. Where mods are off (`disableAllHooks`, an organization policy, other platforms), the main session keeps its own model and effort. Another mod that rewrites effort on each request can override this one.
```

- [ ] **Step 3:** у `README.uk.md` той самий розділ `## Моделі` до абзацу `Advisor` замінити на:

```markdown
В основній сесії mod (`hooks/route.ts`) задає модель і effort активного skill Pasadena, байдуже, чи ви набрали його самі, чи його викликав Claude. Маршрут діє до вашого наступного повідомлення. Перемагає останній skill, але `raj` і `journal` ніколи не замінюють уже активний.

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
```

- [ ] **Step 4:** в обох README до блоку команд перевірки додати рядки `bash plugins/pasadena/hooks/mode.test.sh` і `claude plugin test plugins/pasadena`, а після блоку одне речення. `README.md`: `` `bash plugins/pasadena/hooks/route.e2e.sh` checks the routed model and effort on real requests; it makes three paid `claude -p` calls. `` `README.uk.md`: `` `bash plugins/pasadena/hooks/route.e2e.sh` перевіряє модель і effort на реальних запитах; це три платні виклики `claude -p`. ``
- [ ] **Step 5:** у новій spec, розділ 3.3:
  - умову активації ``або коли спрацьовує `skill.prompt` … (набраний `/skill`)`` замінити на ``або коли `prompt.submit` від користувача несе `command` з іменем skill (набраний `/skill`)``;
  - у пункті про скидання замість ``крім `task-notification` `` написати ``крім `task-notification`, `peer` і `peer-send-message` `` і додати речення `Текст, набраний посеред ходу, маршрут не скидає.`
- [ ] **Step 6:** у `docs/sdd/specs/2026-11-02-skill-frontmatter-models.md` рядок статусу → ``**Status:** agreed; розділи 3.1 і 3.7 замінює `docs/sdd/specs/2026-12-29-model-effort-modes.md` ``.
- [ ] **Step 7:** `jq -e . ` на п'яти JSON-файлах → exit 0; `bash plugins/pasadena/skills/skills.test.sh | grep FAIL` не згадує README, версій чи `2026-11-02`.
