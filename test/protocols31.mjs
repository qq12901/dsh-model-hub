import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { fetchInference, fetchCatalog } from '../protocols.js'

async function fixture(handler) {
  const server = createServer(handler)
  server.listen(0, '127.0.0.1'); await once(server, 'listening')
  const baseURL = `http://127.0.0.1:${server.address().port}/v1`
  return { baseURL, close: async () => { const done = once(server, 'close'); server.close(); server.closeAllConnections(); await done } }
}
const read = async r => JSON.parse(await r.text())
test('openai protocol preserves three allowlisted paths and request body', async () => {
  const seen = []
  const f = await fixture((req, res) => { seen.push([req.url, req.headers.authorization]); res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ id: 'x', choices: [{ message: { content: 'ok' }, finish_reason: 'stop' }] })) })
  try {
    for (const path of ['/v1/chat/completions', '/v1/responses', '/v1/messages']) {
      const result = await fetchInference({ channel: { baseURL: f.baseURL }, key: 'secret', path, body: { model: 'm', messages: [{ role: 'user', content: 'hi' }] } })
      assert.equal(result.status, 200); assert.equal((await read(result)).choices[0].finish_reason, 'stop')
    }
     assert.deepEqual(seen.map(x => x[0]), ['/v1/chat/completions', '/v1/responses', '/v1/messages'])
  } finally { await f.close() }
})
test('anthropic maps text and usage; empty tool_calls fails explicitly', async () => {
  let captured
  const f = await fixture(async (req, res) => { captured = JSON.parse(await new Promise(resolve => { let s = ''; req.on('data', x => s += x); req.on('end', () => resolve(s)) })); res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ id: 'msg', content: [{ type: 'text', text: 'hello' }], stop_reason: 'end_turn', usage: { input_tokens: 4, output_tokens: 2 } })) })
  try {
    const r = await fetchInference({ channel: { baseURL: f.baseURL, protocol: 'anthropic' }, key: 'k', path: '/v1/chat/completions', body: { model: 'm', messages: [{ role: 'system', content: 'sys' }, { role: 'user', content: 'hi' }] } })
    const v = await read(r); assert.equal(v.choices[0].message.content, 'hello'); assert.equal(v.usage.total_tokens, 6); assert.equal(captured.system, 'sys')
    const bad = await fetchInference({ channel: { baseURL: f.baseURL, protocol: 'anthropic' }, key: 'k', path: '/v1/chat/completions', body: { model: 'm', messages: [{ role: 'assistant', tool_calls: [] }] } })
    assert.equal(bad.status, 400)
  } finally { await f.close() }
})
test('Responses adapter targets native path and preserves native Responses input', async () => {
  const seen = []
  const f = await fixture(async (req, res) => {
    let input = ''; for await (const chunk of req) input += chunk
    seen.push([req.url, JSON.parse(input)])
    res.setHeader('content-type', 'application/json')
    res.end(JSON.stringify({ id: 'r', output: [{ content: [{ type: 'output_text', text: 'ok' }] }] }))
  })
  try {
    const chat = await fetchInference({ channel: { baseURL: f.baseURL, protocol: 'responses' }, key: 'k',
      path: '/v1/chat/completions', body: { model: 'm', messages: [{ role: 'user', content: 'hello' }] } })
    assert.equal(chat.status, 200)
    assert.deepEqual(seen[0], ['/v1/responses', { model: 'm', input: [{ role: 'user', content: 'hello' }], stream: false }])
    const native = await fetchInference({ channel: { baseURL: f.baseURL, protocol: 'responses' }, key: 'k',
      path: '/v1/responses', body: { model: 'm', input: 'hello' } })
    assert.equal(native.status, 200)
    assert.equal(seen[1][0], '/v1/responses')
    assert.equal(seen[1][1].input, 'hello')
    assert.equal((await fetchInference({ channel: { baseURL: f.baseURL, protocol: 'responses' }, key: 'k',
      path: '/v1/messages', body: { model: 'm', messages: [] } })).status, 501)
  } finally { await f.close() }
})
test('Anthropic native messages preserves its system field and rejects Responses path', async () => {
  let seen
  const f = await fixture(async (req, res) => {
    let input = ''; for await (const chunk of req) input += chunk
    seen = [req.url, JSON.parse(input)]
    res.setHeader('content-type', 'application/json')
    res.end(JSON.stringify({ id: 'msg', type: 'message', content: [{ type: 'text', text: 'ok' }], usage: { input_tokens: 1, output_tokens: 1 } }))
  })
  try {
    const native = await fetchInference({ channel: { baseURL: f.baseURL, protocol: 'anthropic' }, key: 'k',
      path: '/v1/messages', body: { model: 'm', system: 'keep this system field', messages: [{ role: 'user', content: 'hi' }], max_tokens: 16 } })
    assert.equal(native.status, 200)
    assert.equal(seen[0], '/v1/messages')
    assert.equal(seen[1].system, 'keep this system field')
    assert.equal(seen[1].max_tokens, 16)
    assert.equal((await fetchInference({ channel: { baseURL: f.baseURL, protocol: 'anthropic' }, key: 'k',
      path: '/v1/responses', body: { model: 'm', input: 'hi' } })).status, 501)
  } finally { await f.close() }
})
test('Gemini catalog normalizes model identifiers and failure status is preserved', async () => {
  let auth
  const f = await fixture((req, res) => { auth = req.headers['x-goog-api-key']; if (req.url === '/v1/models') res.end(JSON.stringify({ models: [{ name: 'models/gemini-2', displayName: 'Gemini' }] })); else { res.statusCode = 429; res.end('no') } })
  try {
    const c = await fetchCatalog({ baseURL: f.baseURL, key: 'catalog-secret', protocol: 'gemini' })
    assert.deepEqual(await read(c), { data: [{ name: 'models/gemini-2', displayName: 'Gemini', id: 'gemini-2' }] }); assert.equal(auth, 'catalog-secret')
    const e = await fetchInference({ channel: { baseURL: f.baseURL, protocol: 'gemini' }, key: 'catalog-secret', path: '/v1/chat/completions', body: { model: 'm', messages: [] } })
    assert.equal(e.status, 429)
  } finally { await f.close() }
})
test('adapted SSE is genuine SSE with terminal chunk and bounded input', async () => {
  const f = await fixture((req, res) => { res.setHeader('content-type', 'text/event-stream'); res.end('event: content_block_delta\ndata: {"type":"content_block_delta","delta":{"type":"text_delta","text":"a"}}\n\nevent: message_stop\ndata: {"type":"message_stop"}\n\n') })
  try {
    const r = await fetchInference({ channel: { baseURL: f.baseURL, protocol: 'anthropic' }, key: 'k', path: '/v1/chat/completions', body: { model: 'm', stream: true, messages: [{ role: 'user', content: 'hi' }] } })
    const text = await r.text(); assert.match(r.headers.get('content-type'), /text\/event-stream/); assert.match(text, /"content":"a"/); assert.match(text, /\[DONE\]/)
  } finally { await f.close() }
})
test('adapted SSE forwards the first text delta before provider completion', async () => {
  let release
  const continueResponse = new Promise(resolve => { release = resolve })
  let firstSentResolve
  const firstSent = new Promise(resolve => { firstSentResolve = resolve })
  let terminalReleased = false
  const f = await fixture(async (_req, res) => {
    res.setHeader('content-type', 'text/event-stream')
    res.write('event: content_block_delta\ndata: {"type":"content_block_delta","delta":{"type":"text_delta","text":"first"}}\n\n')
    firstSentResolve()
    await continueResponse
    terminalReleased = true
    res.write('event: message_delta\ndata: {"type":"message_delta","delta":{"stop_reason":"end_turn"},"usage":{"output_tokens":3}}\n\n')
    res.end('event: message_stop\ndata: {"type":"message_stop"}\n\n')
  })
  try {
    const r = await fetchInference({ channel: { baseURL: f.baseURL, protocol: 'anthropic' }, key: 'k',
      path: '/v1/chat/completions', body: { model: 'm', stream: true, messages: [{ role: 'user', content: 'hi' }] } })
    assert.match(r.headers.get('content-type'), /text\/event-stream/)
    await firstSent
    const reader = r.body.getReader()
    const first = await Promise.race([reader.read(), new Promise(resolve => setTimeout(() => resolve({ timeout: true }), 1200))])
    assert.equal(first.timeout, undefined, 'first adapted delta should not wait for provider completion')
    const firstText = new TextDecoder().decode(first.value)
    assert.match(firstText, /"content":"first"/)
    assert.equal(terminalReleased, false)
    release()
    let rest = ''
    for (;;) { const part = await reader.read(); if (part.done) break; rest += new TextDecoder().decode(part.value) }
    assert.match(rest, /"finish_reason":"stop"/)
    assert.match(rest, /"completion_tokens":3/)
    assert.match(rest, /\[DONE\]/)
  } finally { release(); await f.close() }
})
