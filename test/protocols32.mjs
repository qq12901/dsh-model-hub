import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { fetchInference } from '../protocols.js'

async function fixture(handler) {
  const server = createServer(handler)
  server.listen(0, '127.0.0.1'); await once(server, 'listening')
  return { baseURL: `http://127.0.0.1:${server.address().port}/v1`, close: async () => { const done = once(server, 'close'); server.close(); server.closeAllConnections(); await done } }
}
const invoke = (baseURL, body = {}) => fetchInference({ channel: { baseURL }, key: 'local-fake-key', path: '/v1/chat/completions', body: { model: 'fake', ...body } })

test('HTTP errors preserve status, distinguish outcome, and propagate Retry-After date and seconds', async () => {
  for (const retry of ['9', 'Mon, 21 Oct 2030 07:28:00 GMT']) {
    const f = await fixture((_req, res) => { res.statusCode = 429; res.setHeader('retry-after', retry); res.end('fake') })
    try {
      const r = await invoke(f.baseURL)
      assert.equal(r.status, 429)
      assert.equal(r.headers.get('x-workbuddy-upstream-status'), '429')
      assert.equal(r.headers.get('x-workbuddy-outcome'), 'upstream-http')
      assert.equal(r.headers.get('retry-after'), retry)
      assert.equal((await r.json()).outcome, 'upstream-http')
    } finally { await f.close() }
  }
})

test('invalid and multiple Retry-After values remain visible and are marked unsafe for fallback', async () => {
  for (const retry of ['soon-ish', ['3', '8']]) {
    const f = await fixture((_req, res) => { res.statusCode = 429; res.setHeader('retry-after', retry); res.end('fake') })
    try {
      const r = await invoke(f.baseURL)
      assert.notEqual(r.headers.get('retry-after'), null)
      assert.equal(r.headers.get('x-workbuddy-retry-after-invalid'), 'true')
    } finally { await f.close() }
  }
})

test('connectivity and invalid response format have distinct outcomes', async () => {
  const network = await invoke('http://127.0.0.1:1/v1')
  assert.equal(network.status, 502)
  assert.equal(network.headers.get('x-workbuddy-outcome'), 'network_error')
  assert.equal((await network.json()).outcome, 'network_error')
  const f = await fixture((_req, res) => { res.setHeader('content-type', 'application/json'); res.end('{broken') })
  try {
    const malformed = await invoke(f.baseURL)
    assert.equal(malformed.status, 502)
    assert.equal(malformed.headers.get('x-workbuddy-outcome'), 'format_error')
    assert.equal((await malformed.json()).outcome, 'format_error')
  } finally { await f.close() }
})

test('adapted stream reports truncation as a structured SSE error event', async () => {
  const f = await fixture((_req, res) => { res.setHeader('content-type', 'text/event-stream'); res.end('event: content_block_delta\ndata: {"type":"content_block_delta","delta":{"type":"text_delta","text":"partial"}}\n\n') })
  try {
    const r = await fetchInference({ channel: { baseURL: f.baseURL, protocol: 'anthropic' }, key: 'fake', path: '/v1/chat/completions', body: { model: 'fake', stream: true, messages: [{ role: 'user', content: 'offline' }] } })
    const text = await r.text()
    assert.match(text, /event: error/)
    assert.match(text, /"status":502/)
    assert.match(text, /"outcome":"truncated_stream"/)
    assert.match(text, /"error"/)
  } finally { await f.close() }
})

test('Anthropic conversion forwards stream true and adapts provider SSE', async () => {
  let seen
  const f = await fixture(async (req, res) => {
    let raw = ''; for await (const part of req) raw += part
    seen = JSON.parse(raw)
    res.setHeader('content-type', 'text/event-stream')
    res.end([
      'event: message_start\ndata: {"type":"message_start","message":{"id":"msg-stream","usage":{"input_tokens":2}}}\n\n',
      'event: content_block_delta\ndata: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"converted"}}\n\n',
      'event: message_delta\ndata: {"type":"message_delta","delta":{"stop_reason":"end_turn"},"usage":{"output_tokens":1}}\n\n',
      'event: message_stop\ndata: {"type":"message_stop"}\n\n',
    ].join(''))
  })
  try {
    const r = await fetchInference({ channel: { baseURL: f.baseURL, protocol: 'anthropic' }, key: 'fake', path: '/v1/chat/completions', body: { model: 'fake', stream: true, messages: [{ role: 'user', content: 'hi' }] } })
    assert.equal(seen.stream, true)
    assert.match(r.headers.get('content-type'), /^text\/event-stream/)
    const text = await r.text()
    assert.match(text, /"content":"converted"/)
    assert.match(text, /\[DONE\]/)
  } finally { await f.close() }
})

