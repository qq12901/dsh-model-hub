import assert from 'node:assert/strict'
import { test } from 'node:test'
import { validateRate, validateRateDraft, validateRates, estimateUsage, canonicalModelForRow } from '../pricing.js'
import { validateManagement } from '../console.js'
import { Hub } from '../hub.js'
import { digest } from '../gateway.js'

const model = 'c0123456789ab/sample'
const rate = { model, inputPerMillion: 2, outputPerMillion: 4, currency: 'USD', updatedAt: 1700000000000 }

test('rate schema bounds, duplicate IDs, and per-currency usage estimates', () => {
  assert.deepEqual(validateRate(rate), rate)
  assert.throws(() => validateRate({ ...rate, inputPerMillion: Infinity }))
  assert.throws(() => validateRate({ ...rate, inputPerMillion: 1e9 + 1 }))
  assert.throws(() => validateRate({ ...rate, currency: 'usd' }))
  assert.throws(() => validateRates([rate, rate]))
  assert.throws(() => validateManagement({ action: 'rate-save', revision: 0, rate: { ...rate, other: 'secret' } }))
  const rates = [rate, { ...rate, model: 'c1123456789ab/sample', currency: 'EUR', inputPerMillion: 10, outputPerMillion: 0 }]
  const estimate = estimateUsage([
    { model, input: 1000000, output: 500000 },
    { model: 'c1123456789ab/sample', input: 2000000, output: 0 },
    { model: 'unknown', input: 5, output: 6 },
  ], rates, { channels: [
    { id: 'c0123456789ab', models: [{ id: 'sample' }], aliases: {} },
    { id: 'c1123456789ab', models: [{ id: 'sample' }], aliases: {} },
  ] })
  assert.deepEqual(estimate.bins.map(row => [row.currency, row.amount]), [['USD', 4], ['EUR', 20]])
  assert.deepEqual(estimate.unknown, { requests: 1, input: 5, output: 6 })
})

test('rate draft rejects blank fields and accepts explicit zero amounts', () => {
  assert.throws(() => validateRateDraft({ model, inputPerMillion: '', outputPerMillion: '1', currency: 'USD' }, 100))
  assert.throws(() => validateRateDraft({ model, inputPerMillion: '   ', outputPerMillion: '1', currency: 'USD' }, 100))
  assert.throws(() => validateRateDraft({ model, inputPerMillion: '0', outputPerMillion: '', currency: 'USD' }, 100))
  assert.throws(() => validateRateDraft({ model, inputPerMillion: 'NaN', outputPerMillion: '1', currency: 'USD' }, 100))
  assert.deepEqual(validateRateDraft({ model, inputPerMillion: '0', outputPerMillion: '0.0', currency: 'USD' }, 100),
    { model, inputPerMillion: 0, outputPerMillion: 0, currency: 'USD', updatedAt: 100 })
})

test('requested channel prefix, alias and route-group rows resolve only to one configured canonical model', () => {
  const channelId = 'c0123456789ab'
  const groupId = 'g123456789abc'
  const catalog = { channels: [{ id: channelId, prefix: 'pub', selected: ['raw/model', 'source'],
    models: [{ id: 'raw/model' }, { id: 'source' }], aliases: { source: 'friendly' } }],
  groups: [{ id: groupId, models: [{ id: `${channelId}/raw/model`, channelId, enabled: true }] }] }
  const canonical = `${channelId}/raw/model`
  assert.equal(canonicalModelForRow({ channelId, model: 'pub/raw/model' }, catalog), canonical)
  assert.equal(canonicalModelForRow({ channelId, model: `${channelId}/friendly` }, catalog), `${channelId}/source`)
  assert.equal(canonicalModelForRow({ channelId, model: `${groupId}/raw/model` }, catalog), canonical)
  assert.equal(canonicalModelForRow({ model: 'raw/model' }, catalog), null, 'bare model without executed channel is not guessed')
  assert.equal(canonicalModelForRow({ model: `${groupId}/raw/model` }, { channels: [...catalog.channels,
    { id: 'c1123456789ab', prefix: '', selected: ['raw/model'], models: [{ id: 'raw/model' }], aliases: {} }], groups: [{ id: groupId, models: [
    { id: canonical, channelId, enabled: true }, { id: 'c1123456789ab/raw/model', channelId: 'c1123456789ab', enabled: true },
  ] }] }), null, 'multiple group matches without executed channel remain unknown')
  const estimate = estimateUsage([
    { channelId, model: 'pub/raw/model', input: 1000000, output: 0 },
    { channelId, model: `${channelId}/friendly`, input: 0, output: 1000000 },
    { channelId, model: `${groupId}/raw/model`, input: 1000000, output: 0 },
    { model: 'raw/model', input: 1, output: 1 },
  ], [{ ...rate, model: canonical }, { ...rate, model: `${channelId}/source`, currency: 'EUR' }], catalog)
  assert.deepEqual(estimate.bins.map(bin => [bin.currency, bin.amount]).sort(([a], [b]) => a.localeCompare(b)), [['EUR', 4], ['USD', 4]])
  assert.deepEqual(estimate.unknown, { requests: 1, input: 1, output: 1 })
})

