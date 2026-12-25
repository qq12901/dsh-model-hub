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
    const outcome = statuses.shift() ?? 200
    const status = typeof outcome === 'object' ? outcome.status : outcome
    if (status === 'empty') { res.setHeader('content-type', 'text/event-stream'); res.end(); return }
    if (status === 'hold') { res.setHeader('content-type', 'text/event-stream'); res.write('data: {"choices":[{"delta":{"content":"first"}}]}\n\n'); return }
    if (status === 'partial') { res.setHeader('content-type', 'text/event-stream'); res.end('data: {"id":"x","model":"offline-sample","choices":[{"delta":{"content":"first"},"finish_reason":null}]}\n\n'); return }
    if (status !== 200) { if (outcome?.retryAfter) res.setHeader('retry-after', outcome.retryAfter); res.statusCode = status; res.end('upstream failure'); return }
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

test('group Retry-After is honored and an over-budget delay never calls candidate B', async t => {
  const a = await upstream([{ status: 503, retryAfter: '999999' }]), b = await upstream([200])
  t.after(async () => { await a.close(); await b.close() })
  const key = 'retry-after-group-secret', ca = 'c111111111111', cb = 'c222222222222', groupId = 'g123456789abc'
  const owner = { state: { clientHash: '', channels: [
    { id: ca, enabled: true, baseURL: a.url, protocol: 'openai', models: [model], selected: [model.id] },
    { id: cb, enabled: true, baseURL: b.url, protocol: 'openai', models: [model], selected: [model.id] },
  ], groups: [{ id: groupId, enabled: true, mode: 'primary', models: [
    { id: `${ca}/${model.id}`, channelId: ca, enabled: true, priority: 2 },
    { id: `${cb}/${model.id}`, channelId: cb, enabled: true, priority: 1 },
  ], failure: { maxRetries: 1 } }], keys: [{ id: 'k1111111111111111', enabled: true, hash: digest(key), models: [`${ca}/${model.id}`, `${cb}/${model.id}`], channels: [ca, cb], groups: [groupId] }] },
  models: () => [], key: async channel => channel.id === ca ? 'upstream-a' : 'upstream-b', metrics: { record() {}, event() {} } }
  const gateway = new Gateway(owner); await gateway.open(0); t.after(() => gateway.close())
  const response = await fetch(`http://127.0.0.1:${gateway.port}/v1/chat/completions`, { method: 'POST',
    headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
    body: JSON.stringify({ model: `${groupId}/${model.id}`, messages: [{ role: 'user', content: 'hi' }] }) })
  assert.equal(response.status, 503)
  assert.equal(response.headers.get('retry-after'), '999999')
  assert.equal(a.hits.length, 1)
  assert.equal(b.hits.length, 0, 'candidate B must not receive a request before Retry-After')
})

test('non-group fallback preserves exact Retry-After and never calls fallback', async t => {
  const retryAfter = 'Fri, 25 Dec 2026 07:00:00 GMT'
  const a = await upstream([{ status: 503, retryAfter }]), b = await upstream([200])
  t.after(async () => { await a.close(); await b.close() })
  const key = 'retry-after-direct-secret', ca = 'c111111111111', cb = 'c222222222222'
  const owner = { state: { clientHash: '', channels: [
    { id: ca, enabled: true, baseURL: a.url, protocol: 'openai', fallbackId: cb, models: [model], selected: [model.id] },
    { id: cb, enabled: true, baseURL: b.url, protocol: 'openai', models: [model], selected: [model.id] },
  ], keys: [{ id: 'k1111111111111111', enabled: true, hash: digest(key), models: [], channels: [ca, cb] }] },
  models: () => [], key: async channel => channel.id === ca ? 'upstream-a' : 'upstream-b', metrics: { record() {} } }
  const gateway = new Gateway(owner); await gateway.open(0); t.after(() => gateway.close())
  const response = await fetch(`http://127.0.0.1:${gateway.port}/v1/chat/completions`, { method: 'POST',
    headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
    body: JSON.stringify({ model: `${ca}/${model.id}`, messages: [{ role: 'user', content: 'hi' }] }) })
  assert.equal(response.status, 503)
  assert.equal(response.headers.get('retry-after'), retryAfter)
  assert.equal(a.hits.length, 1)
  assert.equal(b.hits.length, 0)
})

async function pairedRoutes(t, outcomes, second = [200]) {
  const a = await upstream(outcomes), b = await upstream(second)
  const ca = 'c111111111111', cb = 'c222222222222', group = 'g123456789abc'
  const owner = { state: { channels: [a,b].map((server, index) => ({
    id: index ? cb : ca, enabled: true, protocol: 'openai', baseURL: server.url,
    models: [model], selected: [model.id], fallbackId: index ? '' : cb,
  })), groups: [{ id: group, enabled: true, mode: 'primary', models: [ca,cb].map((channelId,i) => ({
    channelId, id: `${channelId}/${model.id}`, enabled: true, priority: 2-i,
  })), failure: { maxRetries: 1, initialBackoffMs: 0 } }] }, key: async () => 'fixture-only' }
  const gateway = new Gateway(owner)
  await gateway.open(0)
  t.after(async () => { await gateway.close(); await a.close(); await b.close() })
  const send = (scope, stream = false) => fetch(`${gateway.baseURL}/chat/completions`, { method: 'POST',
    headers: { authorization: `Bearer ${gateway.token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ model: `${scope}/${model.id}`, stream, messages: [{ role:'user', content:'test' }] }) })
  return { a, b, ca, cb, group, gateway, state: owner.state, send }
}

test('malformed retry delays suppress both direct and group replay, even for Date.parse-compatible values', async t => {
  const f = await pairedRoutes(t, ['invalid', '1, 2'].map(retryAfter => ({ status:503, retryAfter })))
  for (const scope of [f.ca, f.group]) {
    const res = await f.send(scope)
    assert.equal(res.status, 503)
    assert.equal(res.headers.has('retry-after'), false)
    await res.text()
  }
  assert.equal(f.a.hits.length, 2)
  assert.equal(f.b.hits.length, 0)
})

test('disabled aliases cannot provide a different raw model on a fallback channel', async t => {
  const f = await pairedRoutes(t, [503])
  f.state.preferences = { aliasesEnabled: false }
  Object.assign(f.state.channels[1], { models: [{ ...model, id:'other' }], selected:['other'], aliases:{ other:model.id } })
  const res = await f.send(f.ca)
  assert.equal(res.status, 503)
  assert.equal(f.b.hits.length, 0)
  await res.text()
})

test('stream revocation stays active after first byte on the actual second hop', { timeout: 6000 }, async t => {
  const f = await pairedRoutes(t, [503, 503], ['hold','hold'])
  for (const scope of [f.group, f.ca]) {
    const res = await f.send(scope, true)
    const reader = res.body.getReader()
    assert.match(new TextDecoder().decode((await reader.read()).value), /first/)
    const [call] = f.gateway.calls
    assert.equal(call.channel, f.cb)
    if (scope === f.group) f.state.groups[0].models[1].enabled = false
    else f.gateway.cancel(f.cb)
    await assert.rejects(reader.read())
    await call.done
    assert.equal(call.controller.signal.aborted, true)
    assert.equal(f.gateway.calls.size, 0)
  }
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

test('aliasesEnabled=false hides aliases but retains channel prefixes in /v1/models', async t => {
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
