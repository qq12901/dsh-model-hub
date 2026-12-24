import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { test } from 'node:test'
import { Gateway, digest } from '../gateway.js'

const model = 'vendor/model'
const groupId = 'g123456789abc'
const channelA = 'c111111111111'
const channelB = 'c222222222222'
const disabledChannel = 'c333333333333'

async function upstream() {
  const hits = []
  const server = createServer(async (req, res) => {
    let text = ''
    for await (const chunk of req) text += chunk
    hits.push({ body: JSON.parse(text), headers: req.headers })
    res.setHeader('content-type', 'application/json')
    res.end(JSON.stringify({ id: 'x', model, choices: [{ message: { role: 'assistant', content: 'ok' }, finish_reason: 'stop' }] }))
  })
  server.listen(0, '127.0.0.1'); await once(server, 'listening')
  return { url: `http://127.0.0.1:${server.address().port}/v1`, hits,
    close: async () => { const done = once(server, 'close'); server.close(); server.closeAllConnections(); await done } }
}

async function setup() {
  const a = await upstream(), b = await upstream()
  const client = 'diagnostic-named-key'
  const owner = { state: { clientHash: '', channels: [
    { id: channelA, name: 'A', enabled: true, baseURL: a.url, protocol: 'openai', models: [{ id: model }], selected: [model] },
    { id: channelB, name: 'B', enabled: true, baseURL: b.url, protocol: 'openai', models: [{ id: model }], selected: [model] },
    { id: disabledChannel, name: 'LocalOnly', enabled: false, baseURL: 'http://127.0.0.1:1/v1', protocol: 'openai',
      models: [{ id: 'secret-disabled-model' }], selected: [] },
  ], groups: [{ id: groupId, name: 'Route', enabled: true, mode: 'round_robin', sticky: { enabled: false, ttlMs: 0 },
    models: [
      { id: `${channelA}/${model}`, channelId: channelA, enabled: true, weight: 1, priority: 0, concurrencyLimit: 1 },
      { id: `${channelB}/${model}`, channelId: channelB, enabled: true, weight: 1, priority: 0, concurrencyLimit: 2 },
    ], failure: { maxRetries: 0, cooldownMs: 0 } }],
    keys: [{ id: 'k1111111111111111', name: 'diagnostic key', enabled: true, hash: digest(client), groups: [groupId],
      models: [`${channelA}/${model}`, `${channelB}/${model}`], channels: [channelA, channelB] }] },
    models: () => [], key: async channel => `upstream-${channel.id}`, metrics: { record() {}, event() {} } }
  const gateway = new Gateway(owner); await gateway.open(0)
  return { owner, client, gateway, a, b, close: async () => { await gateway.close(); await a.close(); await b.close() } }
}

