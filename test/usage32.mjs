import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Metrics } from '../metrics.js'
import { Gateway, digest } from '../gateway.js'
import { handleUsage } from '../usage.js'

function response() {
  return { headersSent: false, destroyed: false, writableEnded: false, writeHead(status, headers) { this.status = status; this.headers = headers; this.headersSent = true }, end(body) { this.body = body; this.writableEnded = true } }
}

test('metrics configuration applies IANA local day grouping and bounded retention', async () => {
  let saved
  const unit = { loadAll: async () => ({ global: structuredClone(saved) }), setGlobal: async value => { saved = structuredClone(value) } }
  const metrics = new Metrics(500, unit)
  await metrics.load()
  assert.deepEqual(metrics.configure({ timeZone: 'America/Los_Angeles', retentionDays: 1 }), { timeZone: 'America/Los_Angeles', retentionDays: 1 })
  const current = Date.now()
  metrics.record({ at: current - 1000, model: 'm', status: 200, keyId: 'k1111111111111111' })
  const expectedDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit' }).format(current - 1000)
  assert.equal(metrics.snapshot().groups.time[0].key, expectedDay)
  metrics.record({ at: current - 2 * 86400000, model: 'old', status: 500 })
  assert.equal(metrics.history().retained, 1)
  assert.throws(() => metrics.configure({ timeZone: '../etc/passwd', retentionDays: 1 }))
  assert.throws(() => metrics.configure({ timeZone: 'UTC', retentionDays: 366 }))
  await metrics.flush()
  const restored = new Metrics(500, unit); restored.configure({ timeZone: 'America/Los_Angeles', retentionDays: 1 }); await restored.load()
  assert.equal(restored.history().retained, 1)
})

test('configure before delayed load never overwrites legacy data; failed load never writes empty state', async () => {
  const legacy = { stats: { requests: 9, failed: 2, input: 7, output: 5 }, recent: [
    { at: Date.now() - 1000, model: 'legacy', status: 200, input: 7, output: 5, channelId: 'c111111111111' },
  ], events: [{ at: Date.now() - 500, type: 'start', status: 0, ms: 0, channelId: '', model: '' }] }
  let writes = 0
  let resolveLoad
  const delayedUnit = { loadAll: () => new Promise(resolve => { resolveLoad = resolve }), setGlobal: async () => { writes++ } }
  const metrics = new Metrics(500, delayedUnit)
  metrics.configure({ timeZone: 'UTC', retentionDays: 30 })
  const loading = metrics.load()
  await Promise.resolve()
  assert.equal(writes, 0)
  resolveLoad({ global: structuredClone(legacy) })
  await loading
  await metrics.flush()
  assert.equal(metrics.snapshot().stats.requests, 9)
  assert.equal(metrics.snapshot().recent[0].model, 'legacy')
  assert.equal(metrics.events()[0].type, 'start')
  assert.equal(writes, 0, 'no prune means no rewrite on load')

  let failedWrites = 0
  const broken = new Metrics(500, { loadAll: async () => { throw new Error('nope') }, setGlobal: async () => { failedWrites++ } })
  broken.configure({ timeZone: 'UTC', retentionDays: 30 })
  await broken.load()
  broken.record({ model: 'new', status: 200 })
  await broken.flush()
  assert.equal(failedWrites, 0)
  assert.equal(broken.history().error, true)
})

