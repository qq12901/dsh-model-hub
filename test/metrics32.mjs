import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Metrics } from '../metrics.js'
import { csvEscapeCell, matchingRequests, matchesCurrentModelFilter, shouldPreserveOpenScopeEditor } from '../web/operations.js'
import { validateManagement } from '../console.js'

test('attempt metrics retain only allowlisted fields and bounded diagnostics', () => {
  const metrics = new Metrics(2)
  const first = metrics.record({ at: Date.UTC(2026, 0, 2), model: 'alpha/model', durationMs: 35, status: 502,
    input: 4, output: 1, channelId: 'c0123456789ab', keyId: 'k0123456789abcdef', requestId: 'r0123456789abcdef', ttfb: 10,
    attempts: [{ at: Date.UTC(2026,0,2), attemptNo: 1, channelId: 'c0123456789ab', status: 429, ms: 12, waitMs: 800,
      channelState: 'cooldown', errorClass: 'rate_limit', secret: 'private text' }],
    kind: 'chat', failover: true, prompt: 'private prompt', apiKey: 'private credential', error: 'private error' })
  assert.deepEqual(Object.keys(first).sort(), ['at','attempts','channelId','failover','input','keyId','kind','model','ms','output','requestId','status','tokens','ttfb'])
  assert.equal(first.attempts[0].secret, undefined)
  assert.equal(first.attempts[0].waitMs, 800)
  assert.equal(metrics.snapshot({ groupBy: 'key' }).groups.key[0].key, 'k0123456789abcdef')
  assert.equal(metrics.snapshot({ keyId: 'k0123456789abcdef' }).summary.requests, 1)
  metrics.record({ at: Date.UTC(2026, 0, 3), model: 'beta', status: 200, input: 2, output: 3 })
  metrics.record({ at: Date.UTC(2026, 0, 4), model: 'gamma', status: 200 })
  assert.equal(metrics.history().retained, 2)
  assert.equal(metrics.snapshot({ from: Date.UTC(2026, 0, 3) }).summary.requests, 2)
  assert.equal(metrics.snapshot({ groupBy: 'status' }).groups.status.length, 1)
  assert.deepEqual(Object.keys(metrics.snapshot().groups).sort(), ['channel','model','status','time'], 'default grouping stays backward compatible')
  assert.equal(JSON.stringify(metrics.events()).includes('private'), false)
  assert.equal(JSON.stringify(metrics.snapshot()).includes('credential'), false)
})

test('503 to 200 failover attempts persist as a redacted correlated chain', async () => {
  let saved
  const unit = { loadAll: async () => ({ global: structuredClone(saved) }), setGlobal: async value => { saved = structuredClone(value) } }
  const metrics = new Metrics(500, unit)
  await metrics.load()
  const requestId = 'r0123456789abcdef'
  metrics.event('attempt-start', { requestId, attemptNo: 1, at: 100, channelId: 'c0123456789ab', model: 'm', channelState: 'healthy' })
  metrics.event('attempt-result', { requestId, attemptNo: 1, at: 200, channelId: 'c0123456789ab', model: 'm', status: 503, ms: 100, errorClass: 'upstream', responseText: 'must not persist' })
  metrics.event('attempt-start', { requestId, attemptNo: 2, at: 250, channelId: 'c11111111111', model: 'm', channelState: 'healthy', waitMs: 50 })
  metrics.event('attempt-result', { requestId, attemptNo: 2, at: 400, channelId: 'c11111111111', model: 'm', status: 200, ms: 150 })
  metrics.record({ requestId, at: 400, model: 'm', channelId: 'c11111111111', status: 200,
    attempts: [
      { at: 100, attemptNo: 1, channelId: 'c0123456789ab', status: 503, ms: 100, waitMs: 0, channelState: 'healthy', errorClass: 'upstream' },
      { at: 250, attemptNo: 2, channelId: 'c11111111111', status: 200, ms: 150, waitMs: 50, channelState: 'healthy' },
    ] })
  await metrics.flush()
  assert.deepEqual(metrics.snapshot().recent[0].attempts.map(item => item.status), [503, 200])
  assert.equal(metrics.snapshot().recent[0].attempts[1].waitMs, 50)
  assert.equal(metrics.events().filter(item => item.requestId === requestId).length, 5)
  assert.equal(JSON.stringify(saved).includes('must not persist'), false)
  const restored = new Metrics(500, unit); await restored.load()
  assert.deepEqual(restored.snapshot().recent[0].attempts.map(item => item.status), [503, 200])
  assert.equal(restored.events().filter(item => item.requestId === requestId).length, 5)
})

test('CSV cells neutralize formulas and flatten field line breaks', () => {
  assert.equal(csvEscapeCell('  =1+1'), `"'  =1+1"`)
  assert.equal(csvEscapeCell('\t@SUM(A1:A2)'), `"'\t@SUM(A1:A2)"`)
  assert.equal(csvEscapeCell('first\nsecond'), '"first second"')
  assert.equal(csvEscapeCell('say "hi"'), '"say ""hi"""')
})

test('matching export rows include all local matches, not just visible page', () => {
  const day1 = Date.UTC(2026, 0, 2, 12)
  const rows = [
    { at: day1, model: 'm1', channelId: 'c1', keyId: 'k1', status: 200 },
    { at: day1 + 1000, model: 'm1', channelId: 'c1', keyId: 'k2', status: 502 },
    { at: day1 + 86400000, model: 'm2', channelId: 'c2', status: 200 },
  ]
  assert.deepEqual(matchingRequests(rows, { model: 'm1', outcome: 'failed', search: 'special key' }, new Map([['c1','Channel']]), new Map([['k2','Special Key']])).map(row => row.keyId), ['k2'])
  assert.equal(matchingRequests(rows, { from: '2026-01-02', to: '2026-01-02' }).length, 2)
  assert.equal(matchingRequests(rows, { keyId: 'k2' }).length, 1)
  assert.equal(matchingRequests([{ time: '2026-01-02T12:00:00.000Z', model: 'm1' }], { from: '2026-01-02', to: '2026-01-02' }).length, 1)
  assert.doesNotThrow(() => validateManagement({ action: 'status', filters: { keyId: 'k2', groupBy: 'key' } }))
  assert.equal(matchesCurrentModelFilter('c0123456789ab/openai/gpt-4', '*/gpt-?'), true)
  assert.equal(matchesCurrentModelFilter('c0123456789ab/openai/gpt-4', '*/gpt-5'), false)
  assert.equal(shouldPreserveOpenScopeEditor([{ open: false }, { open: true }]), true)
  assert.equal(shouldPreserveOpenScopeEditor([{ open: false }]), false)
})
