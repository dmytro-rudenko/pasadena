---
branch: feat/npm-installer
spec: docs/sdd/specs/2026-11-28-npm-installer.md
plan: docs/sdd/plans/2026-11-28-npm-installer.md
codex-mode: explore
status: in-progress
started: 2026-11-28
---

## Goal
npm-пакет `pasadena` з CLI, який ставить хуки, команди й скрипти Pasadena для кількох платформ (Claude Code, Codex, OpenCode…); скіли ставить `npx skills add dmytro-rudenko/pasadena`. Готово, коли обидва кроки на кожній підтримуваній платформі дають робочий воркфлоу.

## Now
1. Building: хвилі 0–2 закриті (`6ed8957`, `3561b79`, `d8714bc`); пакет збирається (`npm --prefix packages/cli run build`), 69 тестів зелені; acceptance → `FAILED: 4`.
2. Нічого не блокує. GROUP_BASE: 1f0fd18.
3. Далі: хвиля 3 — адаптери (задачі 6–10) паралельно, потім групове рев'ю хвиль 1–3 над `git diff 1f0fd18`.
Зберегти без змін: `skills/wolowitz/SKILL.md` < 20000 байт.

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
