import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Metrics } from '../metrics.js'

test('metrics persistence is isolated, bounded, sanitized, and flushable', async () => {
  let config = { channels: [{ name: 'untouched' }] }
  let saved = null
  const unit = {
    loadAll: async () => ({ global: structuredClone(saved) }),
    setGlobal: async value => { saved = structuredClone(value) },
  }
  const metrics = new Metrics(500, unit)
  await metrics.load()
  metrics.record({ model: 'c0123456789ab/model-a', channelId: 'c0123456789ab', status: 200, input: 2, output: 3, ms: 9,
    ttfb: 4, kind: 'chat', failover: true, keyId: 'k0123456789abcdef', body: 'private body', apiKey: 'secret', url: 'https://secret.invalid' })
  metrics.record({ model: 'model-b', status: 200, keyId: 'k0123456789abcdef-hash', keyHash: 'private-hash', token: 'raw-token' })
  metrics.event('start', { status: 200, ms: 1, channelId: 'c0123456789ab', model: 'c0123456789ab/model-a', body: 'ignored' })
  metrics.event('unknown-user-content', { model: 'secret' })
  await metrics.flush()
  assert.deepEqual(config.channels, [{ name: 'untouched' }])
  assert.equal(metrics.history().persistent, true)
  assert.equal(metrics.history().retained, 2)
  assert.deepEqual(metrics.events().map(row => row.type), ['start', 'request-success', 'request-success'])
  assert.equal(JSON.stringify(saved).includes('secret'), false)
  assert.equal(JSON.stringify(saved).includes('raw-token'), false)
  assert.equal(JSON.stringify(saved).includes('private-hash'), false)
  assert.equal(saved.recent[0].keyId, undefined, 'invalid Key ID is stripped')
  assert.deepEqual(Object.keys(saved.recent[1]).sort(), ['at', 'channelId', 'failover', 'input', 'keyId', 'kind', 'model', 'ms', 'output', 'status', 'tokens', 'ttfb'])

  const restored = new Metrics(500, unit)
  await restored.load()
  assert.equal(restored.snapshot().stats.requests, 2)
  assert.equal(restored.snapshot().recent[1].ttfb, 4)
  assert.equal(restored.snapshot().recent[0].keyId, undefined)
  assert.equal(restored.snapshot().recent[1].keyId, 'k0123456789abcdef')
  for (let i = 0; i < 510; i++) restored.record({ model: 'm', status: 200 })
  assert.equal(restored.history().retained, 500)
  await restored.flush()
})

test('metrics reports storage failures without leaking error values', async () => {
  const metrics = new Metrics(500, {
    loadAll: async () => { throw new Error('credential-value') },
    setGlobal: async () => { throw new Error('credential-value') },
  })
  await metrics.load()
  metrics.record({ model: 'ok', status: 500 })
  await metrics.flush()
  assert.deepEqual(metrics.history(), { persistent: true, limit: 500, retained: 1, error: true })
  assert.equal(JSON.stringify(metrics.events()).includes('credential-value'), false)
})
