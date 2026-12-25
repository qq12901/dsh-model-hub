import { createServer } from 'node:http'
import { once } from 'node:events'
import { Readable } from 'node:stream'
import { readFile } from 'node:fs/promises'
import { createHash, randomBytes } from 'node:crypto'
import manifest from './package.json' with { type: 'json' }
import { check, HubError, local, published, readJson, upstreamError } from './models.js'
import { authenticate, authorizeModel, authorizeGroup, resolveGroupCandidates } from './access.js'
import { ConsoleAuth, handleConsole } from './console.js'
import { fetchInference } from './protocols.js'
import { handleMedia, clearMedia } from './media.js'
import { createScheduler } from './scheduler.js'
import { resolveDirectory } from './directory.js'
import { handleUsage } from './usage.js'
import { handleDiagnostics } from './diagnostics.js'
import { BodyBudget } from './memory.js'

const BODY_LIMIT = 16 * 1024 * 1024
const ENDPOINTS = new Set(['/v1/chat/completions', '/v1/responses', '/v1/messages', '/v1/responses/compact', '/v1/messages/count_tokens'])
const WEB_ROOT = new URL('./web/', import.meta.url)
const ASSETS = new Map([
  ['/assets/base.css', ['base.css', 'text/css; charset=utf-8']],
  ['/assets/channels.css', ['channels.css', 'text/css; charset=utf-8']],
  ['/assets/operations.css', ['operations.css', 'text/css; charset=utf-8']],
  ['/assets/tools.css', ['tools.css', 'text/css; charset=utf-8']],
  ['/assets/pool.css', ['pool.css', 'text/css; charset=utf-8']],
  ['/assets/connect.css', ['connect.css', 'text/css; charset=utf-8']],
  ['/assets/routing.css', ['routing.css', 'text/css; charset=utf-8']],
  ['/assets/preferences.css', ['preferences.css', 'text/css; charset=utf-8']],
  ['/assets/app.js', ['app.js', 'text/javascript; charset=utf-8']],
  ['/assets/channels.js', ['channels.js', 'text/javascript; charset=utf-8']],
  ['/assets/routes.js', ['routes.js', 'text/javascript; charset=utf-8']],
  ['/assets/operations.js', ['operations.js', 'text/javascript; charset=utf-8']],
  ['/assets/rate-validation.js', ['rate-validation.js', 'text/javascript; charset=utf-8']],
  ['/assets/tools.js', ['tools.js', 'text/javascript; charset=utf-8']],
  ['/assets/pool.js', ['pool.js', 'text/javascript; charset=utf-8']],
  ['/assets/connect.js', ['connect.js', 'text/javascript; charset=utf-8']],
  ['/assets/routing.js', ['routing.js', 'text/javascript; charset=utf-8']],
  ['/assets/preferences.js', ['preferences.js', 'text/javascript; charset=utf-8']],
])
const PAGE_PATHS = new Set(['/', '/console', '/dashboard.html', '/hub'])
const securityHeaders = {
  'cache-control': 'no-store',
  'content-security-policy': "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  'x-frame-options': 'DENY',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'cross-origin-resource-policy': 'same-origin',
}
export const digest = token => createHash('sha256').update(token).digest('hex')
export function reply(res, code, body, headers = {}) {
  if (res.destroyed || res.writableEnded) return
  if (res.headersSent) { res.destroy(); return }
  res.writeHead(code, { ...securityHeaders, 'content-type': 'application/json; charset=utf-8', ...headers })
  res.end(JSON.stringify(body))
}
function statusRequest({ method, url: target, headers: h }) {
  if (method !== 'GET' && method !== 'HEAD') return null
  let url
  try { url = new URL(target, 'http://127.0.0.1') } catch { return null }
  if (url.search && (url.searchParams.size !== 1 || !url.searchParams.has('tab')
      || !/^[\w-]{1,48}$/.test(url.searchParams.get('tab') || ''))) return null
  if ((url.pathname === '/health') && !url.search) {
    check(h.origin === undefined || h.origin === `http://${h.host}`, 'denied', 403)
    check(h['sec-fetch-site'] === undefined || ['none', 'same-origin'].includes(h['sec-fetch-site'])
      || (h['sec-fetch-mode'] === 'navigate' && h['sec-fetch-dest'] === 'document'), 'denied', 403)
    return { kind: 'health' }
  }
  if (ASSETS.has(url.pathname) && !url.search) {
    check(h.origin === undefined || h.origin === `http://${h.host}`, 'denied', 403)
    check(h['sec-fetch-site'] === undefined || ['none', 'same-origin'].includes(h['sec-fetch-site']), 'denied', 403)
    return { kind: 'asset', name: url.pathname }
  }
  if (PAGE_PATHS.has(url.pathname)) {
    // The console shell contains no credentials or local state; authentication starts
    // at /console/login. Keep it available to browser/WebView navigation regardless of
    // Origin and Sec-Fetch quirks. API and management routes below remain protected.
    return { kind: 'page' }
  }
  if (url.pathname === '/v1' || url.pathname === '/v1/') {
    if (!(h['sec-fetch-mode'] === 'navigate' && h['sec-fetch-dest'] === 'document')
        && !(h.accept || '').split(',').some(part =>
          /^\s*text\/html\s*(?:;|$)/i.test(part) && !/;\s*q\s*=\s*0(?:\.0*)?\s*(?:;|$)/i.test(part))) return null
    check(h.origin === undefined || h.origin === `http://${h.host}`, 'denied', 403)
    const navigation = h['sec-fetch-mode'] === 'navigate' && h['sec-fetch-dest'] === 'document'
    check(h['sec-fetch-dest'] === undefined || h['sec-fetch-dest'] === 'empty' || h['sec-fetch-dest'] === 'document', 'denied', 403)
    check(h['sec-fetch-site'] === undefined || h['sec-fetch-site'] === 'none' || h['sec-fetch-site'] === 'same-origin' || navigation, 'denied', 403)
    return { kind: 'page' }
  }
  if (url.pathname.startsWith('/assets/')) return { kind: 'missing-asset' }
  return null
}