test('Anthropic conversion preserves system, tools and complete tool history', async () => {
  let seen
  const f = await fixture(async (req, res) => {
    let raw = ''; for await (const part of req) raw += part
    seen = JSON.parse(raw)
    res.setHeader('content-type', 'application/json')
    res.end(JSON.stringify({ id: 'anthropic-tool', content: [{ type: 'text', text: 'checking' }, { type: 'tool_use', id: 'call-2', name: 'lookup', input: { q: 'x' } }], stop_reason: 'tool_use', usage: { input_tokens: 7, output_tokens: 3 } }))
  })
  try {
    const r = await fetchInference({ channel: { baseURL: f.baseURL, protocol: 'anthropic' }, key: 'fake', path: '/v1/chat/completions', body: {
      model: 'fake', messages: [
        { role: 'system', content: 'answer carefully' },
        { role: 'assistant', content: null, tool_calls: [{ id: 'call-1', type: 'function', function: { name: 'lookup', arguments: '{"q":"x"}' } }] },
        { role: 'tool', tool_call_id: 'call-1', content: '{"ok":true}' },
      ], tools: [{ type: 'function', function: { name: 'lookup', description: 'find', parameters: { type: 'object', properties: { q: { type: 'string' } } } } }], tool_choice: 'auto',
    } })
    assert.equal(seen.system, 'answer carefully')
    assert.equal(seen.tools[0].name, 'lookup')
    assert.deepEqual(seen.messages[0].content[0], { type: 'tool_use', id: 'call-1', name: 'lookup', input: { q: 'x' } })
    assert.equal(seen.messages[1].content[0].tool_use_id, 'call-1')
    const out = (await r.json()).choices[0]
    assert.equal(out.finish_reason, 'tool_calls')
    assert.deepEqual(out.message.tool_calls[0], { id: 'call-2', type: 'function', function: { name: 'lookup', arguments: '{"q":"x"}' } })
  } finally { await f.close() }
})

test('Gemini sends system instruction, function history and bounded inline image, then normalizes function call', async () => {
  let seen
  const f = await fixture(async (req, res) => {
    let raw = ''; for await (const part of req) raw += part
    seen = JSON.parse(raw)
    res.setHeader('content-type', 'application/json')
    res.end(JSON.stringify({ candidates: [{ content: { parts: [{ functionCall: { name: 'lookup', args: { q: 'y' } } }] } }], usageMetadata: { promptTokenCount: 4, candidatesTokenCount: 1, totalTokenCount: 5 } }))
  })
  try {
    const r = await fetchInference({ channel: { baseURL: f.baseURL, protocol: 'gemini' }, key: 'fake', path: '/v1/chat/completions', body: {
      model: 'gemini-test', messages: [
        { role: 'system', content: 'be brief' },
        { role: 'user', content: [{ type: 'text', text: 'inspect' }, { type: 'image_url', image_url: { url: 'data:image/png;base64,YWJj' } }] },
        { role: 'assistant', tool_calls: [{ id: 'call-g', type: 'function', function: { name: 'lookup', arguments: '{"q":"x"}' } }] },
        { role: 'tool', tool_call_id: 'call-g', content: '{"ok":true}' },
      ], tools: [{ type: 'function', function: { name: 'lookup', parameters: { type: 'object', properties: {} } } }], tool_choice: 'required',
    } })
    assert.equal(seen.systemInstruction.parts[0].text, 'be brief')
    assert.equal(seen.contents[0].parts[1].inlineData.mimeType, 'image/png')
    assert.equal(seen.contents[1].parts[0].functionCall.name, 'lookup')
    assert.equal(seen.contents[2].parts[0].functionResponse.name, 'lookup')
    assert.equal(seen.tools[0].functionDeclarations[0].name, 'lookup')
    assert.equal(seen.toolConfig.functionCallingConfig.mode, 'ANY')
    const choice = (await r.json()).choices[0]
    assert.equal(choice.finish_reason, 'tool_calls')
    assert.equal(choice.message.tool_calls[0].function.name, 'lookup')
  } finally { await f.close() }
})

test('Responses conversion emits function call/output items and image content; remote images fail explicitly', async () => {
  let seen, hits = 0
  const f = await fixture(async (req, res) => {
    hits++
    let raw = ''; for await (const part of req) raw += part
    seen = JSON.parse(raw)
    res.setHeader('content-type', 'application/json')
    res.end(JSON.stringify({ id: 'resp-tool', output: [{ type: 'function_call', call_id: 'call-r', name: 'lookup', arguments: '{"q":"z"}' }], usage: { input_tokens: 2, output_tokens: 1 } }))
  })
  try {
    const body = { model: 'fake', messages: [
      { role: 'user', content: [{ type: 'image_url', image_url: { url: 'data:image/jpeg;base64,ZA==' } }] },
      { role: 'assistant', tool_calls: [{ id: 'call-r', type: 'function', function: { name: 'lookup', arguments: '{"q":"z"}' } }] },
      { role: 'tool', tool_call_id: 'call-r', content: 'done' },
    ], tools: [{ type: 'function', function: { name: 'lookup', parameters: { type: 'object', properties: {} } } }] }
    const r = await fetchInference({ channel: { baseURL: f.baseURL, protocol: 'responses' }, key: 'fake', path: '/v1/chat/completions', body })
    assert.equal(seen.input[0].content[0].type, 'input_image')
    assert.equal(seen.input[1].type, 'function_call')
    assert.equal(seen.input[2].type, 'function_call_output')
    assert.equal(seen.tools[0].name, 'lookup')
    assert.equal((await r.json()).choices[0].finish_reason, 'tool_calls')
    const invalid = await fetchInference({ channel: { baseURL: f.baseURL, protocol: 'responses' }, key: 'fake', path: '/v1/chat/completions', body: { model: 'fake', messages: [{ role: 'user', content: [{ type: 'image_url', image_url: { url: 'https://not-fetched.invalid/image.png' } }] }] } })
    assert.equal(invalid.status, 400)
    assert.equal(hits, 1, 'unsupported remote image is rejected before any provider call')
  } finally { await f.close() }
})

