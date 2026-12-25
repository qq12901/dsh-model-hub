import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { Hub } from '../hub.js'

const channelId = 'c0123456789ab'
const groupId = 'g0123456789ab'
const model = { id: 'legacy-model', input: ['text'], contextWindow: 8192, maxTokens: 1024 }
const legacyState = () => ({
  revision: 7, port: 8789, auto: false, clientHash: 'a'.repeat(64),
  channels: [{ id: channelId, name: 'Legacy', baseURL: 'https://api.example.test/v1', enabled: true,
    protocol: 'openai', models: [structuredClone(model)], selected: ['legacy-model'], aliases: { 'legacy-model': 'legacy-alias' } }],
  keys: [],
})
function environment(initial) {
  const disk = { value: structuredClone(initial), writes: [] }
  const unit = { async loadAll() { return { global: structuredClone(disk.value) } },
    async setGlobal(value) { disk.value = structuredClone(value); disk.writes.push(structuredClone(value)) } }
  const ctx = { webServer: { getOrigin: () => 'http://127.0.0.1:3088' },
    credentials: { async readRecord() { return null }, async modifyRecord() {} } }
  return { disk, unit, ctx, newHub: () => new Hub(ctx, unit) }
}

test('legacy no-groups state migrates additively; restart is stable and selected models survive', async () => {
  const env = environment(legacyState())
  const first = env.newHub()
  await first.init()
  assert.deepEqual(first.state.groups, [])
  assert.deepEqual(first.state.rates, [])
  assert.equal(first.state.revision, 7)
  assert.equal(first.state.clientHash, 'a'.repeat(64))
  assert.deepEqual(first.state.channels[0].selected, ['legacy-model'])
  assert.equal(first.models().some(row => row.id === `${channelId}/legacy-model`), true)
  assert.equal(env.disk.writes.length, 1, 'only additive groups/rates migration is persisted')

  const second = env.newHub()
  await second.init()
  assert.deepEqual(second.state.channels[0].selected, ['legacy-model'])
  assert.deepEqual(second.state.rates, [])
  assert.equal(second.state.revision, 7)
  assert.equal(env.disk.writes.length, 1, 'repeated init must not rewrite or bump revision')
  assert.deepEqual(Object.keys(env.disk.value).sort(), ['auto', 'channels', 'clientHash', 'groups', 'keys', 'port', 'preferences', 'rates', 'revision'])
})

test('malformed persisted collections fail closed without writing an empty replacement', async () => {
  for (const [field, value] of [['groups', {}], ['rates', 'invalid'], ['keys', null], ['preferences', []]]) {
    const seed = { ...legacyState(), [field]: value }
    const env = environment(seed)
    await assert.rejects(env.newHub().init(), { code: 'storage' })
    assert.deepEqual(env.disk.value, seed)
    assert.equal(env.disk.writes.length, 0)
  }
})

test('catalog sync prunes stale aliases, selections and route members before reload', async () => {
  const state = legacyState()
  state.groups = [{ id: groupId, name: 'Pool', enabled: true, mode: 'primary', priority: 0, weight: 1,
    sticky: { enabled: false, ttlMs: 0 }, models: [{ id: `${channelId}/legacy-model`, channelId,
      modelId: 'legacy-model', enabled: true, weight: 1, priority: 0, concurrencyLimit: 0 }],
    failure: { maxRetries: 0, cooldownMs: 0 }, circuit: { failureThreshold: 2, cooldownMs: 1000 } }]
  const env = environment(state)
  const hub = env.newHub()
  await hub.init()
  // Exercise the real catalog-refresh path with an in-memory local fixture only.
  const server = createServer((_req, res) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"data":[{"id":"replacement-model","context_length":8192,"max_output_tokens":1024}]}') })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const baseURL = `http://127.0.0.1:${server.address().port}/v1`
  hub.state.channels[0].baseURL = baseURL
  hub.ctx.credentials.readRecord = async () => ({ kind: 'grant', payload: { url: baseURL, key: 'local-test-key' } })
  // The old selected model + alias are valid until sync replaces the local catalog.
  const sync = await hub.manage({ action: 'sync', id: channelId, revision: hub.state.revision }, true)
  await new Promise(resolve => server.close(resolve))
  assert.equal(sync.ok, true, JSON.stringify(sync))
  assert.deepEqual(hub.state.groups, [])
  assert.deepEqual(hub.state.channels[0].models.map(row => row.id), ['replacement-model'])
  assert.deepEqual(hub.state.channels[0].selected, [])
  assert.deepEqual(hub.state.channels[0].aliases, {})
  assert.equal(hub.state.revision, 8)
  assert.equal(env.disk.writes.length, 2)
  const again = env.newHub()
  await again.init()
  assert.deepEqual(again.state.groups, [])
  assert.equal(env.disk.writes.length, 2, 'reload must not rewrite persisted valid state')
})
