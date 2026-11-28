import { ParseError, type Adapter, type CommandSrc, type OutFile } from '../types.js';
import { HOOKS, hookCommand, isOurs } from '../hooks.js';
import { parseJsonObject, stringifyJson } from '../fsops.js';

const SETTINGS = '<settings>';

type Json = Record<string, unknown>;

function isObject(v: unknown): v is Json {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

// Removes our entries from every event. A group whose hooks are all ours goes
// away, a mixed group keeps its foreign entries, and an event array we emptied
// goes away. Everything else is returned as it was. `removed` counts our entries.
function withoutOurs(hooks: Json): { hooks: Json; removed: number } {
  const out: Json = {};
  let removed = 0;
  for (const [event, groups] of Object.entries(hooks)) {
    if (!Array.isArray(groups)) throw new ParseError(`cannot parse ${SETTINGS}: "hooks.${event}" is not an array`);
    const kept: unknown[] = [];
    for (const group of groups) {
      if (!isObject(group) || !Array.isArray(group.hooks)) {
        kept.push(group);
        continue;
      }
      const foreign = group.hooks.filter((h) => !(isObject(h) && isOurs(h.command)));
      removed += group.hooks.length - foreign.length;
      if (foreign.length === group.hooks.length) kept.push(group);
      else if (foreign.length > 0) kept.push({ ...group, hooks: foreign });
    }
    if (kept.length > 0 || groups.length === 0) out[event] = kept;
  }
  return { hooks: out, removed };
}

function hooksOf(o: Json): Json {
  const hooks = o.hooks ?? {};
  if (!isObject(hooks)) throw new ParseError(`cannot parse ${SETTINGS}: "hooks" is not an object`);
  return hooks;
}

// A markdown command file: YAML frontmatter, then the body. Values are written
// as JSON strings, which are valid double-quoted YAML scalars.
export function renderMarkdownCommand(c: CommandSrc, opts: { argumentHint: boolean }): string {
  return (
    `---\ndescription: ${JSON.stringify(c.description)}\n` +
    (opts.argumentHint && c.argumentHint !== undefined ? `argument-hint: ${JSON.stringify(c.argumentHint)}\n` : '') +
    `---\n${c.body}`
  );
}

export const claude: Adapter = {
  platform: 'claude',

  renderConfig(existing, scripts) {
    const o = parseJsonObject(existing, SETTINGS);
    const hooks = withoutOurs(hooksOf(o)).hooks;
    for (const h of HOOKS) {
      const groups = (hooks[h.event] ??= []) as unknown[];
      const entry: Json = { type: 'command', command: hookCommand('claude', scripts, h), timeout: h.timeout };
      if (h.async) entry.async = true;
      groups.push(h.matcher === undefined ? { hooks: [entry] } : { matcher: h.matcher, hooks: [entry] });
    }
    o.hooks = hooks;
    return stringifyJson(o);
  },

  removeConfig(existing) {
    if (existing === null) return null;
    const o = parseJsonObject(existing, SETTINGS);
    if (o.hooks === undefined) return existing;
    const { hooks, removed } = withoutOurs(hooksOf(o));
    if (removed === 0) return existing;
    if (Object.keys(hooks).length > 0) o.hooks = hooks;
    else delete o.hooks;
    return Object.keys(o).length === 0 ? null : stringifyJson(o);
  },

  renderCommands(cmds: CommandSrc[]): OutFile[] {
    return cmds.map((c) => ({ path: `${c.name}.md`, content: renderMarkdownCommand(c, { argumentHint: true }) }));
  },
};
