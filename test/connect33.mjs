import assert from 'node:assert/strict'
import { normalizeConfig, snippet } from '../web/connect.js'

const fallback = 'http://127.0.0.1:8789/v1'
for (const baseURL of [
  'https://example.invalid/v1',
  'http://192.168.1.5:8789/v1',
  'file:///tmp/gateway/v1',
  'not a URL',
]) {
  assert.equal(normalizeConfig({ baseURL, model: 'selected-model' }).baseURL, fallback)
}

const local = normalizeConfig({ baseURL: 'http://localhost:8789/v1/', model: 'group-id/model-id' })
assert.equal(local.baseURL, 'http://localhost:8789/v1')
const codex = snippet('codex-cli', local)
assert.match(codex, /OPENAI_BASE_URL='http:\/\/localhost:8789\/v1'/)
assert.match(codex, /OPENAI_API_KEY='<your gateway API key>'/)
assert.match(codex, /codex$/)
assert.doesNotMatch(codex, /group-id\/model-id/)

const claude = snippet('claude-code', local)
assert.match(claude, /ANTHROPIC_BASE_URL='http:\/\/localhost:8789'/)
assert.doesNotMatch(claude, /ANTHROPIC_BASE_URL=.*\/v1/)
assert.match(claude, /ANTHROPIC_API_KEY='<your gateway API key>'/)
assert.match(claude, /enable Messages and an enabled Anthropic-compatible channel/)
assert.doesNotMatch(claude, /group-id\/model-id/)
assert.doesNotMatch(claude, /\b(?:curl|fetch|axios)\b/)

const quoted = snippet('codex-cli', { baseURL: "http://127.0.0.1:8789/a'b/v1" })
assert.match(quoted, /OPENAI_BASE_URL='http:\/\/127\.0\.0\.1:8789\/a'\\''b\/v1'/)
assert.match(snippet('claude-code', { baseURL: 'https://outside.invalid/v1' }), /ANTHROPIC_BASE_URL='http:\/\/127\.0\.0\.1:8789'/)

console.log('connect33 static CLI snippet checks passed')