async function sendPublic(req, res, route, gateway) {
  let contentType, body
  try {
    if (route.kind === 'health') {
      contentType = 'application/json; charset=utf-8'
      body = Buffer.from(JSON.stringify({ ok: true, service: 'dsh-model-hub', version: manifest.version,
        ready: gateway.owner.models().length > 0, api_key_required: true, console_auth_required: true }))
    } else if (route.kind === 'page') {
      contentType = 'text/html; charset=utf-8'
      body = await readFile(new URL('index.html', WEB_ROOT))
    } else if (route.kind === 'asset') {
      const [filename, type] = ASSETS.get(route.name)
      contentType = type
      body = await readFile(new URL(filename, WEB_ROOT))
      check(body.length <= 2 * 1024 * 1024, 'notFound', 404)
    } else {
      reply(res, 404, { error: { message: 'Not found', code: 'notFound' } })
      return
    }
  } catch (e) {
    reply(res, e instanceof HubError ? e.status : 404, { error: { message: 'Not found', code: 'notFound' } })
    return
  }
  res.writeHead(200, { ...securityHeaders, 'content-type': contentType, 'content-length': body.length })
  res.end(req.method === 'HEAD' ? undefined : body)
}
function usageOf(event) {
  const u = event?.usage ?? event?.response?.usage ?? event?.message?.usage
  if (!u) return {}
  const count = n => Number.isSafeInteger(n) && n >= 0 ? n : 0
  const result = {}
  if (u.input_tokens != null || u.prompt_tokens != null) {
    result.input = count(u.prompt_tokens ?? u.input_tokens) + count(u.cache_read_input_tokens) + count(u.cache_creation_input_tokens)
  }
  if (u.output_tokens != null || u.completion_tokens != null) result.output = count(u.completion_tokens ?? u.output_tokens)
  return result
}
function advertised(m) {
  return { id: m.id, name: m.name, object: 'model', owned_by: 'dsh-model-hub',
    input_modalities: m.input, supports_vision: m.input.includes('image'),
    context_length: m.contextWindow, max_output_tokens: m.maxTokens,
    reasoning_efforts: Object.keys(m.reasoningEfforts ?? {}),
    ...(m.supports_tool_calls === true ? { supports_tool_calls: true } : {}),
    ...(m.free === true ? { free: true } : {}) }
}
function translate(value, meter) {
  check(value && typeof value === 'object' && !Array.isArray(value), 'upstream', 502)
  check(!value.error && value.type !== 'error' && value.type !== 'response.failed', 'upstream', 502)
  Object.assign(meter, usageOf(value))
  // The client uses the namespaced ID, not the bare model ID at the upstream.
  if (typeof value.model === 'string') value.model = meter.model
  if (typeof value.message?.model === 'string') value.message.model = meter.model
  if (typeof value.response?.model === 'string') value.response.model = meter.model
  return value
}
async function send(res, data, signal) {
  signal.throwIfAborted()
  if (!res.write(data)) await once(res, 'drain', { signal })
}

// Frame on SSE event boundaries, not TCP packets. Preserve tool deltas, usage-only tails and ordering.
async function streamEvents(body, res, meter, signal) {
  let buffer = '', terminal = false, finished = false
  for await (const text of body.pipeThrough(new TextDecoderStream())) {
    buffer += text
    check(buffer.length < 4 * 1024 * 1024, 'frame', 502)
    for (;;) {
      const sep = /\r?\n\r?\n/.exec(buffer)
      if (!sep) break
      const lines = buffer.slice(0, sep.index).split(/\r?\n/)
      buffer = buffer.slice(sep.index + sep[0].length)
      const data = lines.filter(v => v.startsWith('data:')).map(v => v.slice(5).trimStart()).join('\n')
      if (!data) { await send(res, ': keep-alive\n\n', signal); continue }
      if (data.trim() === '[DONE]') {
        check(finished, 'truncated', 502)
        await send(res, 'data: [DONE]\n\n', signal)
        return
      }
      let value
      try { value = JSON.parse(data) } catch { throw new HubError('frame', 502) }
      translate(value, meter)
      const event = lines.find(v => /^event: *[a-zA-Z0-9_.-]+$/.test(v))
      terminal = ['message_stop','response.completed','response.incomplete'].includes(value.type)
      if (terminal || value.choices?.[0]?.finish_reason != null) finished = true
      await send(res, (event ? event + '\n' : '') + 'data: ' + JSON.stringify(value) + '\n\n', signal)
      if (terminal) return
    }
  }
  check(finished && !buffer.trim(), 'truncated', 502)
}

