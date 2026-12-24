import assert from 'node:assert/strict'
import { once } from 'node:events'
import { test } from 'node:test'
import { Gateway, digest } from '../gateway.js'
import { Metrics } from '../metrics.js'

const namedToken = 'diagnostics33-external-token'
const namedId = 'k1234567890abcdef'
const channelId = 'c123456789abc'
const requestId = 'r1234567890abcdef'
const secret = 'DO_NOT_LEAK_SENTINEL_BODY_KEY_ERROR'

async function setup() {
  const metrics = new Metrics(500)
  const owner = {
    state: { clientHash: digest('legacy-client-token'), keys: [{ id: namedId, name: 'named', enabled: true,
      hash: digest(namedToken), models: [], channels: [] }], channels: [], groups: [] },
    metrics,
    models: () => [],
    key: async () => { throw new Error('local log route unexpectedly requested an upstream key') },
  }
  metrics.record({ at: 1700000000000, requestId, model: 'vendor/model', channelId, status: 503,
    input: 4, output: 2, keyId: namedId, body: secret, headers: { authorization: secret },
    apiKey: secret, error: secret, message: secret, rawError: secret })
  metrics.event('request-failure', { at: 1700000001000, requestId, model: 'vendor/model', channelId,
    status: 503, keyId: namedId, body: secret, headers: { authorization: secret }, message: secret, rawError: secret })
  // Simulate a malformed legacy/corrupt retained object too; the HTTP projection
  // must stay allowlisted instead of relying solely on Metrics' normalizer.
  metrics.recent.unshift({ at: 1700000002000, requestId, model: '=1+1', channelId, status: 200,
    input: 0, output: 0, keyId: namedId, body: secret, rawError: secret })
  metrics.recent.unshift({ at: 1700000003000, requestId, model: `${secret} private`, channelId, status: 200,
    input: 0, output: 0, keyId: namedId, body: secret })
  metrics.recent.unshift({ at: 1700000004000, requestId, model: 'https://user:password@example.invalid/secret', channelId, status: 200,
    input: 0, output: 0, keyId: namedId, body: secret })
  metrics.recent.unshift({ at: 1700000004500, requestId, model: 'x'.repeat(193), channelId, status: 200,
    input: 0, output: 0, keyId: namedId, body: secret })
  metrics._events.unshift({ at: 1700000005000, type: 'error', requestId, model: `${secret} private`, channelId,
    status: 500, body: secret, rawError: secret })
  metrics._events.unshift({ at: 1700000006000, type: 'error', requestId, model: 'https://example.invalid/private', channelId,
    status: 500, body: secret, rawError: secret })
  metrics._events.unshift({ at: 1700000006500, type: 'error', requestId, model: 'x'.repeat(193), channelId,
    status: 500, body: secret, rawError: secret })
  const gateway = new Gateway(owner)
  await gateway.open(0)
  return { gateway, owner, metrics, close: () => gateway.close() }
}

test('owner-only local logs and activity are bounded, redacted, and never call upstream', async t => {
  const env = await setup(); t.after(env.close)
  const base = `http://127.0.0.1:${env.gateway.port}`
  const internal = { authorization: `Bearer ${env.gateway.token}` }
  const external = { authorization: `Bearer ${namedToken}` }

  const denied = await fetch(`${base}/logs`, { headers: external })
  assert.equal(denied.status, 403)
  assert.equal((await denied.text()).includes(secret), false)
  const deniedExport = await fetch(`${base}/logs/export`, { headers: external })
  assert.equal(deniedExport.status, 403)
  const deniedActivity = await fetch(`${base}/activity/history`, { headers: external })
  assert.equal(deniedActivity.status, 403)

  const response = await fetch(`${base}/logs?from=1699999999000&to=1700000010000&limit=500`, { headers: internal })
  assert.equal(response.status, 200)
  assert.equal(response.headers.get('cache-control'), 'no-store')
  const payload = await response.json()
  assert.equal(payload.source, 'local-runtime')
  assert.equal(payload.upstreamProbed, false)
  assert.equal(payload.requests.length, 5)
  assert.equal(payload.events.length, 5)
  assert.ok(payload.requests.length <= 500 && payload.events.length <= 100)
  assert.ok(payload.requests.filter(row => row.model === '').length >= 3, 'invalid, URL-like, and long legacy request models are redacted')
  assert.ok(payload.events.filter(row => row.model === '').length >= 3, 'invalid, URL-like, and long legacy event models are redacted')
  const serialized = JSON.stringify(payload)
  assert.equal(serialized.includes(secret), false)
  assert.equal(serialized.includes(namedId), false, 'named Key ID is not part of local log output')
  assert.equal(serialized.includes('keyId'), false)
  assert.equal(serialized.includes('rawError'), false)
  assert.equal(serialized.includes('body'), false)

  const activity = await fetch(`${base}/activity/history?limit=1`, { headers: internal })
  assert.equal(activity.status, 200)
  const activityPayload = await activity.json()
  assert.equal(activityPayload.data.length, 1)
  assert.equal(JSON.stringify(activityPayload).includes(secret), false)
  assert.equal(JSON.stringify(activityPayload).includes(namedId), false)
  assert.equal(activityPayload.data[0].model, '', 'corrupt event model is redacted on activity history too')

  const exportResponse = await fetch(`${base}/logs/export`, { headers: internal })
  assert.equal(exportResponse.status, 200)
  assert.match(exportResponse.headers.get('content-type'), /^text\/csv; charset=utf-8$/)
  assert.match(exportResponse.headers.get('content-disposition'), /attachment; filename="workbuddy-logs\.csv"/)
  assert.equal(exportResponse.headers.get('cache-control'), 'no-store')
  const csv = await exportResponse.text()
  assert.ok(csv.startsWith('"at","type","requestId"'))
  assert.equal(csv.includes('=1+1'), false, 'strict model allowlist drops formula-like legacy values before export')
  assert.equal(csv.includes(secret), false)
  assert.equal(csv.includes(namedId), false)

  const post = await fetch(`${base}/logs`, { method: 'POST', headers: { ...internal, 'content-type': 'application/json' }, body: '{}' })
  assert.equal(post.status, 405)
  assert.equal(post.headers.get('cache-control'), 'no-store')
})

test('logs routes enforce bounded query ranges and pagination', async t => {
  const env = await setup(); t.after(env.close)
  const base = `http://127.0.0.1:${env.gateway.port}`
  const internal = { authorization: `Bearer ${env.gateway.token}` }
  for (const path of ['/logs?limit=501', '/logs?from=9&to=8', '/logs?limit=1&limit=2', '/activity/history?limit=101']) {
    const response = await fetch(`${base}${path}`, { headers: internal })
    assert.equal(response.status, 400, path)
  }
  assert.equal(env.metrics.recent.length <= 500, true)
  assert.equal(env.metrics.events().length <= 100, true)
})