test('usage endpoints are read-only, bounded and isolate named client keys', async () => {
  const metrics = new Metrics(500)
  metrics.configure({ timeZone: 'UTC', retentionDays: 0 })
  metrics.record({ at: 1000, model: 'm1', channelId: 'c111111111111', keyId: 'k1111111111111111', status: 200, input: 3 })
  metrics.record({ at: 2000, model: 'm2', channelId: 'c222222222222', keyId: 'k2222222222222222', status: 503, input: 9 })
  metrics.record({ at: 2500, model: 'm3', channelId: 'c111111111111', keyId: 'k1111111111111111', status: 503, input: 2 })
  const gateway = { owner: { metrics } }
  const call = async (url, principal = { kind: 'client', keyId: 'k1111111111111111' }, method = 'GET') => {
    const res = response()
    const matched = await handleUsage({ gateway, req: { method, url }, res, principal })
    return { matched, res, body: res.body ? JSON.parse(res.body) : null }
  }
  const recent = await call('/usage/recent?from=0&to=3000&limit=100')
  assert.equal(recent.matched, true)
  assert.equal(recent.body.recent.length, 2)
  assert.equal(recent.body.recent[0].keyId, 'k1111111111111111')
  assert.equal(recent.body.range.timeZone, 'UTC')
  assert.deepEqual(recent.body.range.defaulted, { from: false, to: false })
  const filtered = await call('/v1/usage/recent?from=0&to=3000&model=m1&channelId=c111111111111&outcome=success')
  assert.equal(filtered.body.pagination.total, 1)
  assert.equal(filtered.body.recent[0].model, 'm1')
  const analytics = await call('/v1/usage/analytics?from=0&to=3000')
  assert.equal(analytics.body.summary.requests, 2)
  const failedOnly = await call('/usage?from=0&to=3000&outcome=failed')
  assert.equal(failedOnly.body.summary.requests, 1, 'only the requesting key own failed row is included')
  const ownFailure = async () => {
    const res = response()
    const matched = await handleUsage({ gateway, req: { method: 'GET', url: '/usage?from=0&to=3000&outcome=failed' }, res,
      principal: { kind: 'client', keyId: 'k2222222222222222' } })
    return { matched, body: JSON.parse(res.body) }
  }
  const failure = await ownFailure()
  assert.equal(failure.body.summary.requests, 1)
  assert.equal(failure.body.groups.status[0].key, 'failed')
  assert.equal(failure.body.performance.failed, 1)
  const ownMixedFailed = await call('/usage?from=0&to=3000&outcome=failed', { kind: 'client', keyId: 'k1111111111111111' })
  assert.equal(ownMixedFailed.body.summary.requests, 1)
  assert.equal(ownMixedFailed.body.summary.input, 2)
  assert.equal(ownMixedFailed.body.groups.status[0].requests, 1)
  assert.equal(ownMixedFailed.body.performance.failed, 1)
  const malformedKey = await call('/usage', { kind: 'client', keyId: undefined })
  assert.equal(malformedKey.res.status, 403)
  const internal = await call('/usage', { kind: 'internal' })
  assert.equal(internal.res.status, 403)
  const write = await call('/usage', { kind: 'client', keyId: 'k1111111111111111' }, 'POST')
  assert.equal(write.res.status, 405)
  const unknown = await call('/usage/not-found')
  assert.equal(unknown.matched, false)
})

test('real loopback gateway serves /v1/usage only to authenticated named keys', async t => {
  const first = 'usage-client-a-secret', second = 'usage-client-b-secret'
  const metrics = new Metrics(500)
  metrics.record({ at: Date.now(), model: 'm', channelId: 'c111111111111', keyId: 'k1111111111111111', status: 200, input: 5 })
  metrics.record({ at: Date.now(), model: 'm', channelId: 'c222222222222', keyId: 'k2222222222222222', status: 503, input: 8 })
  const owner = { state: { clientHash: '', channels: [], groups: [], keys: [
    { id: 'k1111111111111111', enabled: true, hash: digest(first), models: [] },
    { id: 'k2222222222222222', enabled: true, hash: digest(second), models: [] },
  ] }, metrics, models: () => [] }
  const gateway = new Gateway(owner)
  await gateway.open(0)
  t.after(() => gateway.close())
  const base = `http://127.0.0.1:${gateway.port}`
  const own = await fetch(`${base}/v1/usage/recent`, { headers: { authorization: `Bearer ${first}` } })
  assert.equal(own.status, 200)
  const ownBody = await own.json()
  assert.equal(ownBody.recent.length, 1)
  assert.equal(ownBody.recent[0].keyId, 'k1111111111111111')
  const other = await fetch(`${base}/usage?outcome=failed`, { headers: { 'x-api-key': second } })
  assert.equal(other.status, 200)
  const otherBody = await other.json()
  assert.equal(otherBody.summary.failed, 1)
  assert.equal(otherBody.recent[0].keyId, 'k2222222222222222')
  const unauthorized = await fetch(`${base}/v1/usage`)
  assert.equal(unauthorized.status, 401)
  const post = await fetch(`${base}/v1/usage`, { method: 'POST', headers: { authorization: `Bearer ${first}` } })
  assert.equal(post.status, 405)
})