export class Gateway {
  constructor(owner) {
    this.owner = owner
    if (owner && !owner.gateway) owner.gateway = this
    this.calls = new Set()
    this.recent = []
    this.stats = { requests: 0, failed: 0, input: 0, output: 0 }
    this.consoleAuth = new ConsoleAuth()
    this.scheduler = createScheduler({ config: { get groups() { return owner?.state?.groups ?? [] } }, onEvent: event => {
      if (event.type === 'failure' || event.type === 'success') this.owner.metrics?.event?.(event.type === 'failure' ? 'request-failure' : 'request-success', {
        status: Number(event.status) || 0, channelId: event.channelId, model: event.model,
      })
    } })
    this.sessionSalt = randomBytes(32)
    this.bodyBudget = new BodyBudget()
  }
  issueLogin() {
    return this.consoleAuth.issueLogin(this)
  }
  async open(port) {
    if (this.server) return
    this.consoleAuth.invalidate()
    const server = createServer({ requestTimeout: 30000, headersTimeout: 10000, keepAliveTimeout: 3000 },
      (req, res) => { void this.handle(req, res).catch(error => {
        if (res.headersSent || res.destroyed || res.writableEnded) res.destroy()
        else {
          const err = error instanceof HubError ? error : new HubError('connect', 502)
          reply(res, err.status, { error: { message: `DSH Model Hub: ${err.code}`, type: 'gateway_error', code: err.code } }, { connection: 'close' })
        }
      }) })
    server.maxConnections = 16
    server.on('clientError', (_e, socket) => socket.destroy())
    try {
      server.listen({ host: local, port, exclusive: true })
      await once(server, 'listening')
    } catch (e) {
      server.close()
      throw new HubError(e.code === 'EADDRINUSE' ? 'occupied' : 'listen', 409)
    }
    server.on('error', () => this.owner.onFailure())
    this.server = server
    this.port = server.address().port
    this.baseURL = `http://${local}:${this.port}/v1`
    this.started = Date.now()
    this.token = randomBytes(32).toString('hex')
    server.unref()
  }
  cancel(channel) {
    for (const call of this.calls) if (!channel || call.channel === channel || call.primary === channel) call.controller.abort()
  }
  cancelKey(keyId) {
    for (const call of this.calls) if (keyId && call.keyId === keyId) call.controller.abort()
  }
  async close() {
    const server = this.server
    this.consoleAuth.invalidate()
    if (!server) { clearMedia(this); return }
    this.server = this.token = this.baseURL = this.started = null
    this.cancel()
    const closed = new Promise(resolve => server.close(resolve))
    server.closeAllConnections()
    await Promise.all([closed, ...[...this.calls].map(c => c.done)])
    clearMedia(this)
  }
  async play(_req, res, body, signal) {
    check(this.server && this.token, 'stopped', 503)
    signal?.throwIfAborted()
    const request = Readable.from([Buffer.from(JSON.stringify(body))])
    request.method = 'POST'
    request.url = '/v1/chat/completions'
    request.headers = {
      host: `${local}:${this.port}`,
      authorization: `Bearer ${this.token}`,
      'content-type': 'application/json',
      'content-length': String(Buffer.byteLength(JSON.stringify(body))),
    }
    request.socket = { server: this.server }
    await this.handle(request, res)
  }
  async handle(req, res) {
    const started = Date.now()
    let call, meter, finish, requestId, revokeWatch, attempts = [], releaseBody = null
    try {
      check(this.server && req.socket.server === this.server, 'stopped', 503)
      // The console shell is a public static page; serve it before Host/Origin
      // checks so Android WebViews cannot lose the login screen to header quirks.
      const earlyRoute = statusRequest(req)
      if (earlyRoute?.kind === 'page') return sendPublic(req, res, earlyRoute, this)
      check([`${local}:${this.port}`, `localhost:${this.port}`].includes(req.headers.host), 'denied', 403)
      const publicRoute = earlyRoute
      if (publicRoute) return sendPublic(req, res, publicRoute, this)
      if (await handleConsole(this, req, res)) return
      if (req.method === 'GET' || req.method === 'HEAD') {
        if (req.url === '/legacy' || req.url.startsWith('/legacy?')) {
          return reply(res, 404, { error: { message: 'Not found', code: 'notFound' } })
        }
        if (req.url.startsWith('/assets/')) return reply(res, 404, { error: { message: 'Not found', code: 'notFound' } })
      }
      check(!req.headers.origin && !req.headers['sec-fetch-site'], 'denied', 403)
      const supplied = req.headers.authorization?.match(/^Bearer ([!-~]+)$/i)?.[1] || req.headers['x-api-key']
      const principal = authenticate(this.owner, supplied)
      check(principal && ['internal', 'client'].includes(principal.kind), 'unauthorized', 401)
      const internal = principal.kind === 'internal'
      if (await handleUsage({ gateway: this, req, res, principal })) return
      if (await handleDiagnostics({ gateway: this, req, res, principal })) return
      if (!internal && await handleMedia({ gateway: this, req, res, principal, supplied })) return
      if (req.method === 'GET' && req.url === '/v1/models') {
        const visible = []
        const visibleIds = new Set()
        const aliasesEnabled = this.owner.state.preferences?.aliasesEnabled !== false
        for (const model of published(this.owner.state.channels)) {
          const idx = model.id.indexOf('/')
          const channel = this.owner.state.channels.find(c => c.enabled && c.id === model.id.slice(0, idx))
          if (idx <= 0 || !channel) continue
          const suffix = model.id.slice(idx + 1)
          if (!aliasesEnabled && !channel.models.some(row => row.id === suffix)) continue
          try { authorizeModel(this.owner.state, channel, model.id, principal.keyId) } catch { continue }
          if (!visibleIds.has(model.id)) { visibleIds.add(model.id); visible.push(advertised(model)) }
          // Keep DSH's stable internal IDs, but also advertise the optional public
          // route prefix to external clients that want the user-facing name.
          if (channel.prefix) {
            const publicId = `${channel.prefix}/${model.id.slice(idx + 1)}`
            if (!visibleIds.has(publicId)) {
              try {
                authorizeModel(this.owner.state, channel, publicId, principal.keyId)
                visibleIds.add(publicId)
                visible.push(advertised({ ...model, id: publicId }))
              } catch {}
            }
          }
        }
        for (const group of this.owner.state.groups ?? []) {
          if (group.enabled === false) continue
          for (const member of group.models ?? []) {
            if (member.enabled === false) continue
            const memberPrefix = `${member.channelId}/`
            const modelId = typeof member.id === 'string' && member.id.startsWith(memberPrefix)
              ? member.id.slice(memberPrefix.length) : null
            if (!modelId) continue
            try {
              const groupAuth = principal.kind !== 'internal'
                ? authorizeGroup(this.owner.state, this.owner.state.keys?.find(row => row.id === principal.keyId && row.enabled), group.id, modelId)
                : resolveGroupCandidates(this.owner.state, group.id, modelId)
              if (!groupAuth.members.some(row => row.canonicalId === member.id && row.channelId === member.channelId)) continue
              const id = `${group.id}/${modelId}`
              if (!visibleIds.has(id)) {
                visibleIds.add(id)
                const channel = this.owner.state.channels.find(row => row.id === member.channelId)
                const model = channel?.models.find(row => row.id === modelId)
                if (model) visible.push(advertised({ ...model, id }))
              }
            } catch {}
          }
        }
        return reply(res, 200, { object: 'list', data: visible })
      }
      check(req.method === 'POST' && ENDPOINTS.has(req.url), 'notFound', 404)
      check(/^application\/json\b/i.test(req.headers['content-type'] || '') && !req.headers['content-encoding'], 'json', 415)
      check(this.calls.size < 4, 'busy', 429)
      const bodyLimit = Math.max(1024, Math.min(BODY_LIMIT, Number(this.owner.state.preferences?.maxBodyBytes) || BODY_LIMIT))
      check(Number(req.headers['content-length'] || 0) <= bodyLimit, 'size', 413)
      const controller = new AbortController()
      const deadline = AbortSignal.timeout(300000)
      const signal = AbortSignal.any([controller.signal, deadline])
      call = { controller, deadline, external: !internal, done: new Promise(resolve => { finish = resolve }) }
      this.calls.add(call)
      res.once('close', () => controller.abort())
      const requestedBytes = Number(req.headers['content-length']) || bodyLimit
      releaseBody = await this.bodyBudget.acquire(requestedBytes, this.owner.state.preferences?.bodyMemoryBudgetBytes ?? 0, signal, 5000)
      let body
      try { body = await readJson(req, bodyLimit) } finally { try { releaseBody?.() } finally { releaseBody = null } }
      check(typeof body.model === 'string' && body.model.length <= 192, 'model')
      const idx = body.model.indexOf('/')
      const namespace = body.model.slice(0, idx)
      let resolvedDirectory = resolveDirectory(this.owner.state, { model: body.model, keyId: principal.keyId })
      if (resolvedDirectory.ok && resolvedDirectory.groupId) resolvedDirectory = { ...resolvedDirectory, channelId: undefined }
      const resolvedRoute = resolvedDirectory.ok ? resolvedDirectory : null
      let channel = resolvedDirectory.ok && resolvedDirectory.channelId
        ? this.owner.state.channels.find(c => c.enabled && c.id === resolvedDirectory.channelId)
        : this.owner.state.channels.find(c => c.enabled && (c.id === namespace || c.prefix === namespace))
      const group = !channel && /^g[a-f0-9]{12}$/.test(namespace)
        ? (this.owner.state.groups ?? []).find(row => row.id === namespace && row.enabled !== false) : null
      check((idx > 0 && (channel || group)) || resolvedRoute, 'model', 404)
      if (req.url.startsWith('/v1/messages')) check(this.owner.state.preferences?.messagesEnabled !== false, 'notFound', 404)
      let resolved, id, requestedModel = body.model, candidates = []
      if (group) {
        // Cross-channel routing is an explicit capability: legacy bearer hashes and
        // unnamed internal clients never gain group access implicitly.
        const label = body.model.slice(idx + 1)
        const namedKey = this.owner.state.keys?.find(row => row.id === principal.keyId && row.enabled)
        const groupAuth = principal.kind === 'internal'
          ? resolveGroupCandidates(this.owner.state, group.id, label)
          : authorizeGroup(this.owner.state, namedKey, group.id, label)
        check(principal.kind === 'internal' || namedKey, 'unauthorized', 403)
        candidates = groupAuth.members.map(member => ({ id: member.canonicalId, canonicalId: member.canonicalId,
          channelId: member.channelId, weight: member.weight, priority: member.priority, concurrencyLimit: member.concurrencyLimit }))
        resolved = candidates[0]
        id = groupAuth.canonicalId
        call.group = group.id
        call.channel = resolved.channelId
        call.keyId = principal.keyId
      } else {
        resolved = resolvedRoute?.channelId === channel.id
          ? authorizeModel(this.owner.state, channel, `${channel.id}/${resolvedRoute.modelId}`, principal.keyId)
          : authorizeModel(this.owner.state, channel, body.model, principal.keyId)
        check(resolved && typeof resolved.modelId === 'string', 'model', 404)
        if (this.owner.state.preferences?.aliasesEnabled === false) {
          const canonicalNamespace = body.model.startsWith(`${channel.id}/`)
          const prefixNamespace = !!channel.prefix && body.model.startsWith(`${channel.prefix}/`)
          const requested = canonicalNamespace ? body.model.slice(channel.id.length + 1)
            : prefixNamespace ? body.model.slice(channel.prefix.length + 1) : null
          const rawSelected = channel.models.some(row => row.id === resolved.modelId)
          check(rawSelected && (requested !== null ? requested === resolved.modelId :
            (resolvedRoute?.channelId === channel.id && resolvedRoute.modelId === resolved.modelId)), 'model', 404)
        }
        id = resolved.modelId
        call.channel = channel.id
        call.keyId = principal.keyId
      }
      check(body.stream === undefined || typeof body.stream === 'boolean', 'request')
      if (!['/v1/responses', '/v1/responses/compact', '/v1/messages/count_tokens'].includes(req.url)) check(Array.isArray(body.messages), 'request')
      if (req.url === '/v1/responses/compact') {
        check(body.stream !== true && body.input != null && ['string', 'object'].includes(typeof body.input), 'request')
        if (!group) check(['openai', 'responses'].includes(channel.protocol ?? 'openai'), 'request', 501)
        else candidates = candidates.filter(candidate => ['openai', 'responses'].includes(this.owner.state.channels.find(row => row.id === candidate.channelId)?.protocol ?? 'openai') )
      }
      if (req.url === '/v1/messages/count_tokens') {
        check(body.stream !== true && Array.isArray(body.messages) && body.messages.length > 0, 'request')
        if (!group) check(channel.protocol === 'anthropic', 'request', 501)
        else candidates = candidates.filter(candidate => this.owner.state.channels.find(row => row.id === candidate.channelId)?.protocol === 'anthropic')
      }
      if (group && ['/v1/responses/compact', '/v1/messages/count_tokens'].includes(req.url)) check(candidates.length > 0, 'request', 501)
      meter = { at: started, model: body.model, channelId: channel?.id || resolved.channelId, keyId: principal.keyId,
        stream: !!body.stream, status: 200, input: 0, output: 0 }
      requestId = 'r' + randomBytes(8).toString('hex')
      attempts = []
      this.stats.requests++
      let executedChannel, failover = false, response, executedKey, headers
      if (group) {
        let selectedMember = null
        let waitStarted = 0
        check(candidates.length > 0, 'model', 403)
        const marker = req.headers['x-wb-session']
        check(marker === undefined || (typeof marker === 'string' && /^[A-Za-z0-9._~-]{1,128}$/.test(marker)), 'request')
        const sessionKey = marker ? createHash('sha256').update(this.sessionSalt).update(String(principal.keyId ?? principal.kind))
          .update(group.id).update(id).update(marker).digest('hex') : undefined
        // The scheduler returns at first byte. Keep checking membership through
        // the last frame, even while a stream is idle between chunks.
        revokeWatch = setInterval(() => {
          try {
            const latest = authenticate(this.owner, supplied)
            check(latest?.kind === principal.kind && latest.keyId === principal.keyId, 'unauthorized', 401)
            const liveGroup = (this.owner.state.groups ?? []).find(row => row.id === group.id && row.enabled !== false)
            check(liveGroup, 'unauthorized', 403)
            const liveMembers = latest.kind !== 'internal' ? authorizeGroup(this.owner.state,
              this.owner.state.keys?.find(row => row.id === latest.keyId && row.enabled), group.id, requestedModel.slice(idx + 1)).members
              : resolveGroupCandidates(this.owner.state, group.id, requestedModel.slice(idx + 1)).members
            if (selectedMember) check(liveMembers.some(row => row.canonicalId === selectedMember.canonicalId &&
              row.channelId === selectedMember.channelId), 'unauthorized', 403)
          } catch { call.controller.abort(Object.assign(new Error('authorization-revoked'), { code: 'cancelled' })) }
        }, 50)
        revokeWatch.unref?.()
        response = await this.scheduler.execute({ group, model: id, candidates, ...(sessionKey ? { sessionKey } : {}) }, async (member, attempt) => {
          // Revalidate the client, group scope and exact membership before each hop,
          // then fetch that channel's own credential (never reuse another key).
          signal.throwIfAborted()
          const current = authenticate(this.owner, supplied)
          check(current?.kind === principal.kind && current.keyId === principal.keyId, 'unauthorized', 401)
          const currentKey = this.owner.state.keys?.find(row => row.id === current.keyId && row.enabled)
          const currentGroup = (this.owner.state.groups ?? []).find(row => row.id === group.id && row.enabled !== false)
          const currentMembers = current.kind === 'internal' ? resolveGroupCandidates(this.owner.state, group.id, requestedModel.slice(idx + 1)).members
            : authorizeGroup(this.owner.state, currentKey, group.id, requestedModel.slice(idx + 1)).members
          const currentMember = currentMembers.find(row => row.canonicalId === member.canonicalId && row.channelId === member.channelId)
          check(currentGroup && currentMember, 'unauthorized', 403)
          const target = this.owner.state.channels.find(c => c.id === member.channelId && c.enabled)
          check(target, 'model', 404)
          call.channel = target.id
          selectedMember = member
          if (current.kind !== 'internal') authorizeModel(this.owner.state, target, member.canonicalId, current.keyId)
          const hopKey = await this.owner.key(target)
          signal.throwIfAborted()
          const still = authenticate(this.owner, supplied)
          check(still && still.kind === current.kind && still.keyId === current.keyId, 'unauthorized', 401)
          const latestKey = this.owner.state.keys?.find(row => row.id === still.keyId && row.enabled)
          const latestGroup = (this.owner.state.groups ?? []).find(row => row.id === group.id && row.enabled !== false)
          const latestMembers = still.kind === 'internal' ? resolveGroupCandidates(this.owner.state, group.id, requestedModel.slice(idx + 1)).members
            : authorizeGroup(this.owner.state, latestKey, group.id, requestedModel.slice(idx + 1)).members
          check(latestGroup && latestMembers.some(row => row.canonicalId === member.canonicalId && row.channelId === member.channelId), 'unauthorized', 403)
          const headers = { 'content-type': 'application/json', accept: body.stream ? 'text/event-stream' : 'application/json' }
          if (req.url === '/v1/messages') { headers['x-api-key'] = hopKey; headers['anthropic-version'] = '2023-06-01' }
          else headers.authorization = `Bearer ${hopKey}`
          let result = await fetchInference({ channel: target, key: hopKey, path: req.url,
            body: { ...body, model: member.canonicalId.slice(member.canonicalId.indexOf('/') + 1) }, signal: attempt.signal, headers })
          const attemptRow = attempts.find(row => row.attemptNo === attempt.attempt)
          if (attemptRow) { attemptRow.channelId = target.id; attemptRow.status = result.status; attemptRow.ms = Date.now() - attemptRow.at; attemptRow.channelState = result.ok ? 'healthy' : 'unavailable' }
          if (!result.ok) {
            const outcome = result.headers.get('x-workbuddy-outcome')
            const error = upstreamError(Number(result.headers.get('x-workbuddy-upstream-status')) || result.status)
            error.retryAfter = result.headers.get('retry-after')
            error.retryAfterInvalid = result.headers.has('x-workbuddy-retry-after-invalid')
            const retryStatuses = group.failure?.retryStatuses ?? [502, 503, 504]
            error.retryable = (outcome === 'upstream-http' && retryStatuses.includes(result.status)) ||
              (outcome === 'stream-empty' && result.status === 502 && retryStatuses.includes(502))
            if (attemptRow) attemptRow.errorClass = [401, 402, 403].includes(result.status) ? 'auth' : result.status === 429 ? 'rate_limit' : 'upstream'
            this.owner.metrics?.event?.('attempt-result', { requestId, ...(attemptRow ?? {}), type: 'attempt-result', model: body.model })
            await result.body?.cancel()
            throw error
          }
          if (body.stream) {
            if (!result.body) {
              const error = new HubError('frame', 502); error.retryable = (group.failure?.retryStatuses ?? [502,503,504]).includes(502); throw error
            }
            const reader = result.body.getReader()
            let first
            const firstByteMs = Math.max(1, Math.min(120000, Number(this.owner.state.preferences?.firstByteTimeoutMs) || 30000))
            let firstTimer
            try { first = await Promise.race([reader.read(), new Promise((_, reject) => { firstTimer = setTimeout(() => reject(Object.assign(new Error('first-byte-timeout'), { code: 'timeout' })), firstByteMs) })]) } catch (cause) {
              clearTimeout(firstTimer)
              await reader.cancel().catch(() => {})
              const error = new HubError('connect', 502); error.retryable = true; error.cause = cause; throw error
            } finally { clearTimeout(firstTimer) }
            if (first.done) {
              const error = new HubError('frame', 502); error.retryable = true; throw error
            }
            const bodyStream = new ReadableStream({
              start(controller) { controller.enqueue(first.value) },
              async pull(controller) {
                try { const part = await reader.read(); if (part.done) controller.close(); else controller.enqueue(part.value) }
                catch (error) { controller.error(error) }
              },
              async cancel(reason) { await reader.cancel(reason) },
            })
            result = new Response(bodyStream, { status: result.status, headers: result.headers })
          }
          executedChannel = target
          if (attemptRow) this.owner.metrics?.event?.('attempt-result', { requestId, ...attemptRow, type: 'attempt-result', model: body.model })
          return result
        }, { signal, streaming: !!body.stream,
          idempotent: Number(group.failure?.maxRetries) > 0 && !['/v1/responses/compact', '/v1/messages/count_tokens'].includes(req.url),
          retryStatuses: group.failure?.retryStatuses ?? [502, 503, 504],
          retryBeforeOutput: !!body.stream && Number(group.failure?.maxRetries) > 0 && !['/v1/responses/compact', '/v1/messages/count_tokens'].includes(req.url),
          maxAttempts: Math.min(10, Math.max(1, Number(group.failure?.maxRetries ?? 0) + 1)), timeoutMs: 300000,
          onAttempt: ({ attempt, candidate }) => { if (attempt > 1) { const previous = attempts.find(item => item.attemptNo === attempt - 1); if (previous && waitStarted) { previous.waitMs = Date.now() - waitStarted; this.owner.metrics?.event?.('attempt-wait', { requestId, attemptNo: attempt - 1, channelId: previous.channelId, model: body.model, waitMs: previous.waitMs, errorClass: previous.errorClass }) } } const row = { at: Date.now(), attemptNo: attempt, channelId: candidate.channelId, status: 0, ms: 0, waitMs: 0, channelState: 'unknown', errorClass: 'other' }; attempts.push(row); this.owner.metrics?.event?.('attempt-start', { requestId, ...row, model: body.model }) },
          onBackoff: ({ attempt, delayMs, errorClass }) => {
            const row = attempts.find(item => item.attemptNo === attempt)
            if (row) { row.waitMs = Math.max(0, Math.round(delayMs)); row.errorClass = errorClass === 'upstream-5xx' ? 'upstream' : errorClass === 'network' ? 'network' : 'other' }
            waitStarted = Date.now()
          } })
        failover = attempts.length > 1
      } else {
        executedKey = await this.owner.key(channel)
        signal.throwIfAborted()
        const current = authenticate(this.owner, supplied)
        check(current && current.kind === principal.kind && current.keyId === principal.keyId, 'unauthorized', 401)
        const stillAllowed = authorizeModel(this.owner.state, channel, `${channel.id}/${id}`, current.keyId)
        check(stillAllowed?.modelId === id, 'model', 404)
        headers = { 'content-type': 'application/json', accept: body.stream ? 'text/event-stream' : 'application/json' }
        if (req.url.startsWith('/v1/messages')) { headers['x-api-key'] = executedKey; headers['anthropic-version'] = '2023-06-01' }
        else headers.authorization = `Bearer ${executedKey}`
        // Only fixed, allowlisted API paths; no cookies, client bearer or arbitrary incoming headers leave the phone.
        const inferenceBody = { ...body, model: id }
        response = await fetchInference({ channel, key: executedKey, path: req.url, body: inferenceBody, signal, headers })
        executedChannel = channel
      }
      const upstreamStatus = response.headers?.get?.('x-workbuddy-upstream-status')
      // Never silently replay an upstream request with an ambiguous retry delay.
      const hasRetryAfter = response.headers.has('retry-after')
      if (!group && !['/v1/responses/compact', '/v1/messages/count_tokens'].includes(req.url) && !response.ok &&
          response.headers.get('x-workbuddy-outcome') === 'upstream-http' && upstreamStatus &&
          [502, 503, 504].includes(Number(upstreamStatus)) && channel.fallbackId && !hasRetryAfter) {
        const original = response
        await original.body?.cancel()
        const fallback = this.owner.state.channels.find(c => c.enabled && c.id === channel.fallbackId)
        if (fallback) {
          try {
            // A hidden alias on the fallback must never turn an unavailable raw model
            // into a different model when aliases are disabled.
            if (this.owner.state.preferences?.aliasesEnabled === false) {
              const rawFallback = fallback.models?.some(row => row.id === id) && fallback.selected?.includes(id)
              if (!rawFallback) throw new HubError('model', 404)
            }
            const currentFallback = authenticate(this.owner, supplied)
            check(currentFallback && currentFallback.kind === principal.kind && currentFallback.keyId === principal.keyId, 'unauthorized', 401)
            const fallbackResolved = authorizeModel(this.owner.state, fallback, `${fallback.id}/${id}`, principal.keyId)
            if (this.owner.state.preferences?.aliasesEnabled === false && fallbackResolved.modelId !== id) throw new HubError('model', 404)
            call.primary = channel.id
            call.channel = fallback.id
            executedKey = await this.owner.key(fallback)
            signal.throwIfAborted()
            const afterCredential = authenticate(this.owner, supplied)
            check(afterCredential && afterCredential.kind === principal.kind && afterCredential.keyId === principal.keyId, 'unauthorized', 401)
            authorizeModel(this.owner.state, fallback, `${fallback.id}/${fallbackResolved.modelId}`, principal.keyId)
            const fallbackHeaders = { 'content-type': 'application/json', accept: body.stream ? 'text/event-stream' : 'application/json' }
            if (req.url.startsWith('/v1/messages')) { fallbackHeaders['x-api-key'] = executedKey; fallbackHeaders['anthropic-version'] = '2023-06-01' }
            else fallbackHeaders.authorization = `Bearer ${executedKey}`
            const alternative = await fetchInference({ channel: fallback, key: executedKey,
              path: req.url, body: { ...body, model: fallbackResolved.modelId }, signal, headers: fallbackHeaders })
            if (alternative.ok) {
              response = alternative
              executedChannel = fallback
              failover = true
            } else {
              await alternative.body?.cancel()
              response = original
            }
          } catch (fallbackError) {
            if (signal.aborted) throw fallbackError
            response = original
          }
        }
      }
      meter.channelId = executedChannel?.id || channel.id
      meter.failover = failover
      if (!response.ok) {
        await response.body?.cancel()
        const error = upstreamError(response.status)
        if (!response.headers.has('x-workbuddy-retry-after-invalid')) error.retryAfter = response.headers.get('retry-after')
        throw error
      }
      const type = response.headers.get('content-type') || ''
      meter.ttfb = Date.now() - started
      if (body.stream) {
        if (!response.body || !/^text\/event-stream\b/i.test(type)) {
          await response.body?.cancel(); throw new HubError('frame', 502)
        }
        res.writeHead(200, { ...securityHeaders, 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-store' })
        await streamEvents(response.body, res, meter, signal)
        res.end()
      } else {
        const value = await readJson(response.body, BODY_LIMIT)
        reply(res, 200, translate(value, meter))
      }
    } catch (e) {
      let err = e instanceof HubError ? e : e?.code === 'circuit-open' ? new HubError('busy', 503) : new HubError('connect', 502)
      if (call?.deadline.aborted) err = new HubError('timeout', 504)
      else if (call?.controller.signal.aborted) err = new HubError('cancelled', 499)
      if (meter) { meter.status = err.status; this.stats.failed++ }
      const error = { message: `DSH Model Hub: ${err.code}`, type: 'gateway_error', code: err.code }
      reply(res, err.status === 502 && err.code === 'circuit-open' ? 503 : err.status, { error }, {
        ...(err.retryAfter && !err.retryAfterInvalid ? { 'retry-after': String(err.retryAfter) } : {}), connection: 'close' })
    } finally {
      clearInterval(revokeWatch)
      try { releaseBody?.() } catch {}
      if (meter) {
        this.stats.input += meter.input
        this.stats.output += meter.output
        this.recent.unshift({ ...meter, ms: Date.now() - started })
        this.recent.length = Math.min(this.recent.length, 12)
        try {
          this.owner.metrics?.record({ at: meter.at, requestId, attempts, model: meter.model, channelId: meter.channelId,
            durationMs: Date.now() - started, status: meter.status, input: meter.input,
            output: meter.output, ttfb: meter.ttfb, kind: 'chat',
            failover: !!meter.failover, ...(meter.keyId ? { keyId: meter.keyId } : {}) })
          if (meter.failover) this.owner.metrics?.event?.('failover',
            { status: meter.status, ms: Date.now() - started, channelId: meter.channelId, model: meter.model })
        } catch {}
      }
      if (call) { this.calls.delete(call); finish() }
    }
  }
}
