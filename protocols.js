const MAX_BODY = 16 * 1024 * 1024
const paths = new Set(['/v1/chat/completions', '/v1/responses', '/v1/messages', '/v1/responses/compact', '/v1/messages/count_tokens'])
const protocols = new Set(['openai', 'responses', 'anthropic', 'gemini'])
const jsonHeaders = { 'content-type': 'application/json', accept: 'application/json' }

function fail(message, status = 400, outcome = 'format_error', extraHeaders = {}) {
  return new Response(JSON.stringify({ status, outcome, error: { message, type: 'invalid_request_error' } }), {
    status, headers: { ...jsonHeaders, 'x-workbuddy-outcome': outcome, ...extraHeaders },
  })
}
function retryAfter(response) {
  const value = response.headers.get('retry-after')
  if (value == null) return { value: null, invalid: false }
  if (/^\d+$/.test(value)) return { value, invalid: false }
  // Require the IMF-fixdate form; Date.parse alone accepts non-HTTP strings.
  if (/^(Mon|Tue|Wed|Thu|Fri|Sat|Sun), \d{2} (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) \d{4} \d{2}:\d{2}:\d{2} GMT$/.test(value)) {
    const date = Date.parse(value)
    if (Number.isFinite(date) && new Date(date).toUTCString() === value) return { value, invalid: false }
  }
  // Do not erase malformed or combined values: absence could trigger fallback.
  return { value, invalid: true }
}
function safeUrl(base, suffix) {
  if (typeof base !== 'string' || base.length > 512 || /[?#\\\s]/.test(base)) throw new Error('address')
  const url = new URL(base)
  const loopback = ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback)) throw new Error('address')
  const path = url.pathname.replace(/\/+$/, '')
  if (url.username || url.password || !(/^\/(?:[a-zA-Z0-9._~-]+\/)*v1$/.test(path) || ['/api/v3', '/api/paas/v4', '/inference'].includes(path))) throw new Error('address')
  return url.origin + path + suffix
}
function validPayload(body) {
  return body && typeof body === 'object' && !Array.isArray(body) && typeof body.model === 'string'
    && body.model.length <= 192 && (body.messages === undefined || Array.isArray(body.messages))
}
function imageSource(part) {
  const url = part?.image_url?.url ?? part?.url
  if (typeof url !== 'string') throw new Error('Unsupported image content')
  const match = /^data:(image\/(?:png|jpeg|gif|webp));base64,([A-Za-z0-9+/]+={0,2})$/.exec(url)
  if (!match || match[2].length > 12 * 1024 * 1024) throw new Error('Only bounded base64 PNG/JPEG/GIF/WebP images are supported')
  return { mimeType: match[1], data: match[2] }
}
function textAndImages(value, target) {
  if (typeof value === 'string') return target === 'responses' ? [{ type: 'input_text', text: value }] : [{ type: 'text', text: value }]
  if (!Array.isArray(value)) {
    if (value == null) return []
    throw new Error('Unsupported message content')
  }
  const out = []
  for (const part of value) {
    if (part?.type === 'text' && typeof part.text === 'string') {
      out.push(target === 'responses' ? { type: 'input_text', text: part.text } : { type: 'text', text: part.text })
    } else if (part?.type === 'image_url' || part?.type === 'input_image' || part?.type === 'image') {
      const image = imageSource(part)
      if (target === 'anthropic') out.push({ type: 'image', source: { type: 'base64', media_type: image.mimeType, data: image.data } })
      else if (target === 'gemini') out.push({ inlineData: { mimeType: image.mimeType, data: image.data } })
      else out.push({ type: 'input_image', image_url: `data:${image.mimeType};base64,${image.data}` })
    } else throw new Error('Unsupported non-text message part')
  }
  return out
}
function responsesContent(value) {
  if (typeof value === 'string') return value
  return textAndImages(value, 'responses')
}
function convertInput(body, protocol) {
  const messages = body.messages || []
  if (messages.length > 10000) throw new Error('size')
  for (const message of messages) if (message?.tool_calls !== undefined &&
    (!Array.isArray(message.tool_calls) || message.tool_calls.length === 0)) throw new Error('Invalid tool call history')
  const openTools = body.tools ?? []
  if (!Array.isArray(openTools) || openTools.length > 128) throw new Error('Invalid tools')
  const functions = openTools.map(tool => {
    if (tool?.type !== 'function' || !tool.function || typeof tool.function.name !== 'string' || !/^[\w.-]{1,128}$/.test(tool.function.name)) throw new Error('Unsupported tool declaration')
    return tool.function
  })
  if (protocol === 'anthropic') {
    const system = [...messages.filter(m => m?.role === 'system').map(m => textOnly(m.content)), ...(typeof body.system === 'string' ? [body.system] : [])].filter(Boolean).join('\n')
    const converted = []
    for (const m of messages.filter(m => m?.role !== 'system')) {
      if (m?.role === 'tool') { converted.push({ role: 'user', content: [{ type: 'tool_result', tool_use_id: m.tool_call_id, content: textOnly(m.content) }] }); continue }
      if (!['user', 'assistant'].includes(m?.role)) throw new Error('unsupported message role')
      const content = textAndImages(m.content, 'anthropic')
      if (m.role === 'assistant' && Array.isArray(m.tool_calls)) for (const call of m.tool_calls) {
        if (call?.type !== 'function' || typeof call.id !== 'string' || typeof call.function?.name !== 'string') throw new Error('Invalid tool call history')
        let input; try { input = JSON.parse(call.function.arguments || '{}') } catch { throw new Error('Invalid tool call arguments') }
        content.push({ type: 'tool_use', id: call.id, name: call.function.name, input })
      }
      converted.push({ role: m.role, content })
    }
    const out = { model: body.model, messages: converted, max_tokens: body.max_tokens ?? body.max_completion_tokens ?? 4096 }
    if (body.stream !== undefined) out.stream = !!body.stream
    if (system) out.system = system
    for (const k of ['temperature', 'top_p', 'stop']) if (body[k] !== undefined) out[k === 'stop' ? 'stop_sequences' : k] = body[k]
    if (functions.length) out.tools = functions.map(f => ({ name: f.name, description: f.description || '', input_schema: f.parameters || { type: 'object', properties: {} } }))
    if (body.tool_choice !== undefined) out.tool_choice = body.tool_choice === 'auto' ? { type: 'auto' } : body.tool_choice === 'none' ? { type: 'none' } : body.tool_choice === 'required' ? { type: 'any' } : { type: 'tool', name: body.tool_choice?.function?.name }
    return out
  }
  if (protocol === 'gemini') {
    const contents = []
    const callNames = new Map()
    for (const m of messages.filter(m => m?.role !== 'system')) {
      if (m?.role === 'tool') {
        const name = m.name || m.tool_name || callNames.get(m.tool_call_id)
        if (typeof name !== 'string') throw new Error('Gemini tool result requires a function name')
        contents.push({ role: 'user', parts: [{ functionResponse: { name, response: { result: textOnly(m.content) } } }] }); continue
      }
      if (!['user','assistant'].includes(m?.role)) throw new Error('unsupported message role')
      const parts = textAndImages(m.content, 'gemini').map(p => p.type === 'text' ? { text: p.text } : p)
      if (m.role === 'assistant' && Array.isArray(m.tool_calls)) for (const call of m.tool_calls) {
        if (call?.type !== 'function' || typeof call.function?.name !== 'string') throw new Error('Invalid tool call history')
        if (call.id) callNames.set(call.id, call.function.name)
        let args; try { args = JSON.parse(call.function.arguments || '{}') } catch { throw new Error('Invalid tool call arguments') }
        parts.push({ functionCall: { name: call.function.name, args } })
      }
      contents.push({ role: m.role === 'assistant' ? 'model' : 'user', parts })
    }
    const out = { contents }
    const systemText = [...messages.filter(m => m?.role === 'system').map(m => textOnly(m.content)), ...(typeof body.system === 'string' ? [body.system] : [])].filter(Boolean).join('\n')
    if (systemText) out.systemInstruction = { parts: [{ text: systemText }] }
    if (functions.length) out.tools = [{ functionDeclarations: functions.map(f => ({ name: f.name, description: f.description || '', parameters: f.parameters || { type: 'object', properties: {} } })) }]
    if (body.tool_choice !== undefined) out.toolConfig = { functionCallingConfig: { mode: body.tool_choice === 'none' ? 'NONE' : body.tool_choice === 'required' ? 'ANY' : 'AUTO' } }
    if (body.temperature !== undefined || body.top_p !== undefined || body.max_tokens !== undefined) out.generationConfig = {
      ...(body.temperature !== undefined ? { temperature: body.temperature } : {}),
      ...(body.top_p !== undefined ? { topP: body.top_p } : {}),
      ...((body.max_tokens ?? body.max_completion_tokens) !== undefined ? { maxOutputTokens: body.max_tokens ?? body.max_completion_tokens } : {}),
    }
    return out
  }
  if (protocol === 'responses') {
    const input = []
    for (const m of messages) {
      if (m?.role === 'system' || m?.role === 'developer') continue
      if (m?.role === 'assistant' && Array.isArray(m.tool_calls)) {
        if (m.content) input.push({ role: 'assistant', content: responsesContent(m.content) })
        for (const call of m.tool_calls) {
          if (call?.type !== 'function' || typeof call.id !== 'string' || typeof call.function?.name !== 'string') throw new Error('Invalid tool call history')
          input.push({ type: 'function_call', call_id: call.id, name: call.function.name, arguments: call.function.arguments || '{}' })
        }
      } else if (m?.role === 'tool') input.push({ type: 'function_call_output', call_id: m.tool_call_id, output: textOnly(m.content) })
      else input.push({ role: m.role, content: responsesContent(m.content) })
    }
    const instructions = [...messages.filter(m => m?.role === 'system' || m?.role === 'developer').map(m => textOnly(m.content)), ...(typeof body.system === 'string' ? [body.system] : [])].filter(Boolean).join('\n')
    return { model: body.model, input, ...(instructions ? { instructions } : {}),
      ...(functions.length ? { tools: functions.map(f => ({ type: 'function', name: f.name, description: f.description || '', parameters: f.parameters || { type: 'object', properties: {} }, strict: f.strict ?? false })) } : {}),
      ...(body.tool_choice !== undefined ? { tool_choice: body.tool_choice } : {}),
      ...(body.temperature !== undefined ? { temperature: body.temperature } : {}),
      ...(body.max_tokens !== undefined ? { max_output_tokens: body.max_tokens } : {}), stream: !!body.stream }
  }
  return body
}
function textOnly(value) {
  if (typeof value === 'string') return value
  if (Array.isArray(value) && value.every(p => p && p.type === 'text' && typeof p.text === 'string')) return value.map(p => p.text).join('')
  if (value == null) return ''
  throw new Error('Only text message content is supported by this adapter')
}
function fromProvider(data, protocol, model) {
  if (protocol === 'openai') return data
  if (protocol === 'responses') {
    const items = data.output || []
    const text = items.flatMap(o => o.content || []).filter(c => c.type === 'output_text').map(c => c.text).join('')
    const tool_calls = items.filter(o => o.type === 'function_call').map(o => ({ id: o.call_id || o.id, type: 'function', function: { name: o.name, arguments: o.arguments || '{}' } }))
    return { id: data.id || 'resp-adapted', object: 'chat.completion', model, choices: [{ index: 0, message: { role: 'assistant', content: text || null, ...(tool_calls.length ? { tool_calls } : {}) }, finish_reason: tool_calls.length ? 'tool_calls' : data.status === 'incomplete' ? 'length' : 'stop' }], usage: { prompt_tokens: data.usage?.input_tokens || 0, completion_tokens: data.usage?.output_tokens || 0, total_tokens: (data.usage?.input_tokens || 0) + (data.usage?.output_tokens || 0) } }
  }
  if (protocol === 'anthropic') {
    if (data.type === 'error') throw new Error('upstream error')
    const content = data.content || []
    const text = content.filter(c => c.type === 'text').map(c => c.text).join('')
    const tool_calls = content.filter(c => c.type === 'tool_use').map(c => ({ id: c.id, type: 'function', function: { name: c.name, arguments: JSON.stringify(c.input ?? {}) } }))
    return { id: data.id || 'msg-adapted', object: 'chat.completion', model, choices: [{ index: 0, message: { role: 'assistant', content: text || null, ...(tool_calls.length ? { tool_calls } : {}) }, finish_reason: tool_calls.length ? 'tool_calls' : data.stop_reason === 'max_tokens' ? 'length' : 'stop' }], usage: { prompt_tokens: data.usage?.input_tokens || 0, completion_tokens: data.usage?.output_tokens || 0, total_tokens: (data.usage?.input_tokens || 0) + (data.usage?.output_tokens || 0) } }
  }
  const c = data.candidates?.[0]
  if (!c) throw new Error('invalid Gemini response')
  const parts = c.content?.parts || []
  const text = parts.map(p => typeof p.text === 'string' ? p.text : '').join('')
  const tool_calls = parts.filter(p => p.functionCall).map((p, i) => ({ id: `gemini_${i}`, type: 'function', function: { name: p.functionCall.name, arguments: JSON.stringify(p.functionCall.args ?? {}) } }))
  return { id: data.responseId || 'gemini-adapted', object: 'chat.completion', model, choices: [{ index: 0, message: { role: 'assistant', content: text || null, ...(tool_calls.length ? { tool_calls } : {}) }, finish_reason: tool_calls.length ? 'tool_calls' : c.finishReason === 'MAX_TOKENS' ? 'length' : 'stop' }], usage: { prompt_tokens: data.usageMetadata?.promptTokenCount || 0, completion_tokens: data.usageMetadata?.candidatesTokenCount || 0, total_tokens: data.usageMetadata?.totalTokenCount || 0 } }
}
function sse(text) { return new Response(text, { headers: { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-store' } }) }
async function readBounded(response, limit) {
  if (!response.body) return ''
  const reader = response.body.getReader()
  const chunks = []
  let size = 0
  try {
    for (;;) {
      const { value, done } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > limit) {
        await reader.cancel().catch(() => {})
        throw new Error('size')
      }
      chunks.push(value)
    }
  } finally { reader.releaseLock() }
  const bytes = new Uint8Array(size)
  let offset = 0
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength }
  return new TextDecoder().decode(bytes)
}
async function* providerEvents(response) {
  if (!response.body) throw new Error('empty stream')
  let buffer = '', total = 0
  const stream = response.body.pipeThrough(new TextDecoderStream())
  for await (const text of stream) {
    total += text.length
    if (total > MAX_BODY) throw new Error('size')
    buffer += text
    if (buffer.length > MAX_BODY) throw new Error('size')
    for (;;) {
      const match = /\r?\n\r?\n/.exec(buffer)
      if (!match) break
      const frame = buffer.slice(0, match.index)
      buffer = buffer.slice(match.index + match[0].length)
      const event = frame.split(/\r?\n/).find(line => line.startsWith('event:'))?.slice(6).trim() || ''
      const raw = frame.split(/\r?\n/).filter(line => line.startsWith('data:')).map(line => line.slice(5).replace(/^ /, '')).join('\n')
      if (!raw) continue
      if (raw === '[DONE]') { yield { protocolDone: true, event }; return }
      let value
      try { value = JSON.parse(raw) } catch { throw new Error('invalid SSE') }
      if (value?.error || value?.type === 'error') throw new Error('upstream error')
      yield { event, value }
    }
  }
  if (buffer.trim()) {
    const raw = buffer.split(/\r?\n/).filter(line => line.startsWith('data:')).map(line => line.slice(5).replace(/^ /, '')).join('\n')
    if (raw && raw !== '[DONE]') {
      let value
      try { value = JSON.parse(raw) } catch { throw new Error('invalid SSE') }
      if (value?.error || value?.type === 'error') throw new Error('upstream error')
      yield { event: '', value }
    }
  }
}

function chunk(model, id, delta = {}, finishReason = null, usage = null) {
  return `data: ${JSON.stringify({ id, object: 'chat.completion.chunk', model,
    choices: [{ index: 0, delta, finish_reason: finishReason }], ...(usage ? { usage } : {}) })}\n\n`
}

async function* adaptedSSE(response, protocol, model) {
  let id = 'adapted-stream', terminal = false, finished = false
  let toolCount = 0, sawTool = false
  const tools = new Map()
  const usage = {}
  const finish = reason => {
    if (finished) return ''
    finished = true
    return chunk(model, id, {}, reason, Object.keys(usage).length ? {
      ...usage,
      ...(usage.prompt_tokens != null && usage.completion_tokens != null ? { total_tokens: usage.prompt_tokens + usage.completion_tokens } : {}),
    } : null)
  }
  for await (const frame of providerEvents(response)) {
    if (frame.protocolDone) { terminal = true; break }
    const v = frame.value
    let delta = ''
    let stop = null
    let toolDelta = null
    if (protocol === 'anthropic') {
      if (v.type === 'message_start') { id = v.message?.id || id; usage.prompt_tokens = v.message?.usage?.input_tokens || 0 }
      if (v.type === 'content_block_delta' && v.delta?.type === 'text_delta') delta = typeof v.delta.text === 'string' ? v.delta.text : ''
      if (v.type === 'content_block_start' && v.content_block?.type === 'tool_use') {
        const index = toolCount++
        tools.set(v.index, index); sawTool = true
        toolDelta = { index, id: v.content_block.id, type: 'function', function: { name: v.content_block.name, arguments: '' } }
      }
      if (v.type === 'content_block_delta' && v.delta?.type === 'input_json_delta' && tools.has(v.index))
        toolDelta = { index: tools.get(v.index), function: { arguments: v.delta.partial_json || '' } }
      if (v.type === 'message_delta') {
        usage.completion_tokens = v.usage?.output_tokens || 0
        stop = v.delta?.stop_reason === 'max_tokens' ? 'length' : v.delta?.stop_reason === 'tool_use' ? 'tool_calls' : 'stop'
      }
      if (v.type === 'message_stop') terminal = true
    } else if (protocol === 'responses') {
      if (v.type === 'response.created' || v.type === 'response.in_progress') id = v.response?.id || id
      if (v.type === 'response.output_text.delta') delta = typeof v.delta === 'string' ? v.delta : ''
      if (v.type === 'response.output_item.added' && v.item?.type === 'function_call') {
        const index = toolCount++
        tools.set(v.output_index, index); sawTool = true
        toolDelta = { index, id: v.item.call_id || v.item.id, type: 'function', function: { name: v.item.name, arguments: '' } }
      }
      if (v.type === 'response.function_call_arguments.delta' && tools.has(v.output_index))
        toolDelta = { index: tools.get(v.output_index), function: { arguments: v.delta || '' } }
      if (v.type === 'response.completed' || v.type === 'response.incomplete') {
        usage.prompt_tokens = v.response?.usage?.input_tokens || 0
        usage.completion_tokens = v.response?.usage?.output_tokens || 0
        stop = v.type === 'response.incomplete' ? 'length' : sawTool ? 'tool_calls' : 'stop'
        terminal = true
      }
      if (v.type === 'response.failed') throw new Error('upstream error')
    } else {
      const candidate = v.candidates?.[0]
      id = v.responseId || id
      const parts = candidate?.content?.parts || []
      delta = parts.map(part => typeof part?.text === 'string' ? part.text : '').join('')
      for (const part of parts) if (part.functionCall) {
        const call = part.functionCall
        toolDelta = { index: toolCount++, id: `gemini_${toolCount}`, type: 'function', function: { name: call.name, arguments: JSON.stringify(call.args ?? {}) } }
        sawTool = true
      }
      if (v.usageMetadata) {
        usage.prompt_tokens = v.usageMetadata.promptTokenCount || 0
        usage.completion_tokens = v.usageMetadata.candidatesTokenCount || 0
      }
      if (candidate?.finishReason) {
        stop = candidate.finishReason === 'MAX_TOKENS' ? 'length' : candidate.finishReason === 'SAFETY' ? 'content_filter' : sawTool ? 'tool_calls' : 'stop'
        terminal = true
      }
    }
    if (delta) yield chunk(model, id, { content: delta })
    if (toolDelta) yield chunk(model, id, { tool_calls: [toolDelta] })
    if (stop) yield finish(stop)
    if (terminal) break
  }
  if (!terminal) throw new Error('truncated stream')
  if (!finished) yield finish('stop')
  yield 'data: [DONE]\n\n'
}

function collectSSE(response, protocol, model) {
  const encoder = new TextEncoder()
  const iterator = adaptedSSE(response, protocol, model)[Symbol.asyncIterator]()
  const body = new ReadableStream({
    async pull(controller) {
      try {
        const next = await iterator.next()
        if (next.done) controller.close()
        else controller.enqueue(encoder.encode(next.value))
      } catch (error) {
        const message = error?.message === 'truncated stream' ? 'Upstream stream ended before a terminal event' :
          error?.message === 'invalid SSE' ? 'Invalid upstream SSE event' : 'Upstream stream failed'
        const outcome = error?.message === 'truncated stream' ? 'truncated_stream' : 'stream_error'
        controller.enqueue(encoder.encode(`event: error\ndata: ${JSON.stringify({ status: 502, outcome, error: { message, type: 'upstream_error' } })}\n\ndata: [DONE]\n\n`))
        controller.close()
      }
    },
    async cancel(reason) { await iterator.return?.(reason) },
  })
  return new Response(body, { headers: { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-store' } })
}
export async function fetchInference({ channel, key, path, body, signal }) {
  try {
    if (!paths.has(path) || typeof key !== 'string' || key.length > 4096) return fail('Invalid request')
    const protocol = channel?.protocol || 'openai'
    if (!protocols.has(protocol)) return fail('Unsupported protocol', 501)
    if (path === '/v1/responses/compact' && !['openai', 'responses'].includes(protocol)) return fail('Responses compact is not supported by this protocol', 501)
    if (path === '/v1/messages/count_tokens' && protocol !== 'anthropic') return fail('Messages token counting is not supported by this protocol', 501)
    if (!validPayload(body)) return fail('Invalid request')
    if (path === '/v1/responses/compact' && (body.stream === true || !Object.hasOwn(body, 'input') || body.input == null)) return fail('Invalid compact request')
    if (path === '/v1/messages/count_tokens' && (body.stream === true || !Array.isArray(body.messages) || !body.messages.length)) return fail('Invalid token-count request')
    let url, payload, upstreamPath, native = false
    try {
      const base = channel.baseURL
      if (protocol === 'openai') {
        upstreamPath = path.slice(3)
        payload = body
      } else if (protocol === 'responses') {
        if (path === '/v1/messages' || path === '/v1/messages/count_tokens') return fail('Messages input is not supported by this Responses adapter', 501)
        upstreamPath = path === '/v1/responses/compact' ? '/responses/compact' : '/responses'
        native = path === '/v1/responses' || path === '/v1/responses/compact'
        payload = native ? body : convertInput(body, protocol)
      } else if (protocol === 'anthropic') {
        if (path === '/v1/responses' || path === '/v1/responses/compact') return fail('Responses input is not supported by this Anthropic adapter', 501)
        upstreamPath = path === '/v1/messages/count_tokens' ? '/messages/count_tokens' : '/messages'
        native = path === '/v1/messages' || path === '/v1/messages/count_tokens'
        payload = native ? body : convertInput(body, protocol)
      } else {
        if (path !== '/v1/chat/completions') return fail('Only Chat Completions input is supported by the Gemini adapter', 501)
        upstreamPath = `/models/${encodeURIComponent(body.model)}:${body.stream ? 'streamGenerateContent?alt=sse' : 'generateContent'}`
        payload = convertInput(body, protocol)
      }
      url = safeUrl(base, upstreamPath)
    } catch (e) { return fail(e.message === 'size' ? 'Request too large' : e.message || 'Unsupported input', e.message === 'size' ? 413 : 400) }
    const headers = { ...jsonHeaders, accept: body.stream ? 'text/event-stream' : 'application/json' }
    if (protocol === 'anthropic' || path === '/v1/messages') { headers['x-api-key'] = key; headers['anthropic-version'] = '2023-06-01' }
    else if (protocol === 'gemini') headers['x-goog-api-key'] = key
    else headers.authorization = `Bearer ${key}`
    let response
    try { response = await fetch(url, { method: 'POST', headers, body: JSON.stringify(payload), signal, redirect: 'error' }) }
    catch { return fail('Upstream connection failed', 502, 'network_error') }
    if (!response.ok) {
      await response.body?.cancel()
      const headers = { 'x-workbuddy-upstream-status': String(response.status), 'x-workbuddy-outcome': 'upstream-http' }
      const retry = retryAfter(response)
      if (retry.value != null) headers['retry-after'] = retry.value
      if (retry.invalid) headers['x-workbuddy-retry-after-invalid'] = 'true'
      return new Response(JSON.stringify({ status: response.status, outcome: 'upstream-http', error: { message: 'Upstream returned an HTTP error', type: 'upstream_error' } }), { status: response.status, headers: { ...jsonHeaders, ...headers } })
    }
    if (body.stream) {
      if (!response.body) return fail('Upstream stream body is missing', 502, 'format_error', { 'x-workbuddy-upstream-status': String(response.status) })
      if (!/^text\/event-stream\b/i.test(response.headers.get('content-type') || '')) { await response.body.cancel(); return fail('Upstream stream format unsupported', 502, 'format_error', { 'x-workbuddy-upstream-status': String(response.status) }) }
      if (protocol === 'openai' || native) {
        const headers = new Headers(response.headers)
        headers.set('x-workbuddy-upstream-status', String(response.status))
        headers.set('x-workbuddy-outcome', 'ok')
        return new Response(response.body, { status: response.status, statusText: response.statusText, headers })
      }
      if (native) return response
      try { return collectSSE(response, protocol, body.model) } catch { return fail('Invalid upstream stream', 502, 'format_error') }
    }
    let data
    try { data = JSON.parse(await readBounded(response, MAX_BODY)) } catch (e) { return fail(e.message === 'size' ? 'Upstream response too large' : 'Invalid upstream JSON', 502, 'format_error', { 'x-workbuddy-upstream-status': String(response.status) }) }
    if (native) return new Response(JSON.stringify(data), { status: response.status, headers: { 'content-type': response.headers.get('content-type') || 'application/json' } })
    try { return Response.json(fromProvider(data, protocol, body.model)) } catch { return fail('Unsupported upstream response format', 502) }
  } catch { return fail('Invalid request', 400) }
}
export async function fetchCatalog({ baseURL, key, protocol = 'openai', signal }) {
  try {
    if (!protocols.has(protocol) || typeof key !== 'string' || key.length > 4096) return fail('Invalid catalog request')
    const url = protocol === 'gemini' ? safeUrl(baseURL, '/models') : safeUrl(baseURL, '/models')
    const headers = { accept: 'application/json' }
    if (protocol === 'anthropic') { headers['x-api-key'] = key; headers['anthropic-version'] = '2023-06-01' }
    else if (protocol === 'gemini') headers['x-goog-api-key'] = key
    else headers.authorization = `Bearer ${key}`
    let response
    try { response = await fetch(url, { headers, signal, redirect: 'error' }) } catch { return fail('Catalog connection failed', 502) }
    if (!response.ok) {
      await response.body?.cancel()
      const headers = { 'x-workbuddy-upstream-status': String(response.status), 'x-workbuddy-outcome': 'upstream-http' }
      const retry = retryAfter(response)
      if (retry.value != null) headers['retry-after'] = retry.value
      if (retry.invalid) headers['x-workbuddy-retry-after-invalid'] = 'true'
      return new Response(JSON.stringify({ status: response.status, outcome: 'upstream-http', error: { message: 'Upstream returned an HTTP error', type: 'upstream_error' } }), { status: response.status, headers: { ...jsonHeaders, ...headers } })
    }
    try {
      const raw = JSON.parse(await readBounded(response, 2 * 1024 * 1024))
      const rows = protocol === 'gemini' ? (raw.models || []).map(m => ({ ...m, id: String(m.name || '').replace(/^models\//, '') })) : (raw.data || raw.models || [])
      return Response.json({ data: rows })
    } catch { return fail('Invalid catalog response', 502) }
  } catch { return fail('Invalid catalog request', 400) }
}
