import assert from 'node:assert/strict'
import { CLIENTS, normalizeConfig, snippet, estimateCost } from '../web/connect.js'

assert.equal(CLIENTS.length, 5)
assert.deepEqual(CLIENTS.map(row => row.id), ['python-openai', 'curl', 'node-openai', 'codex-cli', 'claude-code'])
assert.deepEqual(normalizeConfig({ baseURL: 'http://127.0.0.1:8789/v1/', model: 'demo' }), { baseURL: 'http://127.0.0.1:8789/v1', model: 'demo', keyPlaceholder: '<your gateway API key>' })
const cfg = normalizeConfig({ baseURL: 'http://127.0.0.1:8789/v1', model: 'demo' })
for (const client of CLIENTS) {
  const text = snippet(client.id, cfg)
  assert.match(text, client.id === 'claude-code' ? /127\.0\.0\.1:8789/ : /127\.0\.0\.1:8789\/v1/)
  if (!['codex-cli', 'claude-code'].includes(client.id)) assert.match(text, /demo/)
  assert.match(text, /<your gateway API key>/)
}
assert.match(snippet('codex-cli', cfg), /OPENAI_BASE_URL='http:\/\/127\.0\.0\.1:8789\/v1'/)
assert.match(snippet('claude-code', cfg), /ANTHROPIC_BASE_URL='http:\/\/127\.0\.0\.1:8789'/)
assert.match(snippet('claude-code', cfg), /Experimental: enable Messages/)
assert.match(snippet('claude-code', cfg), /ANTHROPIC_API_KEY='<your gateway API key>'/)
const cost = estimateCost({ promptTokens: 100, completionTokens: 50, requests: 2, promptRate: 1, completionRate: 2 })
assert.deepEqual(cost, { requests: 2, promptTokens: 200, completionTokens: 100, estimated: 0.0004, currency: 'USD', source: 'local-input-only' })
console.log('connect32 compatibility checks passed')
