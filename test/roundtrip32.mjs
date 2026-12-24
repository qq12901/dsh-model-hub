import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { Hub } from '../hub.js'
import { digest } from '../gateway.js'
import { buildGroupPayload } from '../web/routing.js'

const modelId = 'shared-model'
const model = { id: modelId, input: ['text'], contextWindow: 4096, maxTokens: 1024 }

async function upstream(statuses, expectedKey) {
  const seen = []
  const server = createServer((req, res) => {
    seen.push({ path: req.url, auth: req.headers.authorization })
    assert.equal(req.headers.authorization, `Bearer ${expectedKey}`)
    const status = statuses.shift() ?? 200
    if (status !== 200) { res.writeHead(status, { 'content-type': 'application/json' }); res.end('{"error":{"message":"fixture failure"}}'); return }
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ id: 'fixture-response', model: modelId,
      choices: [{ message: { role: 'assistant', content: 'fixture-ok' }, finish_reason: 'stop' }] }))
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  return { url: `http://127.0.0.1:${server.address().port}/v1`, seen,
    close: async () => { const closed = once(server, 'close'); server.close(); server.closeAllConnections(); await closed } }
}

function environment() {
  const disk = { value: { revision: 0, port: 8789, auto: false, channels: [], clientHash: '', keys: [] }, writes: [] }
  const credentials = new Map()
  const unit = { async loadAll() { return { global: structuredClone(disk.value) } },
    async setGlobal(value) { disk.value = structuredClone(value); disk.writes.push(structuredClone(value)) } }
  const ctx = { webServer: { getOrigin: () => 'http://127.0.0.1:3088' },
    credentials: {
      async readRecord(name) { return credentials.get(name) ?? null },
      async modifyRecord(name, update) { credentials.set(name, await update(credentials.get(name))) },
      async deleteRecord(name) { credentials.delete(name) },
    },
    llm: { listProviders: () => [] }, emit() {},
    piAiProviders: { register() { return Object.assign(() => {}, { replace() {} }) } },
  }
  return { disk, unit, ctx, newHub: () => new Hub(ctx, unit) }
}

async function consoleSession(gateway) {
  const origin = `http://127.0.0.1:${gateway.port}`
  const login = gateway.issueLogin()
  const response = await fetch(`${origin}/console/login`, { method: 'POST', headers: {
    origin, 'x-wb-console': '3', 'content-type': 'application/json',
  }, body: JSON.stringify({ code: login.code }) })
  assert.equal(response.status, 200)
  return (await response.json()).token
}

async function manage(gateway, bearer, revision, action, payload = {}) {
  const origin = `http://127.0.0.1:${gateway.port}`
  const response = await fetch(`${origin}/console/manage`, { method: 'POST', headers: {
    origin, 'x-wb-console': '3', authorization: `Bearer ${bearer}`, 'content-type': 'application/json',
  }, body: JSON.stringify({ action, revision, ...payload }) })
  const result = await response.json()
  assert.equal(result.ok, true, `${action}: ${result.code || response.status}`)
  return result.state
}

test('routing form → console management → storage reload → one public model → A503/B200', async t => {
  const a = await upstream([503], 'upstream-a')
  const b = await upstream([200], 'upstream-b')
  t.after(async () => { await a.close(); await b.close() })
  const env = environment()
  let hub = env.newHub()
  await hub.init()
  await hub.gateway.open(0)
  let gateway = hub.gateway
  t.after(async () => { if (gateway.server) await gateway.close() })
  let bearer = await consoleSession(gateway)
  let state = await manage(gateway, bearer, hub.state.revision, 'add', {
    name: 'Fixture A', baseURL: a.url, apiKey: 'upstream-a', manual: modelId,
  })
  state = await manage(gateway, bearer, state.revision, 'add', {
    name: 'Fixture B', baseURL: b.url, apiKey: 'upstream-b', manual: modelId,
  })
  assert.equal(state.channels.length, 2)
  assert.deepEqual(state.channels.map(channel => channel.models.map(row => row.id)), [[modelId], [modelId]])

  const localKey = 'roundtrip-local-client-key'
  state = await manage(gateway, bearer, state.revision, 'key-add', {
    name: 'Roundtrip client', hash: digest(localKey), models: state.channels.map(channel => `${channel.id}/${modelId}`),
  })
  const candidates = state.channels.map(channel => ({ id: `${channel.id}/${modelId}`, channelId: channel.id }))
  const group = buildGroupPayload({}, { name: 'Roundtrip pool', mode: 'primary', maxRetries: 1,
    initialBackoffMs: 1, maxBackoffMs: 10, models: candidates.map((candidate, index) => ({ ...candidate,
      enabled: true, weight: 1, priority: 2 - index, concurrencyLimit: 0 })) }, candidates)
  state = await manage(gateway, bearer, state.revision, 'group-save', { group })
  const savedGroup = state.routeGroups.find(row => row.name === 'Roundtrip pool')
  assert.ok(savedGroup)
  const key = state.keys.find(row => row.name === 'Roundtrip client')
  state = await manage(gateway, bearer, state.revision, 'key-scope', {
    id: key.id, models: state.channels.map(channel => `${channel.id}/${modelId}`),
    groups: [savedGroup.id], channels: state.channels.map(channel => channel.id),
  })
  assert.deepEqual(state.keys.find(row => row.id === key.id).groups, [savedGroup.id])
  assert.equal(env.disk.value.routeGroups, undefined, 'route groups persist in config as groups, not stats view fields')
  assert.equal(env.disk.value.groups.length, 1)

  await gateway.close()
  hub = env.newHub()
  await hub.init()
  assert.equal(hub.state.revision, state.revision)
  assert.equal(hub.state.groups[0].id, savedGroup.id)
  await hub.gateway.open(0)
  gateway = hub.gateway
  bearer = await consoleSession(gateway)

  const base = `http://127.0.0.1:${gateway.port}`
  const listing = await fetch(`${base}/v1/models`, { headers: { authorization: `Bearer ${localKey}` } })
  assert.equal(listing.status, 200)
  const ids = (await listing.json()).data.map(row => row.id)
  assert.equal(ids.filter(id => id === `${savedGroup.id}/${modelId}`).length, 1)
  assert.equal(new Set(ids).size, ids.length)

  const result = await fetch(`${base}/v1/chat/completions`, { method: 'POST', headers: {
    authorization: `Bearer ${localKey}`, 'content-type': 'application/json',
  }, body: JSON.stringify({ model: `${savedGroup.id}/${modelId}`, messages: [{ role: 'user', content: 'loopback fixture only' }] }) })
  assert.equal(result.status, 200, await result.clone().text())
  assert.equal((await result.json()).choices[0].message.content, 'fixture-ok')
  assert.equal(a.seen.length, 1)
  assert.equal(b.seen.length, 1)
  assert.deepEqual(hub.metrics.recent[0].attempts.map(attempt => attempt.status), [503, 200])
})
