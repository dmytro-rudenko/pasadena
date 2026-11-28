import { parseJsonObject, stringifyJson } from '../fsops.js';
import { HOOKS, hookCommand, isOurs, type HookSpec } from '../hooks.js';
import { ParseError, type Adapter, type CommandSrc, type OutFile } from '../types.js';

const CONFIG = '<settings>';

type Json = Record<string, unknown>;

interface Placement { event: string; matcher?: string }

// Gemini CLI has no SubagentStart or StopFailure, and only the `session-end exit`
// SessionEnd hook applies; SessionStart sources are limited to those it emits.
function place(h: HookSpec): Placement | null {
  switch (h.event) {
    case 'SessionStart': {
      const sources = (h.matcher ?? '').split('|').filter((s) => ['startup', 'resume', 'clear'].includes(s));
      return { event: 'SessionStart', matcher: sources.join('|') };
    }
    case 'UserPromptSubmit':
      return { event: 'BeforeAgent' };
    case 'PostToolUse':
      return { event: 'AfterTool', matcher: 'run_shell_command' };
    case 'SessionEnd':
      return h.args === 'session-end exit' ? { event: 'SessionEnd' } : null;
    default:
      return null;
  }
}

function hooksOf(o: Json): Json {
  if (o.hooks === undefined) return {};
  if (o.hooks === null || typeof o.hooks !== 'object' || Array.isArray(o.hooks)) {
    throw new ParseError(`cannot parse ${CONFIG}: "hooks" must be an object`);
  }
  return o.hooks as Json;
}

function entryIsOurs(e: unknown): boolean {
  return isOurs((e as Json | null)?.command);
}

function hooksList(g: unknown): unknown {
  return g !== null && typeof g === 'object' ? (g as Json).hooks : undefined;
}

// One event's groups without our entries, or null when none of them held any.
// A group left without hooks goes; foreign groups are returned as they are.
function stripGroups(groups: unknown[]): unknown[] | null {
  let touched = false;
  const kept: unknown[] = [];
  for (const g of groups) {
    const list = hooksList(g);
    if (!Array.isArray(list) || !list.some(entryIsOurs)) {
      kept.push(g);
      continue;
    }
    touched = true;
    const rest = list.filter((e) => !entryIsOurs(e));
    if (rest.length > 0) kept.push({ ...(g as Json), hooks: rest });
  }
  return touched ? kept : null;
}

// Drops our entries; a group left without hooks goes too. Foreign groups are
// returned as they are. Returns true when anything was removed.
function strip(hooks: Json, dropEmpty: boolean): boolean {
  let changed = false;
  for (const [event, groups] of Object.entries(hooks)) {
    if (!Array.isArray(groups)) {
      throw new ParseError(`cannot parse ${CONFIG}: "hooks.${event}" must be an array`);
    }
    const kept = stripGroups(groups);
    if (kept === null) continue;
    changed = true;
    if (kept.length === 0 && dropEmpty) delete hooks[event];
    else hooks[event] = kept;
  }
  return changed;
}

function renderConfig(existing: string | null, scripts: string): string {
  const o = parseJsonObject(existing, CONFIG);
  const hooks = hooksOf(o);
  strip(hooks, false);
  for (const h of HOOKS) {
    const p = place(h);
    if (!p) continue;
    const list = hooks[p.event] === undefined ? [] : (hooks[p.event] as unknown[]);
    hooks[p.event] = list;
    list.push({
      ...(p.matcher ? { matcher: p.matcher } : {}),
      hooks: [
        {
          name: `pasadena-${h.script.replace(/\.sh$/, '')}-${h.args.split(' ')[0] || 'run'}`,
          type: 'command',
          command: hookCommand('gemini', scripts, h),
          timeout: h.timeout * 1000,
        },
      ],
    });
  }
  o.hooks = hooks;
  return stringifyJson(o);
}

function removeConfig(existing: string | null): string | null {
  const o = parseJsonObject(existing, CONFIG);
  if (o.hooks === undefined) return existing;
  const hooks = hooksOf(o);
  if (!strip(hooks, true)) return existing;
  if (Object.keys(hooks).length === 0) delete o.hooks;
  return Object.keys(o).length === 0 ? null : stringifyJson(o);
}

function tomlString(s: string): string {
  return s.replace(/[\\"\u0000-\u001f\u007f]/g, (c) => {
    switch (c) {
      case '\\': return '\\\\';
      case '"': return '\\"';
      case '\n': return '\\n';
      case '\r': return '\\r';
      case '\t': return '\\t';
      default: return `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`;
    }
  });
}

// Body of a multi-line basic string: backslashes and runs of quotes need escaping.
function tomlBody(s: string): string {
  return s.replace(/\\/g, '\\\\').replace(/"""/g, '""\\"');
}

function renderCommands(cmds: CommandSrc[]): OutFile[] {
  return cmds.map((c) => {
    const body = c.body.replace(/\$(?:0|ARGUMENTS)/g, '{{args}}').replace(/^\n+/, '').replace(/\n+$/, '');
    return {
      path: `${c.name}.toml`,
      content: `description = "${tomlString(c.description)}"\nprompt = """\n${tomlBody(body)}\n"""\n`,
    };
  });
}

export const gemini: Adapter = { platform: 'gemini', renderConfig, removeConfig, renderCommands };
