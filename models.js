// Maps the extended WorkBuddy /v1/models vocabulary into pi-ai model rows.
export class HubError extends Error {
  constructor(code, status = 400) { super(code); this.code = code; this.status = status }
}
export function check(value, code = 'invalid', status = 400) {
  if (!value) throw new HubError(code, status)
}
export const LIMIT = 80
export const effortNames = ['minimal', 'low', 'medium', 'high', 'xhigh', 'max']
export const local = '127.0.0.1'
export function endpoint(input, forbidden = []) {
  check(typeof input === 'string' && input.length < 512 && !/[\s\\?#]/u.test(input), 'address')
  let url
  try { url = new URL(input) } catch { throw new HubError('address') }
  const loopback = [local, 'localhost', '[::1]'].includes(url.hostname)
  check(!url.username && !url.password && (url.protocol === 'https:' || (loopback && url.protocol === 'http:')), 'address')
  check(!['0.0.0.0', '[::]', '169.254.169.254'].includes(url.hostname), 'address')
  check(!loopback || !forbidden.includes(Number(url.port || (url.protocol === 'https:' ? 443 : 80))), 'self')
  const path = url.pathname.replace(/\/+$/, '')
  const special = new Set(['https://ark.cn-beijing.volces.com/api/v3','https://open.bigmodel.cn/api/paas/v4','https://models.github.ai/inference','https://generativelanguage.googleapis.com/v1'])
  check(!path || /^\/(?:[a-zA-Z0-9._~-]+\/)*v1$/.test(path) || special.has(url.origin + path), 'address')
  check(!path || url.protocol === 'https:' || loopback, 'address')
  return url.origin + (path || '/v1')
}
export function keyValue(raw) {
  const key = typeof raw === 'string' ? raw.trim() : ''
  check(/^[!-~]{1,4096}$/.test(key), 'key')
  return key
}
export function displayName(value) {
  check(typeof value === 'string' && /^[^\p{C}\p{Zl}\p{Zp}]{1,36}$/u.test(value.trim()), 'name')
  return value.trim()
}
export function validId(id) {
  return typeof id === 'string' && /^[\w.][\w./:@+~-]{0,159}$/.test(id) && !['constructor','prototype','__proto__'].includes(id)
}
function number(n, fallback) {
  return Number.isSafeInteger(n) && n > 0 && n <= 4194304 ? n : fallback
}
export function modelRow(item) {
  check(validId(item?.id), 'model')
  const input = item.input_modalities ?? item.modalities?.input ?? item.input
  const image = (item.supports_vision ?? item.supports_images ?? item.capabilities?.vision ?? item.supportsImages ??
    (Array.isArray(input) && input.includes('image'))) === true
  const allowed = item.reasoning_efforts ?? item.reasoning?.supportedEfforts
  const efforts = effortNames.filter(level => Array.isArray(allowed) && allowed.includes(level))
  const window = number(item.context_length ?? item.max_input_tokens ?? item.maxAllowedSize ?? item.contextWindow, 128000)
  const max = number(item.max_output_tokens ?? item.max_completion_tokens ?? item.maxOutputTokens ?? item.maxTokens, 8192)
  return {
    id: item.id, input: image ? ['text','image'] : ['text'], contextWindow: window,
    maxTokens: Math.min(max, Math.max(1, Math.floor(window / 2))),
    ...(item.supports_tool_calls === true || item.tools === true || item.capabilities?.tool_calls === true || item.capabilities?.tools === true
      ? { supports_tool_calls: true } : {}),
    ...(item.free === true || item.price === 0 || item.pricing?.prompt === 0 ? { free: true } : {}),
    ...(efforts.length ? { reasoningEfforts: Object.fromEntries(efforts.map(e => [e, e])) } : {}),
  }
}
export function catalog(data, key = '') {
  check(Array.isArray(data), 'catalog')
  const rows = new Map()
  for (const entry of data) {
    if (!validId(entry?.id) || rows.has(entry.id) || entry.supports_tool_calls === false || entry.tools === false
      || entry.capabilities?.tool_calls === false || entry.capabilities?.tools === false) continue
    if (key.length >= 6 && entry.id.includes(key)) continue
    rows.set(entry.id, modelRow(entry))
    if (rows.size >= LIMIT) break
  }
  check(rows.size, 'empty')
  return [...rows.values()]
}
export function manualRows(text, key) {
  check(typeof text === 'string' && text.length <= 13000, 'model')
  const ids = text.split(/[\s,，]+/u).filter(Boolean)
  check(ids.length && ids.length <= LIMIT && ids.every(validId), 'model')
  return catalog(ids.map(id => ({ id })), key)
}
export async function readBounded(stream, limit) {
  const chunks = []
  let length = 0
  check(stream, 'empty')
  const iterator = typeof stream.iterator === 'function' ? stream.iterator({destroyOnReturn: false}) : stream
  for await (const part of iterator) {
    length += part.byteLength
    check(length <= limit, 'size', 413)
    chunks.push(part)
  }
  return Buffer.concat(chunks, length)
}
export async function readJson(stream, limit) {
  const buf = await readBounded(stream, limit)
  let value
  try { value = JSON.parse(buf.toString('utf8')) } catch { throw new HubError('json') }
  check(value && typeof value === 'object' && !Array.isArray(value), 'json')
  return value
}
export function upstreamError(status) {
  const codes = { 400: 'request', 401: 'auth', 402: 'quota', 403: 'auth', 404: 'notFound', 413: 'size', 429: 'rate', 503: 'busy' }
  return new HubError(codes[status] || 'upstream', status >= 400 && status <= 599 ? status : 502)
}
export async function discover(baseURL, key, signal, protocol = 'openai') {
  const deadline = AbortSignal.timeout(12000)
  try {
    const { fetchCatalog } = await import('./protocols.js')
    const response = await fetchCatalog({ baseURL, key, protocol, signal: AbortSignal.any([deadline, signal]) })
    if (!response.ok) { await response.body?.cancel(); throw upstreamError(response.status) }
    const body = await readJson(response.body, 2 * 1024 * 1024)
    return catalog(body.data, key)
  } catch (e) {
    if (e instanceof HubError) throw e
    throw new HubError(signal.aborted ? 'cancelled' : deadline.aborted ? 'timeout' : 'connect', 502)
  }
}

function aliasEntries(channel) {
  return channel.aliases && typeof channel.aliases === 'object' && !Array.isArray(channel.aliases)
    ? Object.entries(channel.aliases) : []
}

/** Resolve an original or channel-local alias to the immutable upstream model id. */
export function resolveModel(channels, requestedId) {
  check(typeof requestedId === 'string' && requestedId.length <= 192, 'model')
  const channel = channels.find(c => typeof c?.id === 'string' && (requestedId.startsWith(c.id + '/') ||
    (typeof c.prefix === 'string' && c.prefix && requestedId.startsWith(c.prefix + '/'))))
  check(channel?.enabled, 'model', 404)
  const slashPrefix = channel.prefix && requestedId.startsWith(channel.prefix + '/')
  const suffix = requestedId.slice((slashPrefix ? channel.prefix : channel.id).length + 1)
  let modelId = suffix
  if (!channel.models.some(m => m.id === modelId)) {
    const alias = aliasEntries(channel).find(([, value]) => value === suffix)
    check(alias, 'model', 404)
    modelId = alias[0]
  }
  const model = channel.models.find(m => m.id === modelId)
  check(model && channel.selected.includes(modelId), 'model', 404)
  return { channel, model, channelId: channel.id, modelId, requestedId, canonicalId: `${channel.id}/${modelId}` }
}

export function published(channels) {
  const rows = []
  for (const c of channels) {
    if (!c.enabled) continue
    for (const m of c.models) {
      if (!c.selected.includes(m.id)) continue
      rows.push({ ...m, id: `${c.id}/${m.id}`, name: `${c.name} · ${m.id}` })
    }
    for (const [modelId, alias] of aliasEntries(c)) {
      const model = c.models.find(m => m.id === modelId)
      if (!model || !c.selected.includes(modelId)) continue
      rows.push({ ...model, id: `${c.id}/${alias}`, name: `${c.name} · ${alias}` })
    }
  }
  return rows
}
