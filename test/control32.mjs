import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Hub } from '../hub.js'
import { validateManagement } from '../console.js'

const channel = { id: 'c0123456789ab', name: 'A', baseURL: 'https://api.example.com/v1', enabled: true, selected: ['shared'],
  models: [{ id: 'shared', input: ['text'], contextWindow: 1000, maxTokens: 100 }] }
const group = { name: 'Shared', enabled: true, priority: 1, weight: 1, mode: 'round_robin',
  sticky: { enabled: false, ttlMs: 0 }, models: [
    { id: 'c0123456789ab/shared', channelId: 'c0123456789ab', enabled: true, weight: 1, priority: 1, concurrencyLimit: 0 },
  ], failure: { maxRetries: 1, cooldownMs: 1000 }, circuit: { failureThreshold: 3, cooldownMs: 1000 } }

test('route group publishes one DSH model and removes unknown fields', () => {
  const hub = Object.create(Hub.prototype)
  hub.state = { channels: [channel], groups: [] }
  const next = structuredClone(hub.state)
  hub.saveGroup(next, { ...group, accidentalSecret: 'never persist' })
  assert.equal(next.groups.length, 1)
  assert.equal('accidentalSecret' in next.groups[0], false)
  hub.state = next
  assert.deepEqual(hub.models().filter(model => model.id.startsWith('g')).map(model => model.id), [`${next.groups[0].id}/shared`])
})

test('alias preference controls DSH model publication without changing canonical models', () => {
  const hub = Object.create(Hub.prototype)
  hub.state = { channels: [{ ...channel, aliases: { shared: 'friendly' } }], groups: [],
    preferences: { aliasesEnabled: false } }
  assert.deepEqual(hub.models().map(model => model.id), ['c0123456789ab/shared'])
  hub.state.preferences.aliasesEnabled = true
  assert.deepEqual(hub.models().map(model => model.id), ['c0123456789ab/shared', 'c0123456789ab/friendly'])
})

test('group duplicate members publish once; removing selected model prunes stale members', async () => {
  const second = { ...channel, id: 'c1123456789ab', name: 'B' }
  const hub = Object.create(Hub.prototype)
  hub.state = { channels: [channel, second], groups: [{ ...group, id: 'g0123456789ab', models: [
    ...group.models, { ...group.models[0], id: 'c1123456789ab/shared', channelId: second.id },
  ] }] }
  assert.deepEqual(hub.models().filter(model => model.id.startsWith('g')).map(model => model.id), ['g0123456789ab/shared'])
  hub.state = { ...hub.state, revision: 0, port: 8789, auto: true, clientHash: '', keys: [] }
  hub.hostPort = 3088
  let stored
  hub.unit = { setGlobal: async value => { stored = structuredClone(value) } }
  const next = structuredClone(hub.state)
  next.channels[0].selected = []
  await hub.commit(next)
  assert.deepEqual(stored.groups[0].models.map(member => member.channelId), [second.id])
})

test('catalog commit prunes dangling aliases and route members safely', async () => {
  const hub = Object.create(Hub.prototype)
  const aliased = { ...channel, aliases: { shared: 'friendly' }, selected: ['shared'] }
  hub.state = { revision: 0, port: 8789, auto: true, clientHash: '', keys: [], channels: [aliased], groups: [{
    ...group, id: 'g0123456789ab', models: [{ ...group.models[0], enabled: true }],
  }] }
  hub.hostPort = 3088
  let stored
  hub.unit = { setGlobal: async value => { stored = structuredClone(value) } }
  const next = structuredClone(hub.state)
  next.channels[0].models = []
  next.channels[0].selected = ['shared']
  await hub.commit(next)
  assert.deepEqual(stored.channels[0].aliases, {})
  assert.deepEqual(stored.channels[0].selected, [])
  assert.deepEqual(stored.groups, [])
})

test('preference action persists bounded values without altering channel scopes', async () => {
  const hub = Object.create(Hub.prototype)
  hub.state = { revision: 0, port: 8789, auto: true, clientHash: '', keys: [], channels: [], groups: [],
    preferences: { maxBodyBytes: 16777216, firstByteTimeoutMs: 30000, aliasesEnabled: true, messagesEnabled: true,
      timeZone: 'Asia/Tokyo', retentionDays: 30, bodyMemoryBudgetBytes: 0 } }
  hub.hostPort = 3088
  hub.pending = Promise.resolve()
  hub.end = new AbortController()
  hub.gateway = { server: null, calls: new Set(), scheduler: { reset() {} } }
  let configured
  hub.metrics = { event() {}, configure: value => { configured = { ...value } }, snapshot: () => ({ stats: {}, summary: {}, groups: [], recent: [] }), events: () => [], history: () => [] }
  hub.gateway.started = null
  hub.gateway.port = null
  hub.gateway.scheduler.snapshot = () => ({ channels: [], healthSummary: {} })
  hub.view = filters => Hub.prototype.view.call(hub, filters)
  let stored
  hub.unit = { setGlobal: async value => { stored = structuredClone(value) } }
  const result = await hub.manage({ action: 'preferences', revision: 0, preferences: {
    maxBodyBytes: 1048576, firstByteTimeoutMs: 120000, aliasesEnabled: false, messagesEnabled: false,
  } }, true)
  assert.equal(result.ok, true)
  assert.deepEqual(stored.preferences, { maxBodyBytes: 1048576, firstByteTimeoutMs: 120000, aliasesEnabled: false, messagesEnabled: false,
    timeZone: 'Asia/Tokyo', retentionDays: 30, bodyMemoryBudgetBytes: 0 })
  assert.deepEqual(result.state.preferences, stored.preferences)
  assert.deepEqual(configured, stored.preferences)
  assert.deepEqual(validateManagement({ action: 'preferences', revision: 1, preferences: stored.preferences }).preferences, stored.preferences)
  assert.throws(() => validateManagement({ action: 'preferences', revision: 1, preferences: { ...stored.preferences, maxBodyBytes: 1 } }))
  const setBudget = await hub.manage({ action: 'preferences', revision: hub.state.revision,
    preferences: { bodyMemoryBudgetBytes: 1048576 } }, true)
  assert.equal(setBudget.ok, true)
  assert.equal(stored.preferences.bodyMemoryBudgetBytes, 1048576)
  const writesBefore = stored
  const invalid = await hub.manage({ action: 'preferences', revision: hub.state.revision, preferences: { maxBodyBytes: 2097152 } }, true)
  assert.equal(invalid.ok, false)
  assert.equal(invalid.code, 'request')
  assert.equal(stored, writesBefore, 'invalid partial budget update must not write storage')
})
