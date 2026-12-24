import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { test } from 'node:test'
import { Gateway, digest } from '../gateway.js'
import { authorizeModel } from '../access.js'

const model = { id: 'offline-sample', input: ['text'], contextWindow: 4096, maxTokens: 1024 }
async function upstream(statuses) {
  const hits = []
  const server = createServer((req, res) => {
    hits.push(req.headers.authorization)
    const status = statuses.shift() ?? 200
    if (status === 'empty') { res.setHeader('content-type', 'text/event-stream'); res.end(); return }
    if (status === 'partial') { res.setHeader('content-type', 'text/event-stream'); res.end('data: {"id":"x","model":"offline-sample","choices":[{"delta":{"content":"first"},"finish_reason":null}]}\n\n'); return }
    if (status !== 200) { res.statusCode = status; res.end('upstream failure'); return }
    res.setHeader('content-type', req.headers.accept?.includes('text/event-stream') ? 'text/event-stream' : 'application/json')
    if (req.headers.accept?.includes('text/event-stream')) res.end('data: {"id":"x","model":"offline-sample","choices":[{"delta":{"content":"ok"},"finish_reason":"stop"}] }\n\ndata: [DONE]\n\n')
    else res.end(JSON.stringify({ id: 'x', model: 'offline-sample', choices: [{ message: { role: 'assistant', content: 'ok' }, finish_reason: 'stop' }] }))
  })
  server.listen(0, '127.0.0.1'); await once(server, 'listening')
  return { url: `http://127.0.0.1:${server.address().port}/v1`, hits, close: async () => { const done=once(server,'close'); server.close(); server.closeAllConnections(); await done } }
}

