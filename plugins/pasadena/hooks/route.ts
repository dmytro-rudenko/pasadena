import type { EngineInterface, Register, TurnStepInput } from 'claude-code'

type Level = 'low' | 'medium'

const EFFORT = new Map<string, Level>([
  ['pasadena:sheldon', 'medium'],
  ['pasadena:leonard', 'medium'],
  ['pasadena:leslie', 'medium'],
  ['pasadena:amy', 'medium'],
  ['pasadena:pasadena', 'low'],
  ['pasadena:raj', 'low'],
  ['pasadena:journal', 'low'],
  ['pasadena:wolowitz', 'low'],
  ['pasadena:penny', 'low'],
  ['pasadena:bernie', 'low'],
  ['pasadena:stuart', 'low'],
])
const HELPERS = new Set(['pasadena:raj', 'pasadena:journal'])
const MACHINE_ORIGINS = new Set<string>(['task-notification', 'peer', 'peer-send-message'])

let active: Level | null = null
let pending: { turnId: string; skill: string | undefined } | null = null

function activate(skill: string) {
  if (skill === 'security-review') {
    if (active !== null) active = 'medium'
    return
  }
  const level = EFFORT.get(skill)
  if (level === undefined || (active !== null && HELPERS.has(skill))) return
  active = level
}

function startRoute(skill: string | undefined) {
  pending = null
  active = null
  if (skill !== undefined) activate(skill)
}

async function isAuto(engine: EngineInterface, name: 'model' | 'effort') {
  const state = (await engine.env.get('XDG_STATE_HOME')) || `${await engine.env.get('HOME')}/.local/state`
  const text = await engine.fs.read(`${state}/pasadena/${name}-mode`).catch(() => '')
  return text.split('\n')[0] !== 'inherit'
}

async function routed(engine: EngineInterface, event: TurnStepInput, level: Level): Promise<TurnStepInput> {
  const toOpus = !/opus/i.test(event.model) && (await isAuto(engine, 'model'))
  const isPinned = Boolean(await engine.env.get('CLAUDE_CODE_EFFORT_LEVEL'))
  const hasEffort = toOpus || event.effort !== undefined
  const setEffort = hasEffort && !isPinned && (await isAuto(engine, 'effort'))
  return { ...event, ...(toOpus && { model: 'opus' }), ...(setEffort && { effort: level }) }
}

export const register: Register = on => {
  on('prompt.submit', (engine, event, next) => {
    if (!MACHINE_ORIGINS.has(event.origin.kind)) {
      const skill = event.command?.name
      if (event.turnId === undefined) startRoute(skill)
      else pending = { turnId: event.turnId, skill: EFFORT.has(skill ?? '') ? skill : pending?.skill }
    }
    return next(event)
  })

  on('session.end', (engine, event, next) => {
    startRoute(undefined)
    return next(event)
  })

  on('tool.call', { tool: 'Skill' }, async (engine, event, next) => {
    const result = await next(event)
    if (event.agentId === undefined && result.deny === undefined && result.isError !== true) activate(event.skill)
    return result
  })

  on('turn.step', async function* (engine, event, next) {
    let out = event
    const isMain = event.agentId === undefined
    if (isMain && pending !== null && event.turnId !== pending.turnId) startRoute(pending.skill)
    if (isMain && active !== null) {
      try {
        out = await routed(engine, event, active)
      } catch {
        out = event
      }
    }
    return yield* next(out)
  })
}