test('authorized route explanation is passive, redacted, and does not move round-robin cursor', async t => {
  const env = await setup(); t.after(env.close)
  const base = `http://127.0.0.1:${env.gateway.port}`
  const auth = { authorization: `Bearer ${env.client}` }
  const url = `${base}/v1/routes/explain?model=${encodeURIComponent(`${groupId}/${model}`)}`
  const response = await fetch(url, { headers: auth })
  assert.equal(response.status, 200)
  const result = await response.json()
  assert.equal(result.upstreamProbed, false)
  assert.equal(result.source, 'local-configuration+passive-runtime')
  assert.equal(result.mode, 'round_robin')
  assert.equal(result.ambiguous, true)
  assert.deepEqual(result.candidates.map(row => row.canonicalId), [`${channelA}/${model}`, `${channelB}/${model}`])
  assert.deepEqual(result.candidates.map(row => row.concurrencyLimit), [1, 2])
  assert.ok(result.candidates.every(row => row.health.state === 'unknown'))
  assert.equal(env.a.hits.length + env.b.hits.length, 0, 'diagnostic must not contact providers')
  const health = await fetch(`${base}/v1/models/health`, { headers: auth })
  assert.equal(health.status, 200)
  const passive = await health.json()
  assert.equal(passive.upstreamProbed, false)
  assert.equal(passive.source, 'passive-runtime')
  assert.deepEqual(passive.data.map(row => row.canonicalId), [`${channelA}/${model}`, `${channelB}/${model}`])
  assert.ok(passive.data.every(row => row.health.state === 'unknown' && row.health.source === 'passive'))
  assert.equal(JSON.stringify(passive).includes('apiKey'), false)

  const inference = await fetch(`${base}/v1/chat/completions`, { method: 'POST', headers: {
    ...auth, 'content-type': 'application/json',
  }, body: JSON.stringify({ model: `${groupId}/${model}`, messages: [{ role: 'user', content: 'hi' }] }) })
  assert.equal(inference.status, 200, await inference.clone().text())
  assert.equal(env.a.hits.length, 1, 'diagnostic must not advance scheduler round-robin cursor')
  assert.equal(env.b.hits.length, 0)
  const afterOne = await (await fetch(`${base}/v1/models/health`, { headers: auth })).json()
  const firstHealth = afterOne.data.find(row => row.canonicalId === `${channelA}/${model}`)
  assert.equal(firstHealth?.health?.state, 'healthy', 'health is passive runtime state, not an upstream probe result')
  assert.equal(firstHealth?.health?.source, 'passive')
  const second = await fetch(`${base}/v1/chat/completions`, { method: 'POST', headers: {
    ...auth, 'content-type': 'application/json',
  }, body: JSON.stringify({ model: `${groupId}/${model}`, messages: [{ role: 'user', content: 'hi' }] }) })
  assert.equal(second.status, 200)
  assert.equal(env.b.hits.length, 1)
})

test('external keys cannot discover unselected/disabled models; internal disabled listing is local-only', async t => {
  const env = await setup(); t.after(env.close)
  const base = `http://127.0.0.1:${env.gateway.port}`
  const external = { authorization: `Bearer ${env.client}` }
  const hidden = await fetch(`${base}/v1/routes/explain?model=${disabledChannel}%2Fsecret-disabled-model`, { headers: external })
  assert.equal(hidden.status, 404)
  assert.equal((await hidden.text()).includes('secret-disabled-model'), false)
  const deniedList = await fetch(`${base}/v1/models/disabled`, { headers: external })
  assert.equal(deniedList.status, 403)
  assert.equal((await deniedList.text()).includes('secret-disabled-model'), false)

  const internal = { authorization: `Bearer ${env.gateway.token}` }
  const healthAlias = await fetch(`${base}/models/health`, { headers: internal })
  assert.equal(healthAlias.status, 200)
  assert.equal((await healthAlias.json()).data.length, 2)
  const list = await fetch(`${base}/v1/models/disabled`, { headers: internal })
  assert.equal(list.status, 200)
  const payload = await list.json()
  assert.equal(payload.source, 'local-configuration')
  assert.equal(payload.upstreamProbed, false)
  assert.equal(payload.data.some(row => row.modelId === 'secret-disabled-model' && row.state === 'channel_disabled'), true)
  assert.equal(env.a.hits.length + env.b.hits.length, 0)
})

test('diagnostic routes enforce GET and reject legacy unscoped clients', async t => {
  const env = await setup(); t.after(env.close)
  env.owner.state.clientHash = digest('legacy-unscoped-key')
  const base = `http://127.0.0.1:${env.gateway.port}`
  const post = await fetch(`${base}/v1/routes/explain?model=${encodeURIComponent(`${groupId}/${model}`)}`, {
    method: 'POST', headers: { authorization: `Bearer ${env.client}`, 'content-type': 'application/json' }, body: '{}',
  })
  assert.equal(post.status, 405)
  const legacy = await fetch(`${base}/v1/routes/explain?model=${encodeURIComponent(`${groupId}/${model}`)}`, {
    headers: { authorization: 'Bearer legacy-unscoped-key' },
  })
  assert.equal(legacy.status, 403)
})
