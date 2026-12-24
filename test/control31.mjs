import { test } from 'node:test'
import assert from 'node:assert/strict'
import { catalog, endpoint, resolveModel } from '../models.js'
import { Hub } from '../hub.js'

test('3.1 channel catalog keeps only positive capability evidence', () => {
  for (const [field, entry] of [
    ['supports_tool_calls', { supports_tool_calls: true }], ['tools', { tools: true }],
    ['capabilities.tool_calls', { capabilities: { tool_calls: true } }], ['capabilities.tools', { capabilities: { tools: true } }],
  ]) assert.equal(catalog([{ id: 'safe', ...entry }])[0].supports_tool_calls, true, field)
  for (const entry of [{ price: 0 }, { pricing: { prompt: 0 } }, { free: true }])
    assert.equal(catalog([{ id: 'safe', ...entry }])[0].free, true)
  for (const entry of [{}, { price: 1 }, { pricing: { prompt: 0.000001 } }, { free: 'unknown' }]) {
    const row = catalog([{ id: 'safe', ...entry, secret: 'never copy', api_key: 'never copy' }])[0]
    assert.equal(row.free, undefined)
    assert.equal(row.supports_tool_calls, undefined)
    for (const field of ['price', 'pricing', 'secret', 'api_key']) assert.equal(field in row, false)
  }
  for (const entry of [{ supports_tool_calls: false }, { tools: false }, { capabilities: { tools: false } }])
    assert.throws(() => catalog([{ id: 'no-tools', ...entry }]), /empty/)
})

test('explicit fixed provider endpoints are accepted, arbitrary paths are not', () => {
  assert.equal(endpoint('https://ark.cn-beijing.volces.com/api/v3'), 'https://ark.cn-beijing.volces.com/api/v3')
  assert.equal(endpoint('https://open.bigmodel.cn/api/paas/v4'), 'https://open.bigmodel.cn/api/paas/v4')
  assert.equal(endpoint('https://models.github.ai/inference'), 'https://models.github.ai/inference')
  assert.equal(endpoint('https://generativelanguage.googleapis.com/v1'), 'https://generativelanguage.googleapis.com/v1')
  assert.throws(() => endpoint('https://models.github.ai/inference/other'))
  assert.throws(() => endpoint('https://models.github.ai/inference?key=x'))
  assert.throws(() => endpoint('https://user:pass@models.github.ai/inference'))
})

test('model resolution retains original canonical ID across prefix and alias', () => {
  const channels = [{ id: 'c0123456789ab', prefix: 'team', enabled: true,
    models: [{ id: 'model-x', input: ['text'], contextWindow: 100, maxTokens: 20 }],
    selected: ['model-x'], aliases: { 'model-x': 'friendly' } }]
  for (const requestedId of ['c0123456789ab/model-x', 'team/model-x', 'team/friendly']) {
    assert.equal(resolveModel(channels, requestedId).canonicalId, 'c0123456789ab/model-x')
  }
})

test('routing and probe remain owner-only and require explicit confirmation', async () => {
  const hub = Object.create(Hub.prototype)
  hub.state = { revision: 0, channels: [], keys: [], clientHash: '' }
  hub.pending = Promise.resolve()
  hub.end = new AbortController()
  hub.view = () => ({ revision: 0 })
  assert.equal((await hub.manage({ action: 'routing', revision: 0 }, false)).code, 'denied')
})