test('explicit group retries transient upstream status with per-hop credentials', async t => {
  const a = await upstream([503]), b = await upstream([200])
  t.after(async () => { await a.close(); await b.close() })
  const key = 'named-group-secret', rows = []
  const ca = 'c111111111111', cb = 'c222222222222', groupId = 'g123456789abc'
  const owner = {
    state: { clientHash: '', channels: [
      { id: ca, name: 'A', enabled: true, baseURL: a.url, protocol: 'openai', models: [model], selected: [model.id] },
      { id: cb, name: 'B', enabled: true, baseURL: b.url, protocol: 'openai', models: [model], selected: [model.id] },
    ], groups: [{ id: groupId, name: 'Fallbacks', enabled: true, mode: 'primary', models: [
      { id: `${ca}/${model.id}`, channelId: ca, enabled: true, priority: 2 },
      { id: `${cb}/${model.id}`, channelId: cb, enabled: true, priority: 1 },
    ], failure: { maxRetries: 1, cooldownMs: 0 } }], keys: [{ id: 'k1111111111111111', enabled: true, hash: digest(key), models: [`${ca}/${model.id}`, `${cb}/${model.id}`], channels: [ca, cb], groups: [groupId] }] },
    models() { return [{ id: `${groupId}/${model.id}`, name: 'offline-sample', input: ['text'], contextWindow: 4096, maxTokens: 1024 }] },
    key: async channel => channel.id === ca ? 'upstream-a' : 'upstream-b',
    metrics: { record: value => rows.push(value), event() {} },
  }
  const gateway = new Gateway(owner); await gateway.open(0); t.after(() => gateway.close())
  const base = `http://127.0.0.1:${gateway.port}`
  const listed = await (await fetch(base + '/v1/models', { headers: { authorization: `Bearer ${key}` } })).json()
  assert.equal(listed.data.filter(row => row.id === `${groupId}/${model.id}`).length, 1)
  const response = await fetch(base + '/v1/chat/completions', { method: 'POST', headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' }, body: JSON.stringify({ model: `${groupId}/${model.id}`, messages: [{ role: 'user', content: 'hi' }] }) })
  assert.equal(response.status, 200)
  assert.deepEqual(await response.json().then(v => v.choices[0].message.content), 'ok')
  assert.deepEqual(a.hits, ['Bearer upstream-a'])
  assert.deepEqual(b.hits, ['Bearer upstream-b'])
  assert.equal(rows.length, 1); assert.equal(rows[0].attempts.length, 2)
  assert.deepEqual(rows[0].attempts.map(row => row.status), [503, 200])
  assert.ok(rows[0].attempts[0].waitMs > 0, 'persist actual time spent between retry attempts')
})

test('explicit empty channel scope denies access while omitted legacy scope remains unrestricted', () => {
  const channel = { id: 'c111111111111', enabled: true, models: [model], selected: [model.id] }
  const state = { channels: [channel], keys: [
    { id: 'k1111111111111111', enabled: true, models: [], channels: [] },
    { id: 'k2222222222222222', enabled: true, models: [] },
  ] }
  assert.throws(() => authorizeModel(state, channel, `${channel.id}/${model.id}`, state.keys[0].id))
  assert.equal(authorizeModel(state, channel, `${channel.id}/${model.id}`, state.keys[1].id).modelId, model.id)
})

test('aliasesEnabled=false hides aliases and channel prefixes from /v1/models', async t => {
  const f = await upstream([200]), clientKey = 'alias-test-secret', channelId = 'c333333333333'
  const owner = { state: { clientHash: '', preferences: { aliasesEnabled: false }, channels: [{ id: channelId,
    name: 'C', enabled: true, baseURL: f.url, prefix: 'public', models: [model], selected: [model.id], aliases: { [model.id]: 'latest' } }], keys: [{ id: 'k3333333333333333', enabled: true, hash: digest(clientKey), models: [], channels: [channelId] }] },
    models: () => [], key: async () => 'upstream-c', metrics: { record() {} } }
  const gateway = new Gateway(owner); await gateway.open(0); t.after(async () => { await gateway.close(); await f.close() })
  const response = await fetch(`http://127.0.0.1:${gateway.port}/v1/models`, { headers: { authorization: `Bearer ${clientKey}` } })
  const ids = (await response.json()).data.map(row => row.id)
  assert.deepEqual(ids, [`${channelId}/${model.id}`, `public/${model.id}`])
  for (const requested of [`${channelId}/${model.id}`, `public/${model.id}`]) {
    const inference = await fetch(`http://127.0.0.1:${gateway.port}/v1/chat/completions`, { method: 'POST',
      headers: { authorization: `Bearer ${clientKey}`, 'content-type': 'application/json' },
      body: JSON.stringify({ model: requested, messages: [{ role: 'user', content: 'hi' }] }) })
    assert.equal(inference.status, 200, `${requested}: ${await inference.clone().text()}`)
  }
  const hiddenAlias = await fetch(`http://127.0.0.1:${gateway.port}/v1/chat/completions`, { method: 'POST',
    headers: { authorization: `Bearer ${clientKey}`, 'content-type': 'application/json' },
    body: JSON.stringify({ model: `${channelId}/latest`, messages: [{ role: 'user', content: 'hi' }] }) })
  assert.equal(hiddenAlias.status, 404)
})

test('SSE preflight retries 503 and an empty stream, but never replays after a first frame', async t => {
  const makeGateway = async (aStatuses, bStatuses, initialBackoffMs = 0) => {
    const a = await upstream(aStatuses), b = await upstream(bStatuses), key = 'stream-group-secret'
    const ca = 'c111111111111', cb = 'c222222222222', groupId = 'g123456789abc'
    const owner = { state: { clientHash: '', channels: [
      { id: ca, name: 'A', enabled: true, baseURL: a.url, protocol: 'openai', models: [model], selected: [model.id] },
      { id: cb, name: 'B', enabled: true, baseURL: b.url, protocol: 'openai', models: [model], selected: [model.id] },
    ], groups: [{ id: groupId, enabled: true, mode: 'primary', models: [
      { id: `${ca}/${model.id}`, channelId: ca, enabled: true, priority: 2 },
      { id: `${cb}/${model.id}`, channelId: cb, enabled: true, priority: 1 },
    ], failure: { maxRetries: 1, initialBackoffMs } }], keys: [{ id: 'k1111111111111111', enabled: true, hash: digest(key), models: [`${ca}/${model.id}`, `${cb}/${model.id}`], channels: [ca, cb], groups: [groupId] }] },
    models: () => [], key: async channel => channel.id === ca ? 'upstream-a' : 'upstream-b', metrics: { record() {}, event() {} } }
    const gateway = new Gateway(owner); await gateway.open(0)
    return { a, b, revoke: () => { owner.state.keys[0].enabled = false }, close: async () => { await gateway.close(); await a.close(); await b.close() }, request: () => fetch(`http://127.0.0.1:${gateway.port}/v1/chat/completions`, { method: 'POST', headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' }, body: JSON.stringify({ model: `${groupId}/${model.id}`, stream: true, messages: [{ role: 'user', content: 'hi' }] }) }) }
  }
  const statusRetry = await makeGateway([503], [200]); t.after(() => statusRetry.close())
  const statusResponse = await statusRetry.request(); const statusText = await statusResponse.text(); assert.equal(statusResponse.status, 200, `${statusText} hits=${statusRetry.a.hits.length},${statusRetry.b.hits.length}`); assert.match(statusText, /\[DONE\]/); assert.equal(statusRetry.b.hits.length, 1)
  const emptyRetry = await makeGateway(['empty'], [200]); t.after(() => emptyRetry.close())
  const emptyResponse = await emptyRetry.request(); assert.equal(emptyResponse.status, 200); assert.match(await emptyResponse.text(), /\[DONE\]/); assert.equal(emptyRetry.a.hits.length, 1); assert.equal(emptyRetry.b.hits.length, 1)
  const partial = await makeGateway(['partial'], [200]); t.after(() => partial.close())
  const partialResponse = await partial.request(); assert.equal(partialResponse.status, 200)
  const reader = partialResponse.body.getReader(); const firstFrame = await reader.read()
  assert.equal(firstFrame.done, false); assert.match(new TextDecoder().decode(firstFrame.value), /first/)
  try { for (;;) { const part = await reader.read(); if (part.done) break } } catch {}
  assert.equal(partial.b.hits.length, 0)
  const revoked = await makeGateway([503], [200], 5000); t.after(() => revoked.close())
  const pending = revoked.request()
  for (let i = 0; i < 50 && !revoked.a.hits.length; i++) await new Promise(resolve => setTimeout(resolve, 10))
  assert.equal(revoked.a.hits.length, 1); revoked.revoke()
  const stopped = await pending; assert.notEqual(stopped.status, 200); assert.equal(revoked.b.hits.length, 0)
})
