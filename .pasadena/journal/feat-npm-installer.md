---
branch: feat/npm-installer
spec: docs/sdd/specs/2026-11-28-npm-installer.md
plan: -
codex-mode: explore
status: in-progress
started: 2026-11-28
---

## Goal
npm-пакет `pasadena` з CLI, який ставить хуки, команди й скрипти Pasadena для кількох платформ (Claude Code, Codex, OpenCode…); скіли ставить `npx skills add dmytro-rudenko/pasadena`. Готово, коли обидва кроки на кожній підтримуваній платформі дають робочий воркфлоу.

## Now
1. Shaping завершено: специфікацію написано, Builder check пройдено (1 питання до користувача: CLI сам запускає `npx skills add`; решту вирішено), чорновий PR відкрито.
2. Чекаємо на перегляд специфікації користувачем.
3. Далі: після схвалення — `leonard` пише план за `docs/sdd/specs/2026-11-28-npm-installer.md`.

## Timeline

### 2026-11-28
- 19:37 ✎ codex-mode: explore
- 19:37 ✎ Задача B: shaping почато; скіли — через npx skills, наш CLI — хуки/команди/скрипти; гілка feat/npm-installer
- 19:51 ✎ Специфікацію задачі B узгоджено: спайк підтвердив Codex/Gemini/OpenCode, Cursor experimental; CLI запускає npx skills add з прив'язкою до тегу
- 19:51 ● 25c117e docs(spec): multi-platform npm installer for hooks, commands and scripts