test('owner loopback console saves multi-currency rates through Hub storage and reloads; external APIs stay price-free', async t => {
  // Seed every field explicitly so Hub.init never falls back to its auto:true default.
  // Open the gateway on port 0 below so each Hub gets a fresh ephemeral listener.
  const disk = { hub: { revision: 0, port: 8789, auto: false, channels: [], clientHash: '', keys: [], groups: [], rates: [], preferences: {
    maxBodyBytes: 16777216, firstByteTimeoutMs: 30000, aliasesEnabled: true, messagesEnabled: true,
    timeZone: 'UTC', retentionDays: 0, bodyMemoryBudgetBytes: 0,
  } }, metrics: null }
  const unit = { async loadAll() { return { global: structuredClone(disk.hub) } }, async setGlobal(value) { disk.hub = structuredClone(value) }, async close() {} }
  const metricsUnit = { async loadAll() { return { global: structuredClone(disk.metrics) } }, async setGlobal(value) { disk.metrics = structuredClone(value) }, async close() {} }
  const credentials = new Map()
  const ctx = { webServer: { getOrigin: () => 'http://127.0.0.1:3088' },
    credentials: { async readRecord(name) { return credentials.get(name) || null }, async modifyRecord(name, fn) { credentials.set(name, await fn(credentials.get(name))) }, async deleteRecord(name) { credentials.delete(name) } },
    llm: { listProviders: () => [] }, emit() {}, piAiProviders: { register() { return Object.assign(() => {}, { replace() {} }) } } }
  const newHub = () => new Hub(ctx, unit, metricsUnit)
  const clientKey = 'named-client-key'
  let hub = newHub(); await hub.init(); await hub.gateway.open(0); assert.ok(hub.gateway.port > 0)
  t.after(async () => { if (hub.gateway.server) await hub.gateway.close() })
  let base = `http://127.0.0.1:${hub.gateway.port}`
  const post = (path, body, token) => fetch(base + path, { method: 'POST', headers: { origin: base, 'sec-fetch-site': 'same-origin', 'x-wb-console': '3', 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) })
  const login = async () => { const issued = hub.gateway.issueLogin(); const response = await post('/console/login', { code: issued.code }); assert.equal(response.status, 200); return (await response.json()).token }
  let token = await login()
  let result = await post('/console/manage', { action: 'add', revision: hub.state.revision, name: 'Local', baseURL: 'https://api.example.com/v1', apiKey: 'fixture-secret', manual: 'one-model two-model' }, token).then(r => r.json())
  assert.equal(result.ok, true); let state = result.state
  const channel = state.channels[0]
  const modelOne = `${channel.id}/one-model`, modelTwo = `${channel.id}/two-model`
  result = await post('/console/manage', { action: 'key-add', revision: state.revision, name: 'External', hash: digest(clientKey), models: [modelOne, modelTwo] }, token).then(r => r.json())
  assert.equal(result.ok, true); state = result.state; const namedKeyId = state.keys[0].id
  const firstRate = { ...rate, model: modelOne }
  const secondRate = { model: modelTwo, inputPerMillion: 10, outputPerMillion: 20, currency: 'EUR', updatedAt: Date.now() }
  for (const savedRate of [firstRate, secondRate]) {
    const response = await post('/console/manage', { action: 'rate-save', revision: state.revision, rate: savedRate }, token)
    assert.equal(response.status, 200); result = await response.json(); assert.equal(result.ok, true); state = result.state
  }
  hub.metrics.record({ at: Date.now(), model: modelOne, channelId: channel.id, input: 1000000, output: 500000, status: 200, keyId: namedKeyId })
  hub.metrics.record({ at: Date.now(), model: modelTwo, channelId: channel.id, input: 2000000, output: 0, status: 200, keyId: namedKeyId })
  await hub.metrics.flush()
  await hub.gateway.close()

  hub = newHub(); await hub.init(); await hub.gateway.open(0); assert.ok(hub.gateway.port > 0); base = `http://127.0.0.1:${hub.gateway.port}`
  token = await login()
  const ownerStatus = await post('/console/manage', { action: 'status', revision: hub.state.revision }, token).then(r => r.json())
  assert.deepEqual(ownerStatus.state.rates, [firstRate, secondRate])
  assert.deepEqual(ownerStatus.state.estimate.bins.map(bin => [bin.currency, bin.amount]).sort(([a], [b]) => a.localeCompare(b)), [['EUR', 20], ['USD', 4]])
  const modelResponse = await fetch(base + '/v1/models', { headers: { authorization: `Bearer ${clientKey}` } })
  assert.equal(modelResponse.status, 200)
  const publicModels = await modelResponse.json()
  assert.equal(publicModels.object, 'list')
  assert.ok(Array.isArray(publicModels.data))
  assert.ok(publicModels.data.length >= 2)
  for (const item of publicModels.data) {
    assert.equal(item.object, 'model')
    assert.equal(typeof item.id, 'string')
    assert.equal(typeof item.owned_by, 'string')
  }
  const usageResponse = await fetch(base + '/v1/usage', { headers: { authorization: `Bearer ${clientKey}` } })
  assert.equal(usageResponse.status, 200)
  const publicUsage = await usageResponse.json()
  assert.ok(publicUsage && typeof publicUsage === 'object' && !Array.isArray(publicUsage))
  assert.ok(Array.isArray(publicUsage.recent))
  assert.ok(publicUsage.summary && typeof publicUsage.summary === 'object')
  assert.ok(publicUsage.groups && typeof publicUsage.groups === 'object')
  assert.ok(publicUsage.performance && typeof publicUsage.performance === 'object')
  for (const body of [publicModels, publicUsage]) {
    const text = JSON.stringify(body)
    assert.equal(text.includes('inputPerMillion'), false)
    assert.equal(text.includes('estimate'), false)
    assert.equal(text.includes('USD'), false)
    assert.equal(text.includes('EUR'), false)
  }
})