test('Anthropic inline images convert without fetching URLs; unsupported media parts fail explicitly', async () => {
  let seen, hits = 0
  const f = await fixture(async (req, res) => {
    hits++
    let raw = ''; for await (const part of req) raw += part
    seen = JSON.parse(raw)
    res.setHeader('content-type', 'application/json')
    res.end(JSON.stringify({ id: 'image', content: [{ type: 'text', text: 'seen' }], usage: {} }))
  })
  try {
    const base = { model: 'fake', messages: [{ role: 'user', content: [{ type: 'image_url', image_url: { url: 'data:image/webp;base64,WA==' } }] }] }
    const r = await fetchInference({ channel: { baseURL: f.baseURL, protocol: 'anthropic' }, key: 'fake', path: '/v1/chat/completions', body: base })
    assert.equal(r.status, 200)
    assert.deepEqual(seen.messages[0].content[0], { type: 'image', source: { type: 'base64', media_type: 'image/webp', data: 'WA==' } })
    for (const content of [
      [{ type: 'image_url', image_url: { url: 'https://private.invalid/x' } }],
      [{ type: 'audio', data: 'not-supported' }],
    ]) {
      const bad = await fetchInference({ channel: { baseURL: f.baseURL, protocol: 'anthropic' }, key: 'fake', path: '/v1/chat/completions', body: { model: 'fake', messages: [{ role: 'user', content }] } })
      assert.equal(bad.status, 400)
    }
    assert.equal(hits, 1)
  } finally { await f.close() }
})

test('Anthropic, Responses and Gemini function-call streams emit OpenAI tool deltas and terminal reason', async () => {
  const frame = (event, value) => `${event ? `event: ${event}\n` : ''}data: ${JSON.stringify(value)}\n\n`
  const cases = [
    ['anthropic', [
      frame('message_start', { type: 'message_start', message: { id: 'a', usage: { input_tokens: 2 } } }),
      frame('content_block_start', { type: 'content_block_start', index: 0, content_block: { type: 'tool_use', id: 'call-a', name: 'lookup', input: {} } }),
      frame('content_block_delta', { type: 'content_block_delta', index: 0, delta: { type: 'input_json_delta', partial_json: '{"x":1}' } }),
      frame('message_delta', { type: 'message_delta', delta: { stop_reason: 'tool_use' }, usage: { output_tokens: 1 } }),
      frame('message_stop', { type: 'message_stop' }),
    ].join('')],
    ['responses', [
      frame('response.created', { type: 'response.created', response: { id: 'r' } }),
      frame('response.output_item.added', { type: 'response.output_item.added', output_index: 0, item: { type: 'function_call', call_id: 'call-r', name: 'lookup' } }),
      frame('response.function_call_arguments.delta', { type: 'response.function_call_arguments.delta', output_index: 0, delta: '{"x":1}' }),
      frame('response.completed', { type: 'response.completed', response: { usage: { input_tokens: 2, output_tokens: 1 } } }),
    ].join('')],
    ['gemini', frame('', { responseId: 'g', candidates: [{ content: { parts: [{ functionCall: { name: 'lookup', args: { x: 1 } } }] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 2, candidatesTokenCount: 1 } })],
  ]
  for (const [protocol, events] of cases) {
    const f = await fixture((_req, res) => { res.setHeader('content-type', 'text/event-stream'); res.end(events) })
    try {
      const r = await fetchInference({ channel: { baseURL: f.baseURL, protocol }, key: 'fake', path: '/v1/chat/completions', body: { model: 'fake', stream: true, messages: [{ role: 'user', content: 'call lookup' }] } })
      const text = await r.text()
      assert.match(text, /"tool_calls"/, protocol)
      assert.match(text, /lookup/, protocol)
      assert.match(text, /"finish_reason":"tool_calls"/, protocol)
      assert.match(text, /\[DONE\]/, protocol)
    } finally { await f.close() }
  }
})

test('empty successful stream is rejected before returning downstream SSE headers', async () => {
  const f = await fixture((_req, res) => { res.statusCode = 204; res.end() })
  try {
    const r = await fetchInference({ channel: { baseURL: f.baseURL, protocol: 'anthropic' }, key: 'fake', path: '/v1/chat/completions', body: { model: 'fake', stream: true, messages: [{ role: 'user', content: 'hi' }] } })
    assert.equal(r.status, 502)
    assert.equal(r.headers.get('x-workbuddy-outcome'), 'format_error')
  } finally { await f.close() }
})
