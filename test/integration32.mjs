import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { Gateway, digest } from '../gateway.js'

async function upstream(handler) {
  const server = createServer(handler)
  server.listen(0, '127.0.0.1'); await once(server, 'listening')
  return { baseURL: `http://127.0.0.1:${server.address().port}/v1`, close: async () => { const done = once(server, 'close'); server.close(); server.closeAllConnections(); await done } }
}
const token = 'offline-integration-key'
const ids = ['c111111111111', 'c222222222222']
const groupId = 'g111111111111'

async function harness(statusA, statusB = 200, { groups = [groupId], streamA = false } = {}) {
  const counts = [0, 0]
  const make = (status, index) => upstream((_req, res) => {
    counts[index]++
    if (streamA && index === 0) {
      res.setHeader('content-type', 'text/event-stream')
      res.end('data: {"id":"partial","object":"chat.completion.chunk","choices":[{"index":0,"delta":{"content":"partial"},"finish_reason":null}]}\n\n')
    } else if (status !== 200) { res.statusCode = status; res.end('fake provider failure') }
    else { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ id: 'ok', object: 'chat.completion', model: 'm', choices: [{ index: 0, message: { role: 'assistant', content: 'ok' }, finish_reason: 'stop' }] })) }
  })
  const providers = [await make(statusA, 0), await make(statusB, 1)]
  const channels = ids.map((id, i) => ({ id, name: `fake-${i}`, baseURL: providers[i].baseURL, enabled: true, protocol: 'openai',
    models: [{ id: 'm', input: ['text'], contextWindow: 100, maxTokens: 20 }], selected: ['m'], aliases: {} }))
  const namedKey = { id: 'k0123456789abcdef', name: 'fake', enabled: true, hash: digest(token), models: [], groups, created: 0 }
  const group = { id: groupId, enabled: true, mode: 'priority', strategy: 'priority', weight: 1, priority: 0, sticky: { enabled: false, ttlMs: 0 },
    models: ids.map((id, i) => ({ id: `${id}/m`, channelId: id, enabled: true, weight: 1, priority: 2 - i })),
    failure: { maxRetries: 1, cooldownMs: 0, initialBackoffMs: 0, maxBackoffMs: 0 }, circuit: { failureThreshold: 1, cooldownMs: 0 } }
  const owner = { state: { clientHash: '', keys: [namedKey], channels, groups: [group] }, metrics: { event() {}, record() {} }, models() { return [] }, async key(channel) { return `provider-secret-${channel.id}` } }
  const gateway = new Gateway(owner); await gateway.open(0)
  const send = (body, supplied = token) => fetch(`${gateway.baseURL}/chat/completions`, { method: 'POST', headers: { authorization: `Bearer ${supplied}`, 'content-type': 'application/json' }, body: JSON.stringify(body) })
  return { gateway, providers, counts, send, close: async () => { await gateway.close(); await Promise.all(providers.map(p => p.close())) } }
}

test('real HTTP group routing never retries 401/402/403/404/429 but retries explicitly allowed 502/503/504', async () => {
  for (const status of [401, 402, 403, 404, 429]) {
    const h = await harness(status)
    try {
      const r = await h.send({ model: `${groupId}/m`, messages: [{ role: 'user', content: 'offline' }] })
      assert.equal(r.status, status, `HTTP ${status}`)
      assert.deepEqual(h.counts, [1, 0], `HTTP ${status} must not cross-hop`)
    } finally { await h.close() }
  }
  for (const status of [502, 503, 504]) {
    const h = await harness(status)
    try {
      const r = await h.send({ model: `${groupId}/m`, messages: [{ role: 'user', content: 'offline' }] })
      assert.equal(r.status, 200, `HTTP ${status} should use configured same-group retry`)
      assert.deepEqual(h.counts, [1, 1], `HTTP ${status} retries exactly one authorized member`)
      assert.equal((await r.json()).choices[0].message.content, 'ok')
    } finally { await h.close() }
  }
})

test('group authorization prevents all provider calls for an unscoped key', async () => {
  const h = await harness(200, 200, { groups: [] })
  try {
    const r = await h.send({ model: `${groupId}/m`, messages: [{ role: 'user', content: 'offline' }] })
    assert.equal(r.status, 403)
    assert.deepEqual(h.counts, [0, 0])
  } finally { await h.close() }
})

test('a stream with emitted partial output is never replayed to another member', async () => {
  const h = await harness(200, 200, { streamA: true })
  try {
    const r = await h.send({ model: `${groupId}/m`, stream: true, messages: [{ role: 'user', content: 'offline' }] })
    assert.equal(r.status, 200)
    const reader = r.body.getReader()
    const first = await reader.read()
    assert.match(new TextDecoder().decode(first.value), /partial/)
    try { for (;;) { const next = await reader.read(); if (next.done) break } } catch {}
    assert.deepEqual(h.counts, [1, 0])
  } finally { await h.close() }
})

test('authentication fails before routing or any upstream HTTP request', async () => {
  const h = await harness(200, 200)
  try {
    const r = await h.send({ model: `${groupId}/m`, messages: [{ role: 'user', content: 'offline' }] }, 'wrong-offline-key')
    assert.equal(r.status, 401)
    assert.deepEqual(h.counts, [0, 0])
  } finally { await h.close() }
})
