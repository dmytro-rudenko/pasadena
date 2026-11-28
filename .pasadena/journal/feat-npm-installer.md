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
1. Building: хвиля 0 закрита; `bash tools/npm-installer.acceptance.sh` → `FAILED: 5` (N2, N3, N8 зелені).
2. Нічого не блокує.
3. Далі: хвиля 1 — задачі 1 (scaffold `packages/cli`), 4 (`hooks/emit.sh`), 5 (імена скілів) паралельно.
Зберегти без змін: поведінку `hooks/*.sh` без `PASADENA_PLATFORM`.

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
