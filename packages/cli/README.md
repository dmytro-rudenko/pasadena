# pasadena

Installs the Pasadena hooks, commands and scripts for Claude Code, Codex, Gemini CLI,
OpenCode and Cursor. The skills themselves are installed by
[`npx skills`](https://github.com/vercel-labs/skills), which this CLI runs for you.

Prerequisites: Node.js 18.3 or later, and `bash`, `git` and `jq` on the `PATH` (the hooks
are bash scripts that call `git` and `jq`).

## Usage

```
npx pasadena install   --platform <p>[,<p>...] [--project] [--dry-run] [--no-skills] [--force]
npx pasadena uninstall --platform <p>[,<p>...] [--project]
npx pasadena status
npx pasadena --help | --version
```

`<p>` is one of `claude codex gemini opencode cursor`, or the aliases `claude-code` and
`gemini-cli` (the agent ids `npx skills` uses). `all` means all five. Without `--platform`,
the CLI asks for a numbered choice when stdin is a terminal; otherwise it exits with code 2
and `--platform is required`.

| Flag | Effect |
|---|---|
| `--platform <p>[,<p>...]` | Platforms to install or uninstall. |
| `--project` | Write into the current directory (`.claude/`, `.codex/`, `.gemini/`, `.opencode/`, `.cursor/`) instead of your home. Claude hooks go into `.claude/settings.local.json`, because they hold absolute paths to this machine. The CLI lists the files that hold such paths. |
| `--dry-run` | `install` only. Print `would create <path>` / `would modify <path>` and the Pasadena entries that would be added (for OpenCode, `would write plugin <path>`). Writes nothing and does not run `npx skills`. |
| `--no-skills` | Skip `npx skills add` and print the exact command to run by hand. |
| `--force` | Install for Claude even when the Pasadena Claude plugin is already installed (hooks would then run twice), and replace command files that Pasadena did not write. |

`status` reads the manifest. For each install it prints `<p> <global|project:<dir>> <version> ok`
when everything is in place, or otherwise one `<p> <global|project:<dir>> <version> missing <path>`
line for each missing part: the scripts directory, a config without the Pasadena entries, or a
command file.

Exit codes: `0` success, `1` a write failed, a foreign config or the manifest could not be
parsed (that file is left untouched), or `npx skills` failed, `2` bad arguments.

Running `install` again duplicates nothing. `uninstall` removes only the entries carrying the
Pasadena marker (a command that starts with `PASADENA_PLATFORM=`, or the
`# >>> pasadena >>>` block in Codex TOML) and the command files listed in the manifest. Configs
deleted by hand are skipped without an error.

Command files are never taken from you. The manifest records a sha256 of each command file
Pasadena writes. If `install` finds a command file that it did not write, or that changed
since it wrote it, it keeps the file, prints
`kept existing <path> (not written by pasadena; use --force to replace)` and still exits 0;
`--force` replaces it. `uninstall` deletes a command file only when it is unchanged since
install and inside that platform's commands directory, and otherwise prints `kept <path> …`.

## What goes where

- Scripts: `<data>/pasadena/<version>/hooks/*.sh` and `proto/*`, where `<data>` is
  `$XDG_DATA_HOME` or `~/.local/share` (a relative `XDG_DATA_HOME` or `XDG_CONFIG_HOME` is
  ignored). Installing a new version removes the old version's
  directory once nothing in the manifest refers to it.
- Manifest: `<data>/pasadena/manifest.json`.
- Commands: `bazinga` and `issue` only.
- Global Claude files go into `$CLAUDE_CONFIG_DIR` and global Codex files into `$CODEX_HOME`
  when those are set, instead of `~/.claude` and `~/.codex`.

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
npx --yes skills add dmytro-rudenko/pasadena#v<version> -y -a <agent-id>... [-g]
```

with `-y`, so it runs without prompting and without a terminal, `-g` for a global install
and without it for `--project`. Agent ids: claude →
`claude-code`, codex → `codex`, gemini → `gemini-cli`, opencode → `opencode`, cursor →
`cursor`. If that command fails, the hooks stay installed, the CLI prints the command to run
by hand and exits with code 1. If `skills add` rejects the `#v<version>` ref, run it with
`dmytro-rudenko/pasadena` alone. `uninstall` does not remove skills; it prints the command to
run by hand:

```
npx skills remove amy bernie journal leonard leslie pasadena penny raj sheldon stuart wolowitz -a <agent-id>... [-g]
```

If the full Pasadena Claude Code plugin is installed (a `pasadena@…` entry in
`~/.claude/plugins/installed_plugins.json` whose install path holds `hooks/claude-hooks.json`),
`install --platform claude` skips Claude with
`pasadena plugin already installed; hooks would run twice`, unless you pass `--force`. The
skills-only directory edition has no hooks and does not stop the install. When that file
cannot be read, or a `pasadena@…` entry has no install path, Claude is skipped with
`pasadena plugin may already be installed; use --force if it is the skills-only edition`.

## After installing

- **Codex and Gemini:** approve the hooks once with `/hooks` inside the agent.
- **Cursor:** experimental. The hook format is not verified, and neither is the commands location.

## Publishing

The skills are fetched from the GitHub tag `v<version>`. Before `npm publish` of version X,
the tag `vX` must already exist on GitHub, or `npx skills add` will fail for everyone who
installs that version. The version in `package.json` must equal the one in
`plugins/pasadena/.claude-plugin/plugin.json` and `.claude-plugin/marketplace.json`; the skill
tests check that they match.
