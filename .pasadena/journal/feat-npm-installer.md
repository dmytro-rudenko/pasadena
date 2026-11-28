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
1. Building: план `docs/sdd/plans/2026-11-28-npm-installer.md` схвалено, 12 задач у 5 хвилях (0 → 1,4,5 → 2,3 → 6–10 → 11).
2. Ще нічого не реалізовано.
3. Далі: Wave 0 — `tools/npm-installer.acceptance.sh`, `bash tools/npm-installer.acceptance.sh` → `FAILED: 5`.
Зберегти без змін: поведінку `hooks/*.sh` без `PASADENA_PLATFORM` (усі наявні тести).

## Timeline

### 2026-11-28
- 19:37 ✎ codex-mode: explore
- 19:37 ✎ Задача B: shaping почато; скіли — через npx skills, наш CLI — хуки/команди/скрипти; гілка feat/npm-installer
- 19:51 ✎ Специфікацію задачі B узгоджено: спайк підтвердив Codex/Gemini/OpenCode, Cursor experimental; CLI запускає npx skills add з прив'язкою до тегу
- 19:51 ● 25c117e docs(spec): multi-platform npm installer for hooks, commands and scripts
- 19:51 ● 5c27b2c chore(journal): record spec commit
- 19:56 ⏸ pause · exit · HEAD=5c27b2c
