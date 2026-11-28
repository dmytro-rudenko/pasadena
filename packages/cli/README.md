# pasadena

Installs the Pasadena hooks, commands and scripts for Claude Code, Codex, Gemini CLI,
OpenCode and Cursor. The skills themselves are installed by
[`npx skills`](https://github.com/vercel-labs/skills), which this CLI runs for you.

## Usage

```
npx pasadena install   --platform <p>[,<p>...] [--project] [--dry-run] [--no-skills] [--force]
npx pasadena uninstall --platform <p>[,<p>...] [--project]
npx pasadena status
```

`<p>` is one of `claude codex gemini opencode cursor`, or the aliases `claude-code` and
`gemini-cli` (the agent ids `npx skills` uses). `all` means all five. Without `--platform`,
the CLI asks for a numbered choice when stdin is a terminal; otherwise it exits with code 2
and `--platform is required`.

| Flag | Effect |
|---|---|
| `--platform <p>[,<p>...]` | Platforms to install or uninstall. |
| `--project` | Write into the current directory (`.claude/`, `.codex/`, `.gemini/`, `.opencode/`, `.cursor/`) instead of your home. Claude hooks go into `.claude/settings.local.json`, because they hold absolute paths to this machine. The CLI lists the files that hold such paths. |
| `--dry-run` | Print `would create <path>` / `would modify <path>` and the Pasadena entries that would be added. Writes nothing and does not run `npx skills`. |
| `--no-skills` | Skip `npx skills add` and print the exact command to run by hand. |
| `--force` | Install for Claude even when the Pasadena Claude plugin is already installed (hooks would then run twice). |

`status` reads the manifest and prints one line per install:
`<p> <global|project:<dir>> <version> ok|missing <path>`.

Exit codes: `0` success, `1` a write failed, a foreign config could not be parsed (that file is
left untouched), or `npx skills` failed, `2` bad arguments.

Running `install` again duplicates nothing. `uninstall` removes only the entries carrying the
Pasadena marker (a command that starts with `PASADENA_PLATFORM=`, or the
`# >>> pasadena >>>` block in Codex TOML) and the files listed in the manifest. Configs
deleted by hand are skipped without an error.

## What goes where

- Scripts: `<data>/pasadena/<version>/hooks/*.sh` and `proto/*`, where `<data>` is
  `$XDG_DATA_HOME` or `~/.local/share`. Installing a new version removes the old version's
  directory once nothing in the manifest refers to it.
- Manifest: `<data>/pasadena/manifest.json`.
- Commands: `bazinga` and `issue` only.

| Platform | Hook config | Events (ours → theirs) | Commands |
|---|---|---|---|
| Claude Code | `settings.json` → `hooks` | 1:1 | `commands/*.md` |
| Codex 0.172.0 | `config.toml` → `[[hooks.<Event>]]` / `[[hooks.<Event>.hooks]]` | SessionStart, UserPromptSubmit, PostToolUse, SessionEnd, SubagentStart; no StopFailure | none |
| Gemini CLI 0.71.1 | `settings.json` → `hooks.<Event>` | SessionStart; UserPromptSubmit → BeforeAgent; PostToolUse → AfterTool; SessionEnd; no StopFailure or SubagentStart | `commands/*.toml` |
| OpenCode 1.19.6 | JS plugin `plugin/pasadena.js` (global: `$XDG_CONFIG_HOME/opencode`; project: `.opencode/`) | `session.created`, `chat.message`, `tool.execute.after`, `session.deleted` | `command/*.md` |
| Cursor (experimental) | `~/.cursor/hooks.json` | sessionStart, afterShellExecution | `.cursor/commands/*.md` |

## Relationship to `npx skills`

`install` runs, once for all chosen platforms:

```
npx --yes skills add dmytro-rudenko/pasadena#v<version> -a <agent-id>... [-g]
```

with `-g` for a global install and without it for `--project`. Agent ids: claude →
`claude-code`, codex → `codex`, gemini → `gemini-cli`, opencode → `opencode`, cursor →
`cursor`. If that command fails, the hooks stay installed, the CLI prints the command to run
by hand and exits with code 1. If `skills add` rejects the `#v<version>` ref, run it with
`dmytro-rudenko/pasadena` alone. `uninstall` does not remove skills; it prints the
`npx skills remove …` command to run by hand.

If the Pasadena Claude Code plugin is installed (`pasadena@…` in
`~/.claude/plugins/installed_plugins.json`), `install --platform claude` skips Claude with
`pasadena plugin already installed; hooks would run twice`, unless you pass `--force`.

## After installing

- **Codex and Gemini:** approve the hooks once with `/hooks` inside the agent.
- **Cursor:** experimental. The hook format is not verified, and neither is the commands location.

## Publishing

The skills are fetched from the GitHub tag `v<version>`. Before `npm publish` of version X,
the tag `vX` must already exist on GitHub, or `npx skills add` will fail for everyone who
installs that version. `package.json` is the only place the version is set.
