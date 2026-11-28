# Privacy

Pasadena is a Claude Code plugin made of skills only: Markdown instructions that Claude follows inside your session. It has no hooks, no scripts, no local server and no server of its own, and it collects no telemetry.

## What stays on your machine

- **Project files.** The skills write only files in your project: the session journal in `.pasadena/journal/`, specs in `docs/sdd/specs/`, plans in `docs/sdd/plans/` and prototype decisions in `docs/sdd/proto/`. The journal lives on the task branch and is removed before merge.
- **Nothing else.** The plugin writes no logs, no caches and no files outside your project.

## What leaves your machine, and only through tools you already use

- **Claude Code.** Skills run inside your Claude Code session, under Anthropic's terms for your account.
- **GitHub CLI (optional).** If `gh` is installed, `sheldon`, `wolowitz`, `raj` and `/pasadena:issue` create draft pull requests, post progress comments and read issues with it, under your GitHub account.
- **Browser tools (optional).** If you have Playwright or Claude in Chrome set up, `bernie` and `stuart` drive them to check your running app, under their own terms.

Pasadena does not send data anywhere else.

## Contact

Questions or concerns: [open an issue](https://github.com/dmytro-rudenko/pasadena/issues/new/choose).
