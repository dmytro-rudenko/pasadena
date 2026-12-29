import { expect, mock, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'
import type { On } from 'claude-code'

type Sent = { model: string; effort: unknown }
type World = { modes?: Record<string, string>; env?: Record<string, string>; call?: object }

function world(on: On, { modes = {}, env = {}, call = { result: {} } }: World = {}) {
  const sent: Sent[] = []
  mock.env(on, { HOME: '/h', ...env })
  on('fs.read', (_$, event) => {
    const value = modes[event.path]
    return value === undefined ? { deny: 'ENOENT' } : { value }
  })
  on('prompt.submit', (_$, event) => ({ text: event.text }))
  on('tool.call', () => call as never)
  on('session.end', () => ({ sessionId: 's' }) as never)
  on('turn.step', async function* (_$, event) {
    sent.push({ model: event.model, effort: event.effort })
    return { turnId: event.turnId, index: event.index, answer: '', toolUses: [], stopReason: 'end_turn', usage: null }
  })
  return sent
}

const say = (engine: Engine, kind: string, extra: object = {}) =>
  engine.prompt.submit({ text: 'x', wait: false, origin: { kind }, ...extra } as never)
const typed = (engine: Engine, name: string) => say(engine, 'composer', { command: { name, args: '' } })
const call = (engine: Engine, skill: string, extra: object = {}) =>
  engine.tool.call({ tool: 'Skill', skill, ...extra } as never)
async function step(engine: Engine, extra: object = {}) {
  const stream = engine.turn.step({ turnId: 't', index: 0, model: 'claude-sonnet-5-6', effort: 'high', messageCount: 1, ...extra } as never)
  while (!(await stream.next()).done);
}

const MEDIUM = ['sheldon', 'leonard', 'leslie', 'amy']
const LOW = ['pasadena', 'raj', 'journal', 'wolowitz', 'penny', 'bernie', 'stuart']

test('the matrix holds for typed and called skills', async (engine, on) => {
  const sent = world(on)
  for (const skill of [...MEDIUM, ...LOW]) {
    const effort = MEDIUM.includes(skill) ? 'medium' : 'low'
    for (const run of [typed, call]) {
      await say(engine, 'composer')
      await run(engine, `pasadena:${skill}`)
      await step(engine)
      expect(sent.at(-1)).toEqual({ model: 'opus', effort })
    }
  }
})

test('no active skill or a foreign skill changes nothing', async (engine, on) => {
  const sent = world(on)
  await say(engine, 'composer')
  await step(engine)
  await call(engine, 'other:sheldon')
  await step(engine)
  await typed(engine, 'sheldon-notes')
  await step(engine)
  for (const request of sent) expect(request).toEqual({ model: 'claude-sonnet-5-6', effort: 'high' })
})

for (const [name, result] of [
  ['denied', { deny: 'no' }],
  ['failed', { isError: true, text: 'no', result: {} }],
] as const) {
  test(`a ${name} Skill call keeps the route as it was`, async (engine, on) => {
    const sent = world(on, { call: result })
    await typed(engine, 'pasadena:raj')
    await call(engine, 'pasadena:sheldon')
    await step(engine)
    expect(sent.at(-1)).toEqual({ model: 'opus', effort: 'low' })
  })
}

test('raj and journal keep the active skill, the last other skill wins', async (engine, on) => {
  const sent = world(on)
  await typed(engine, 'pasadena:pasadena')
  await call(engine, 'pasadena:sheldon')
  await call(engine, 'pasadena:raj')
  await call(engine, 'pasadena:journal')
  await step(engine)
  expect(sent.at(-1)?.effort).toBe('medium')
  await call(engine, 'pasadena:wolowitz')
  await step(engine)
  expect(sent.at(-1)?.effort).toBe('low')
})

test('security-review is medium only under an active skill', async (engine, on) => {
  const sent = world(on)
  await say(engine, 'composer')
  await call(engine, 'security-review')
  await step(engine)
  expect(sent.at(-1)?.effort).toBe('high')
  await call(engine, 'pasadena:wolowitz')
  await call(engine, 'security-review')
  await step(engine)
  expect(sent.at(-1)?.effort).toBe('medium')
  await call(engine, 'pasadena:wolowitz')
  await step(engine)
  expect(sent.at(-1)?.effort).toBe('low')
})

test('subagents are neither routed nor able to change the route', async (engine, on) => {
  const sent = world(on)
  await typed(engine, 'pasadena:wolowitz')
  await call(engine, 'pasadena:amy', { agentId: 'a1' })
  await step(engine, { agentId: 'a1' })
  expect(sent.at(-1)).toEqual({ model: 'claude-sonnet-5-6', effort: 'high' })
  await step(engine)
  expect(sent.at(-1)?.effort).toBe('low')
})

test('a user message ends the route, machine messages and mid-turn text keep it', async (engine, on) => {
  const sent = world(on)
  await typed(engine, 'pasadena:sheldon')
  for (const kind of ['task-notification', 'peer', 'peer-send-message']) await say(engine, kind)
  await say(engine, 'composer', { turnId: 't' })
  await step(engine)
  expect(sent.at(-1)?.effort).toBe('medium')
  for (const kind of ['composer', 'sdk', 'bridge', 'channel']) {
    await typed(engine, 'pasadena:sheldon')
    await say(engine, kind)
    await step(engine)
    expect(sent.at(-1)?.effort).toBe('high')
  }
})

test('a message typed mid-turn ends the route when the next turn starts', async (engine, on) => {
  const sent = world(on)
  await typed(engine, 'pasadena:sheldon')
  await say(engine, 'composer', { turnId: 't' })
  await step(engine)
  expect(sent.at(-1)?.effort).toBe('medium')
  await step(engine, { turnId: 'a1', agentId: 'a1' })
  await step(engine)
  expect(sent.at(-1)?.effort).toBe('medium')
  await step(engine, { turnId: 't2' })
  expect(sent.at(-1)?.effort).toBe('high')
  await call(engine, 'pasadena:raj')
  await step(engine, { turnId: 't3' })
  expect(sent.at(-1)?.effort).toBe('low')
})

test('a command typed mid-turn routes the next turn, not the running one', async (engine, on) => {
  const sent = world(on)
  await typed(engine, 'pasadena:sheldon')
  await say(engine, 'composer', { turnId: 't', command: { name: 'pasadena:raj', args: '' } })
  await step(engine)
  expect(sent.at(-1)?.effort).toBe('medium')
  await step(engine, { turnId: 't2' })
  expect(sent.at(-1)?.effort).toBe('low')
})

test('text typed after a mid-turn command keeps its route', async (engine, on) => {
  const sent = world(on)
  await say(engine, 'composer', { turnId: 't', command: { name: 'pasadena:sheldon', args: '' } })
  await say(engine, 'composer', { turnId: 't' })
  await say(engine, 'composer', { turnId: 't', command: { name: 'pasadena:effort', args: '' } })
  await step(engine, { turnId: 't2' })
  expect(sent.at(-1)).toEqual({ model: 'opus', effort: 'medium' })
  await say(engine, 'composer', { turnId: 't2', command: { name: 'pasadena:sheldon', args: '' } })
  await say(engine, 'composer', { turnId: 't2', command: { name: 'pasadena:raj', args: '' } })
  await step(engine, { turnId: 't3' })
  expect(sent.at(-1)?.effort).toBe('low')
})

test('a prompt from idle drops what was typed mid-turn', async (engine, on) => {
  const sent = world(on)
  await say(engine, 'composer', { turnId: 't', command: { name: 'pasadena:raj', args: '' } })
  await typed(engine, 'pasadena:sheldon')
  await step(engine, { turnId: 't2' })
  expect(sent.at(-1)?.effort).toBe('medium')
})

test('the end of a session ends the route', async (engine, on) => {
  const sent = world(on)
  await typed(engine, 'pasadena:sheldon')
  await engine.session.end({ reason: 'clear' } as never)
  await say(engine, 'task-notification')
  await step(engine)
  expect(sent.at(-1)?.effort).toBe('high')
})

test('a typed command replaces the active route', async (engine, on) => {
  const sent = world(on)
  await typed(engine, 'pasadena:sheldon')
  await typed(engine, 'pasadena:raj')
  await step(engine)
  expect(sent.at(-1)?.effort).toBe('low')
  await typed(engine, 'ship')
  await step(engine)
  expect(sent.at(-1)?.effort).toBe('high')
})

test('auto and junk in a mode file both mean auto', async (engine, on) => {
  const modes: Record<string, string> = {}
  const sent = world(on, { modes })
  await typed(engine, 'pasadena:raj')
  for (const text of ['auto\n', 'junk\n', '', ' inherit\n', 'inherit\r\n']) {
    modes['/h/.local/state/pasadena/model-mode'] = text
    modes['/h/.local/state/pasadena/effort-mode'] = text
    await step(engine)
    expect(sent.at(-1)).toEqual({ model: 'opus', effort: 'low' })
  }
})

test('each mode is honoured on its own', async (engine, on) => {
  const modes: Record<string, string> = { '/h/.local/state/pasadena/model-mode': 'inherit\n' }
  const sent = world(on, { modes })
  await typed(engine, 'pasadena:raj')
  await step(engine)
  expect(sent.at(-1)).toEqual({ model: 'claude-sonnet-5-6', effort: 'low' })
  delete modes['/h/.local/state/pasadena/model-mode']
  modes['/h/.local/state/pasadena/effort-mode'] = 'inherit\n'
  await step(engine)
  expect(sent.at(-1)).toEqual({ model: 'opus', effort: 'high' })
})

test('XDG_STATE_HOME locates the modes', async (engine, on) => {
  const sent = world(on, { env: { XDG_STATE_HOME: '/x' }, modes: { '/x/pasadena/model-mode': 'inherit' } })
  await typed(engine, 'pasadena:raj')
  await step(engine)
  expect(sent.at(-1)).toEqual({ model: 'claude-sonnet-5-6', effort: 'low' })
})

test('CLAUDE_CODE_EFFORT_LEVEL pins the effort, not the model', async (engine, on) => {
  const sent = world(on, { env: { CLAUDE_CODE_EFFORT_LEVEL: 'high' } })
  await typed(engine, 'pasadena:raj')
  await step(engine)
  expect(sent.at(-1)).toEqual({ model: 'opus', effort: 'high' })
})

test('a session on any Opus keeps its model', async (engine, on) => {
  const sent = world(on)
  await typed(engine, 'pasadena:raj')
  await step(engine, { model: 'claude-opus-5-5[1m]' })
  expect(sent.at(-1)).toEqual({ model: 'claude-opus-5-5[1m]', effort: 'low' })
})

test('effort is added to an effort-less model only when it moves to Opus', async (engine, on) => {
  const modes: Record<string, string> = {}
  const sent = world(on, { modes })
  await typed(engine, 'pasadena:raj')
  await step(engine, { effort: undefined })
  expect(sent.at(-1)).toEqual({ model: 'opus', effort: 'low' })
  modes['/h/.local/state/pasadena/model-mode'] = 'inherit'
  await step(engine, { effort: undefined })
  expect(sent.at(-1)?.effort).toBeUndefined()
})
