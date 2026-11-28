---
branch: feat/npm-installer
spec: docs/sdd/specs/2026-11-28-npm-installer.md
plan: docs/sdd/plans/2026-11-28-npm-installer.md
codex-mode: explore
status: done
started: 2026-11-28
---

## Goal
npm-пакет `pasadena` з CLI, який ставить хуки, команди й скрипти Pasadena для кількох платформ (Claude Code, Codex, OpenCode…); скіли ставить `npx skills add dmytro-rudenko/pasadena`. Готово, коли обидва кроки на кожній підтримуваній платформі дають робочий воркфлоу.

## Now
1. Building: усі хвилі закриті; `bash tools/npm-installer.acceptance.sh` → `All checks passed.` (8/8).
2. Нічого не блокує.
3. Далі: Finish — make-it-right, рев'ю всієї гілки + security-review, фінальний коментар у PR #65, закриття журналу, PR ready.

## Timeline

### 2026-11-28
- 19:37 ✎ codex-mode: explore
- 19:37 ✎ Задача B: shaping почато; скіли — через npx skills, наш CLI — хуки/команди/скрипти; гілка feat/npm-installer
- 19:51 ✎ Специфікацію задачі B узгоджено: спайк підтвердив Codex/Gemini/OpenCode, Cursor experimental; CLI запускає npx skills add з прив'язкою до тегу
- 19:51 ● 25c117e docs(spec): multi-platform npm installer for hooks, commands and scripts
- 19:51 ● 5c27b2c chore(journal): record spec commit
- 19:56 ⏸ pause · exit · HEAD=5c27b2c
- 20:43 ✎ План задачі B схвалено: 12 задач, 5 хвиль; стадія building
- 20:43 ● 1f0fd18 docs(plan): npm installer implementation plan
- 20:49 ✎ Хвиля 0 (inline): приймальні тести червоні як передбачено; рев'ю — 2 раунди (subshell T, npm pack з кореня, ізоляція HOME/XDG), усе виправлено
- 20:49 ● 6923a95 test(cli): acceptance tests for the npm installer
- 20:49 ● ce86b4c chore(plan): tick wave 0
- 20:49 ● 18338e5 chore(journal): record wave 0 commits
- 20:51 ● 102fba5 feat(cli): package scaffold, shared types and hook table
- 20:52 ● c9ce447 feat(hooks): print context in each platform's hook format
- 20:52 ● 61b1b85 docs(skills): name skills so they work outside the Claude plugin
- 20:52 ✎ Хвиля 1: scaffold+типи, emit.sh, імена скілів — усі Gate green; Ruling: reviewer-prompt.md додано до задачі 5 (рядок 24 під правилом); wolowitz/SKILL.md 19997 байт — 3 байти до ліміту
- 20:53 ● cf195f6 chore(plan): tick wave 1
- 20:53 ● 6fe07c6 chore(journal): record wave 1 commits
- 20:54 ● 6ed8957 feat(cli): resolve per-platform install paths
- 20:55 ● 3561b79 feat(cli): atomic writes, strict JSON parsing and marked blocks
- 20:55 ● d8714bc fix(cli): load Node type definitions explicitly
- 20:55 ✎ Хвиля 2: paths і fsops зелені; Ruling: tsconfig types:[node] (TS 7 не підхоплює @types/node сам) — окремий fix-коміт d8714bc
- 20:55 ● d16b6b4 chore(plan): tick wave 2
- 20:56 ● 4b6ecbe chore(journal): record wave 2 commits
- 20:57 ● 03fe646 feat(cli): experimental Cursor adapter
- 20:58 ● e37c8b0 feat(cli): Claude Code adapter
- 20:58 ● 4475ecd feat(cli): Gemini CLI adapter
- 20:59 ● 323c5f4 feat(cli): Codex adapter
- 20:59 ● f3d725f feat(cli): OpenCode adapter with a generated plugin
- 21:00 ● 49607b5 chore(journal): record wave 3 commits
- 21:03 ● d5ff54d chore(journal): record commits
- 21:07 ● 4727701 fix(cli): review findings for task 3
- 21:07 ● f8e4a89 fix(hooks): review findings for task 4
- 21:07 ● fa2acea fix(cli): review findings for task 6
- 21:07 ● e23aec1 fix(cli): review findings for task 7
- 21:07 ● 7580000 fix(cli): review findings for task 9
- 21:07 ● f24ac84 fix(cli): review findings for task 10
- 21:07 ● b283cfd chore(journal): record commits
- 21:09 ● 024d48a fix(cli): review findings for task 8
- 21:09 ✎ Групове рев'ю хвиль 1–3: 10 знахідок + 3 у раунді 2, виправлено; Rulings: рядок «Plugin scripts live beside» у зведенні з журналом — свідомо; лапки в description — свідомо; parked: OpenCode-контекст без sessionID у chat.message лишається в спільній черзі
- 21:09 ● 6412445 fix(cli): review findings for task 9, round 2
- 21:09 ● b427edb chore(plan): tick wave 3
- 21:10 ● e13b9cd chore(journal): record wave 3 commits
- 21:17 ✎ Хвиля 4: CLI готовий, acceptance 8/8; Ruling: задача 11 віддана агенту, не inline (обсяг і контекст контролера); синтаксис npx skills remove не перевірено
- 21:17 ● fbed1a6 feat(cli): install, uninstall and status commands
- 21:17 ● 039563a chore(plan): tick wave 4
- 21:19 ● cc05b2d chore(journal): record wave 4 commits
- 21:25 ● e5366ef test(cli): pin behaviour before splitting complex functions
- 21:52 ● 28a5530 refactor(cli): crapper and dryer findings
- 21:53 ● 7d390d3 chore(journal): record refactor commit
- 21:57 ● 6cbd52d feat(ub-tools): codemaster languages report and bash support via kcov (#63)
- 21:57 ● 5274c8d feat(directory): skills-only plugin for the Claude plugin directory (#64)
- 21:57 ● 7028ddb chore(marketplace): move the full plugin into plugins/pasadena (#66)
- 21:57 ● 176633c merge: main with the plugin moved into plugins/pasadena
- 21:58 ● bb46aa9 chore(journal): record merge commit
- 22:25 ● c6319a5 fix(cli): whole-branch and security review findings
