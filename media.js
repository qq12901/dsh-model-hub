import { randomBytes } from 'node:crypto'
import { authenticate, authorizeModel } from './access.js'
import { HubError, check, readJson, upstreamError } from './models.js'

const BODY_LIMIT = 64 * 1024
const RESPONSE_LIMIT = 12 * 1024 * 1024
const MAX_JOBS = 64
const TTL = 15 * 60_000
const jobsByGateway = new WeakMap()
const reservationsByGateway = new WeakMap()
const paths = new Set(['/v1/images/generations', '/v1/images/edits', '/v1/images/models', '/v1/media/models', '/v1/media/tasks', '/v1/videos'])
const now = () => Date.now()
function reply(res, status, body, type = 'application/json; charset=utf-8') {
  if (res.destroyed || res.writableEnded) return
  res.writeHead(status, { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'content-type': type, connection: 'close' })
  res.end(Buffer.isBuffer(body) ? body : JSON.stringify(body))
}
function jobs(gateway) {
  let value = jobsByGateway.get(gateway)
  if (!value) { value = new Map(); jobsByGateway.set(gateway, value) }
  return value
}
function reservations(gateway) {
  let value = reservationsByGateway.get(gateway)
  if (!value) { value = new Set(); reservationsByGateway.set(gateway, value) }
  return value
}
function reserveJob(gateway) {
  const table = jobs(gateway)
  purge(table)
  const pending = reservations(gateway)
  check(table.size + pending.size < MAX_JOBS, 'busy', 429)
  const reservation = {}
  pending.add(reservation)
  return reservation
}
function releaseJob(gateway, reservation) {
  if (reservation) reservationsByGateway.get(gateway)?.delete(reservation)
}
function purge(table) {
  const t = now()
  for (const [id, row] of table) if (row.expires <= t) table.delete(id)
}
function parseTarget(req) {
  let url
  try { url = new URL(req.url, 'http://127.0.0.1') } catch { return null }
  if (url.search) return null
  if (paths.has(url.pathname)) return { kind: url.pathname }
  if (url.pathname === '/v1/media/tasks') return { kind: url.pathname }
  const m = /^\/v1\/videos\/([a-f0-9]{48})(\/(content|cancel))?$/.exec(url.pathname)
  return m ? { kind: 'video', id: m[1], content: m[3] === 'content', cancel: m[3] === 'cancel' } : null
}
function authorized(gateway, principal, supplied, model, expected) {
  check(principal?.kind === 'client' && typeof principal.keyId === 'string' && principal.keyId, 'unauthorized', 401)
  const current = authenticate(gateway.owner, supplied)
  check(current?.kind === 'client' && current.keyId === principal.keyId, 'unauthorized', 401)
  check(typeof model === 'string' && model.length <= 192, 'model')
  const idx = model.indexOf('/')
  const namespace = model.slice(0, idx)
  const channel = gateway.owner.state.channels.find(c => c.enabled && (c.id === namespace || c.prefix === namespace))
  check(idx > 0 && channel?.media === true && (channel.protocol === 'openai' || channel.api === 'openai'), 'mediaDenied', 403)
  const resolved = authorizeModel(gateway.owner.state, channel, model)
  if (gateway.owner.state.preferences?.aliasesEnabled === false) {
    const suffix = model.slice(model.indexOf('/') + 1)
    check(channel.models.some(row => row.id === suffix), 'model', 404)
  }
  const canonicalId = resolved?.modelId ? `${channel.id}/${resolved.modelId}` : null
  const namedKey = gateway.owner.state.keys?.find(row => row.id === current.keyId && row.enabled)
  check(namedKey, 'unauthorized', 401)
  check(namedKey.channels === undefined || (Array.isArray(namedKey.channels) && namedKey.channels.includes(channel.id)), 'model', 403)
  check(namedKey.modelScopeSet === true ? Array.isArray(namedKey.models) && namedKey.models.includes(canonicalId)
    : !namedKey.models?.length || namedKey.models.includes(canonicalId), 'model', 403)
  check(resolved?.modelId && (!expected || expected.channel === channel.id && expected.model === canonicalId && expected.key === current.keyId), 'mediaDenied', 403)
  return { channel, modelId: resolved.modelId, canonicalId }
}
function safeBody(kind, body, modelId) {
  check(body && typeof body === 'object' && !Array.isArray(body), 'request')
  const allowed = kind === '/v1/images/generations'
    ? new Set(['model', 'prompt', 'n', 'size', 'quality', 'style', 'response_format'])
    : new Set(['model', 'prompt', 'seconds', 'size'])
  check(Object.keys(body).every(k => allowed.has(k)), 'request')
  check(typeof body.prompt === 'string' && body.prompt.trim().length > 0 && body.prompt.length <= 4000, 'request')
  if (body.n !== undefined) check(kind === '/v1/images/generations' && Number.isInteger(body.n) && body.n >= 1 && body.n <= 2, 'request')
  if (body.seconds !== undefined) check(kind === '/v1/videos' && Number.isInteger(body.seconds) && body.seconds >= 1 && body.seconds <= 20, 'request')
  for (const field of ['size', 'quality', 'style', 'response_format']) if (body[field] !== undefined) {
    check(typeof body[field] === 'string' && /^[a-zA-Z0-9_-]{1,32}$/.test(body[field]), 'request')
  }
  return { ...body, model: modelId }
}
async function readBytes(req, limit) {
  const chunks = []; let size = 0
  for await (const part of req) {
    size += part.byteLength
    check(size <= limit, 'size', 413)
    chunks.push(Buffer.from(part))
  }
  return Buffer.concat(chunks, size)
}
function multipart(req, bytes, modelId) {
  check(!req.headers['content-encoding'], 'json', 415)
  const type = req.headers['content-type'] || ''
  const match = /^multipart\/form-data\s*;\s*boundary=(?:"([A-Za-z0-9'()+_,\-.\/:=?]{1,70})"|([A-Za-z0-9'()+_,\-.\/:=?]{1,70}))\s*$/i.exec(type)
  check(match, 'json', 415)
  const boundary = Buffer.from(`--${match[1] || match[2]}`)
  const chunks = []
  let cursor = 0
  const fields = new Map()
  while (cursor < bytes.length) {
    const start = bytes.indexOf(boundary, cursor)
    check(start === cursor, 'request')
    cursor = start + boundary.length
    if (bytes.subarray(cursor, cursor + 2).equals(Buffer.from('--'))) { cursor += 2; if (bytes.subarray(cursor).equals(Buffer.from('\r\n'))) cursor += 2; check(cursor === bytes.length, 'request'); break }
    check(bytes.subarray(cursor, cursor + 2).equals(Buffer.from('\r\n')), 'request'); cursor += 2
    const headerEnd = bytes.indexOf(Buffer.from('\r\n\r\n'), cursor)
    check(headerEnd >= cursor && headerEnd - cursor <= 2048, 'request')
    const headerText = bytes.subarray(cursor, headerEnd).toString('latin1')
    const disposition = /^content-disposition:\s*form-data;\s*name="([a-z_]{1,32})"(?:;\s*filename="([A-Za-z0-9_.-]{1,96})")?\s*$/im.exec(headerText)
    check(disposition, 'request')
    const name = disposition[1]
    check(['model','prompt','n','size','quality','style','response_format','image','mask'].includes(name) && !fields.has(name), 'request')
    const dataStart = headerEnd + 4
    const next = bytes.indexOf(Buffer.concat([Buffer.from('\r\n'), boundary]), dataStart)
    check(next >= 0, 'request')
    const value = bytes.subarray(dataStart, next)
    if (name === 'image' || name === 'mask') {
      const mime = /^content-type:\s*(image\/(?:png|jpeg|webp))\s*$/im.exec(headerText)
      check(disposition[2] && mime && value.length > 0 && value.length <= 8 * 1024 * 1024, 'request')
      fields.set(name, { filename: disposition[2], type: mime[1], bytes: value })
    } else {
      check(!disposition[2], 'request')
      fields.set(name, value.toString('utf8'))
    }
    cursor = next + 2
  }
  check(cursor === bytes.length && fields.has('image') && typeof fields.get('prompt') === 'string', 'request')
  const body = { model: fields.get('model') || modelId, prompt: fields.get('prompt') }
  for (const field of ['n','size','quality','style','response_format']) if (fields.has(field)) body[field] = field === 'n' ? Number(fields.get(field)) : fields.get(field)
  const outgoing = safeBody('/v1/images/generations', body, modelId)
  check(outgoing.prompt.length <= 4000, 'request')
  const form = new FormData()
  for (const [field, value] of Object.entries(outgoing)) form.append(field, String(value))
  for (const name of ['image','mask']) if (fields.has(name)) {
    const file = fields.get(name)
    form.append(name, new Blob([file.bytes], { type: file.type }), file.filename)
  }
  return { form, body: { ...outgoing, model: fields.get('model') || modelId } }
}
function getCall(gateway, controller) {
  let finish
  const call = { controller, channel: null, keyId: null, done: new Promise(resolve => { finish = resolve }) }
  call.finish = finish
  gateway.calls.add(call)
  return call
}
function finishCall(gateway, call) {
  if (!call) return
  gateway.calls.delete(call)
  call.finish()
}
function ensureRunning(gateway, signal) {
  signal.throwIfAborted()
  check(gateway.server, 'stopped', 503)
}
function recheck(gateway, supplied, principal, model) {
  return authorized(gateway, principal, supplied, model)
}
async function fetchLimited(response, limit) {
  if (!response.ok) { await response.body?.cancel(); throw upstreamError(response.status) }
  check(response.body, 'upstream', 502)
  const chunks = []; let size = 0
  for await (const chunk of response.body) {
    size += chunk.byteLength
    check(size <= limit, 'size', 413)
    chunks.push(Buffer.from(chunk))
  }
  return Buffer.concat(chunks, size)
}
async function submit({ gateway, req, res, principal, supplied, route, metric }) {
  check(req.method === 'POST', 'notFound', 404)
  const editing = route.kind === '/v1/images/edits'
  if (!editing) check(/^application\/json\b/i.test(req.headers['content-type'] || '') && !req.headers['content-encoding'], 'json', 415)
  check(gateway.calls.size < 4, 'busy', 429)
  let body
  let outgoing
  if (editing) {
    const raw = await readBytes(req, 8 * 1024 * 1024)
    const contentLength = Number(req.headers['content-length'] || raw.length)
    check(contentLength <= 8 * 1024 * 1024, 'size', 413)
    const parsed = multipart(req, raw, '')
    body = parsed.body
    outgoing = parsed.form
  } else body = await readJson(req, BODY_LIMIT)
  const { channel, modelId, canonicalId } = authorized(gateway, principal, supplied, body.model)
  Object.assign(metric, { model: canonicalId, channelId: channel.id, keyId: principal.keyId,
    kind: route.kind.startsWith('/v1/images/') ? 'image' : 'video' })
  if (editing) { outgoing.set('model', modelId) } else outgoing = safeBody(route.kind, body, modelId)
  // Other uploads may have finished parsing while we awaited this body.
  check(gateway.calls.size < 4, 'busy', 429)
  const controller = new AbortController()
  const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(120_000)])
  const call = getCall(gateway, controller); call.channel = channel.id; call.keyId = principal.keyId
  let reservation = null
  const onClose = () => { if (!res.writableEnded) controller.abort() }
  res.once('close', onClose)
  try {
    reservation = route.kind === '/v1/videos' ? reserveJob(gateway) : null
    const key = await gateway.owner.key(channel)
    ensureRunning(gateway, signal)
    const checked = recheck(gateway, supplied, principal, body.model)
    check(checked.canonicalId === canonicalId, 'mediaDenied', 403)
    const response = await fetch(channel.baseURL + route.kind.slice(3), { method: 'POST', redirect: 'error', signal,
      headers: { authorization: `Bearer ${key}`, accept: 'application/json', ...(editing ? {} : { 'content-type': 'application/json' }) },
      body: editing ? outgoing : JSON.stringify(outgoing) })
    const bytes = await fetchLimited(response, RESPONSE_LIMIT)
    let json
    try { json = JSON.parse(bytes.toString('utf8')) } catch { throw new HubError('upstream', 502) }
    check(json && typeof json === 'object' && !Array.isArray(json) && !json.error, 'upstream', 502)
    if (route.kind === '/v1/videos') {
      check(typeof json.id === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(json.id), 'upstream', 502)
      ensureRunning(gateway, signal)
      const current = authorized(gateway, principal, supplied, body.model)
      check(current.canonicalId === canonicalId, 'mediaDenied', 403)
      const id = randomBytes(24).toString('hex')
      const status = typeof json.status === 'string' ? json.status.slice(0, 32) : 'queued'
      jobs(gateway).set(id, { channel: channel.id, model: canonicalId, key: principal.keyId,
        upstreamId: json.id, status, expires: now() + TTL })
      json = { id, object: 'video', status }
    }
    reply(res, 200, json)
  } finally { releaseJob(gateway, reservation); res.off('close', onClose); finishCall(gateway, call) }
}
async function videoRoute({ gateway, req, res, principal, supplied, route, metric }) {
  purge(jobs(gateway)); const row = jobs(gateway).get(route.id)
  check(row, 'notFound', 404)
  const { channel, modelId, canonicalId } = authorized(gateway, principal, supplied, row.model, row)
  Object.assign(metric, { model: canonicalId, channelId: channel.id, keyId: principal.keyId, kind: 'video' })
  if (route.cancel) {
    check(req.method === 'POST', 'notFound', 404)
    check(row.status !== 'cancelled' && row.upstreamId, 'conflict', 409)
  } else check(req.method === 'GET', 'notFound', 404)
  check(typeof row.upstreamId === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(row.upstreamId), 'notFound', 404)
  check(gateway.calls.size < 4, 'busy', 429)
  const controller = new AbortController(); const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(60_000)])
  const call = getCall(gateway, controller); call.channel = channel.id; call.keyId = principal.keyId
  const onClose = () => { if (!res.writableEnded) controller.abort() }; res.once('close', onClose)
  try {
    const key = await gateway.owner.key(channel); signal.throwIfAborted(); recheck(gateway, supplied, principal, row.model)
    const suffix = route.cancel ? `/videos/${encodeURIComponent(row.upstreamId)}/cancel` : route.content ? `/videos/${encodeURIComponent(row.upstreamId)}/content` : `/videos/${encodeURIComponent(row.upstreamId)}`
    const response = await fetch(channel.baseURL + suffix, { method: route.cancel ? 'POST' : 'GET', redirect: 'error', signal,
      headers: { authorization: `Bearer ${key}`, accept: route.content ? 'video/mp4, application/octet-stream' : 'application/json' } })
    const bytes = await fetchLimited(response, RESPONSE_LIMIT)
    if (route.cancel) {
      let value; try { value = JSON.parse(bytes.toString('utf8')) } catch { throw new HubError('upstream', 502) }
      check(value && typeof value === 'object' && !Array.isArray(value) && !value.error &&
        ['cancelled','canceled'].includes(String(value.status || value.state || '').toLowerCase()), 'upstream', 502)
      row.status = 'cancelled'
      reply(res, 200, { id: route.id, object: 'video', status: 'cancelled' })
    } else if (route.content) {
      const type = response.headers.get('content-type') || ''
      check(/^(video\/(?:mp4|webm)|application\/octet-stream)(?:;|$)/i.test(type), 'upstream', 502)
      reply(res, 200, bytes, type.split(';')[0])
    } else {
      let value; try { value = JSON.parse(bytes.toString('utf8')) } catch { throw new HubError('upstream', 502) }
      check(value && typeof value === 'object' && !Array.isArray(value) && !value.error, 'upstream', 502)
      row.status = typeof value.status === 'string' ? value.status.slice(0, 32) : 'unknown'
      reply(res, 200, { id: route.id, object: 'video', status: row.status })
    }
  } finally { res.off('close', onClose); finishCall(gateway, call) }
}
export async function handleMedia({ gateway, req, res, principal, supplied }) {
  const route = parseTarget(req)
  if (!route) return false
  const started = now()
  const metric = { status: 200 }
  try {
    if (route.kind === '/v1/images/models' || route.kind === '/v1/media/models') {
      check(req.method === 'GET', 'notFound', 404)
      check(principal?.kind === 'client' && principal.keyId, 'unauthorized', 401)
      check(authenticate(gateway.owner, supplied)?.keyId === principal.keyId, 'unauthorized', 401)
      const key = gateway.owner.state.keys.find(row => row.id === principal.keyId && row.enabled)
      check(key, 'unauthorized', 401)
      const data = gateway.owner.state.channels.filter(channel => channel.enabled && channel.media === true &&
        (channel.protocol === 'openai' || channel.api === 'openai') &&
        (key.channels === undefined || (Array.isArray(key.channels) && key.channels.includes(channel.id))))
        .flatMap(channel => channel.models.filter(model => channel.selected.includes(model.id) &&
          (key.modelScopeSet === true ? key.models.includes(`${channel.id}/${model.id}`) : !key.models.length || key.models.includes(`${channel.id}/${model.id}`)))
          .map(model => ({ id: `${channel.id}/${model.id}`, object: 'model' })))
      reply(res, 200, { object: 'list', data })
    } else if (route.kind === '/v1/media/tasks') {
      check(req.method === 'GET', 'notFound', 404)
      check(principal?.kind === 'client' && principal.keyId, 'unauthorized', 401)
      check(authenticate(gateway.owner, supplied)?.keyId === principal.keyId, 'unauthorized', 401)
      const table = jobs(gateway); purge(table)
      const data = [...table.entries()].filter(([, row]) => row.key === principal.keyId).map(([id, row]) => ({ id,
        object: 'video', model: row.model, status: row.status || 'queued', expires_at: row.expires }))
      reply(res, 200, { object: 'list', data })
    } else if (route.kind === 'video') await videoRoute({ gateway, req, res, principal, supplied, route, metric })
    else await submit({ gateway, req, res, principal, supplied, route, metric })
  } catch (error) {
    const e = error instanceof HubError ? error : new HubError('connect', 502)
    metric.status = e.status
    reply(res, e.status, { error: { message: `DSH Model Hub: ${e.code}`, type: 'gateway_error', code: e.code } })
  } finally {
    if (metric.model) {
      try {
        gateway.owner.metrics?.record({ at: started, model: metric.model, channelId: metric.channelId,
          status: metric.status, durationMs: now() - started, kind: metric.kind, ...(metric.keyId ? { keyId: metric.keyId } : {}) })
      } catch {}
    }
  }
  return true
}
export function clearMedia(gateway) {
  jobsByGateway.delete(gateway)
  reservationsByGateway.delete(gateway)
}
