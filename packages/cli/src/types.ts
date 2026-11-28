export type Platform = 'claude' | 'codex' | 'gemini' | 'opencode' | 'cursor';
export const PLATFORMS: Platform[] = ['claude', 'codex', 'gemini', 'opencode', 'cursor'];

export type Scope = { kind: 'global' } | { kind: 'project'; dir: string };

// claudeConfigDir and codexHome replace ~/.claude and ~/.codex for global scope.
export interface Env { home: string; xdgDataHome?: string; xdgConfigHome?: string; claudeConfigDir?: string; codexHome?: string }

export interface Paths { data: string; scripts: string; manifest: string; config: string; commandsDir: string | null }

// body = text after frontmatter, as in .claude/commands
export interface CommandSrc { name: 'bazinga' | 'issue'; description: string; argumentHint?: string; body: string }

// path relative to commandsDir
export interface OutFile { path: string; content: string }

export interface Adapter {
  platform: Platform;
  renderConfig(existing: string | null, scripts: string): string; // throws ParseError on unparsable existing
  removeConfig(existing: string | null): string | null; // null → delete the file
  renderCommands(cmds: CommandSrc[]): OutFile[]; // [] for codex
}

export class ParseError extends Error {}
