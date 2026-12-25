import { randomBytes, randomInt, createHash, timingSafeEqual } from 'node:crypto'
import { HubError, check, readJson } from './models.js'
import { validateRate } from './pricing.js'

const CODE_TTL = 2 * 60 * 1000
const SESSION_TTL = 2 * 60 * 60 * 1000
const BODY_LIMIT = 32 * 1024
const actions = new Set(['status', 'add', 'remove', 'rotate', 'toggle', 'select', 'sync',
  'rename', 'alias', 'key-add', 'key-remove', 'key-toggle', 'key-scope', 'group-save', 'group-toggle', 'group-remove', 'group-reset', 'preferences', 'routing', 'probe', 'rate-save', 'rate-remove'])
const fields = new Set(['action', 'revision', 'id', 'enabled', 'selected', 'name', 'baseURL', 'apiKey',
  'manual', 'model', 'alias', 'hash', 'models', 'confirm', 'filters', 'prefix', 'protocol', 'fallbackId', 'media', 'group', 'groups', 'channels', 'preferences', 'rate'])
const playFields = new Set(['model', 'messages', 'stream', 'temperature', 'max_tokens'])
const plain = value => value && typeof value === 'object' && !Array.isArray(value)
const ownKeysOnly = (value, allowed) => Object.keys(value).every(key => allowed.has(key))
const hash = value => createHash('sha256').update(value).digest()
function validTimeZone(value) { try { new Intl.DateTimeFormat('en', { timeZone: value }); return true } catch { return false } }

function sameHash(value, expected) {
  if (typeof value !== 'string' || !expected) return false
  const actual = hash(value)
  return actual.length === expected.length && timingSafeEqual(actual, expected)
}

function send(res, status, body) {
  if (res.destroyed || res.writableEnded) return
  if (res.headersSent) { res.destroy(); return }
  const data = JSON.stringify(body)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(data),
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    'cross-origin-resource-policy': 'same-origin',
    'referrer-policy': 'no-referrer',
    'x-frame-options': 'DENY',
    'content-security-policy': "default-src 'none'; frame-ancestors 'none'; base-uri 'none'",
  })
  res.end(data)
}

function safeError(error) {
  const status = error instanceof HubError ? error.status : 500
  const code = error instanceof HubError ? error.code : 'internal'
  return { status, body: { ok: false, code } }
}

export class ConsoleAuth {
  constructor() {
    this.login = null
    this.session = null
    this.windows = new Map()
  }
  issueLogin(gateway) {
    check(gateway?.server, 'stopped', 503)
    const code = String(randomInt(0, 1_000_000_000_000)).padStart(12, '0')
    const expiresAt = Date.now() + CODE_TTL
    this.login = { hash: hash(code), expiresAt, attempts: 5 }
    this.session = null
    this.windows.clear()
    return { code, expiresAt }
  }
  allowRequest(name, limit) {
    const now = Date.now()
    let window = this.windows.get(name)
    if (!window || now - window.at >= 60_000) {
      window = { at: now, count: 0 }
      this.windows.set(name, window)
    }
    window.count++
    return window.count <= limit
  }
  signIn(code) {
    const current = this.login
    if (!current || Date.now() >= current.expiresAt) {
      this.login = null
      return null
    }
    const valid = typeof code === 'string' && /^\d{12}$/.test(code) && sameHash(code, current.hash)
    if (!valid) {
      if (--current.attempts <= 0) this.login = null
      return null
    }
    this.login = null
    const token = randomBytes(32).toString('base64url')
    const expiresAt = Date.now() + SESSION_TTL
    this.session = { hash: hash(token), expiresAt }
    return { token, expiresAt }
  }
  authenticate(value) {
    if (!this.session || Date.now() >= this.session.expiresAt) {
      this.session = null
      return false
    }
    return sameHash(value, this.session.hash)
  }
  logout() { this.session = null }
  invalidate() { this.login = null; this.session = null; this.windows.clear() }
}

function bearer(req) {
  const match = req.headers.authorization?.match(/^Bearer ([A-Za-z0-9_-]{40,64})$/)
  return match?.[1] || ''
}

function sameOrigin(req, { allowTdsh = false, allowCookie = false } = {}) {
  const headers = req.headers
  const allowedOrigins = new Set([`http://${headers.host}`])
  if (allowTdsh) {
    allowedOrigins.add('http://127.0.0.1:3088')
    allowedOrigins.add('http://localhost:3088')
  }
  return typeof headers.host === 'string' && allowedOrigins.has(headers.origin)
    && (headers['sec-fetch-site'] === undefined || headers['sec-fetch-site'] === 'same-origin'
      || (allowTdsh && headers['sec-fetch-site'] === 'same-site'))
    && (allowCookie || headers.cookie === undefined)
}

async function readConsoleJson(req, options) {
  check(req.headers.origin && sameOrigin(req, options), 'denied', 403)
  check(req.headers['x-wb-console'] === '3', 'denied', 403)
  check(/^application\/json\b/i.test(req.headers['content-type'] || '') && !req.headers['content-encoding'], 'json', 415)
  const length = req.headers['content-length']
  check(length === undefined || (/^\d+$/.test(length) && Number(length) <= BODY_LIMIT), 'size', 413)
  return readJson(req, BODY_LIMIT)
}

function textGroup(group) {
  check((group.id === undefined || /^g[a-f0-9]{12}$/.test(group.id)) && typeof group.name === 'string' && group.name.trim().length > 0
    && group.name.length <= 36 && typeof group.enabled === 'boolean', 'request')
  check(Number.isSafeInteger(group.priority) && group.priority >= 0 && group.priority <= 100000
    && Number.isSafeInteger(group.weight) && group.weight >= 1 && group.weight <= 100000
    && ['primary','round_robin','least_busy','weighted','priority'].includes(group.mode), 'request')
  check(plain(group.sticky) && ownKeysOnly(group.sticky, new Set(['enabled','ttlMs'])) && typeof group.sticky.enabled === 'boolean'
    && Number.isSafeInteger(group.sticky.ttlMs) && group.sticky.ttlMs >= 0 && group.sticky.ttlMs <= 86400000, 'request')
  check(Array.isArray(group.models) && group.models.length > 0 && group.models.length <= 1280, 'request')
  for (const member of group.models) check(plain(member) && ownKeysOnly(member, new Set(['id','channelId','enabled','weight','priority','concurrencyLimit']))
    && typeof member.id === 'string' && /^c[a-f0-9]{12}\/[\w.][\w./:@+~-]{0,159}$/.test(member.id)
    && typeof member.channelId === 'string' && /^c[a-f0-9]{12}$/.test(member.channelId)
    && typeof member.enabled === 'boolean' && Number.isSafeInteger(member.weight) && member.weight >= 1 && member.weight <= 100000
    && Number.isSafeInteger(member.priority) && member.priority >= 0 && member.priority <= 100000
    && Number.isSafeInteger(member.concurrencyLimit) && member.concurrencyLimit >= 0 && member.concurrencyLimit <= 4, 'request')
  check(plain(group.failure) && ownKeysOnly(group.failure, new Set(['maxRetries','cooldownMs','initialBackoffMs','maxBackoffMs','retryStatuses']))
    && Number.isSafeInteger(group.failure.maxRetries) && group.failure.maxRetries >= 0 && group.failure.maxRetries <= 3
    && Number.isSafeInteger(group.failure.cooldownMs) && group.failure.cooldownMs >= 0 && group.failure.cooldownMs <= 3600000
    && (group.failure.initialBackoffMs === undefined || Number.isSafeInteger(group.failure.initialBackoffMs) && group.failure.initialBackoffMs >= 0 && group.failure.initialBackoffMs <= 30000)
    && (group.failure.maxBackoffMs === undefined || Number.isSafeInteger(group.failure.maxBackoffMs) && group.failure.maxBackoffMs >= 0 && group.failure.maxBackoffMs <= 30000)
    && (group.failure.retryStatuses === undefined || (Array.isArray(group.failure.retryStatuses)
      && new Set(group.failure.retryStatuses).size === group.failure.retryStatuses.length && group.failure.retryStatuses.every(code => [502,503,504].includes(code))))
    && (group.failure.initialBackoffMs === undefined || group.failure.maxBackoffMs === undefined || group.failure.maxBackoffMs >= group.failure.initialBackoffMs), 'request')
  if (group.budget !== undefined) check(plain(group.budget) && Object.keys(group.budget).length > 0
    && ownKeysOnly(group.budget, new Set(['maxRequests','maxTokens']))
    && Object.values(group.budget).every(v => Number.isSafeInteger(v) && v > 0), 'request')
  check(plain(group.circuit) && ownKeysOnly(group.circuit, new Set(['failureThreshold','cooldownMs']))
    && Number.isSafeInteger(group.circuit.failureThreshold) && group.circuit.failureThreshold >= 1 && group.circuit.failureThreshold <= 100
    && Number.isSafeInteger(group.circuit.cooldownMs) && group.circuit.cooldownMs >= 0 && group.circuit.cooldownMs <= 3600000, 'request')
}

export function validateManagement(value) {
  check(plain(value) && ownKeysOnly(value, fields), 'request')
  check(typeof value.action === 'string' && actions.has(value.action), 'denied', 403)
  if (value.action !== 'status') check(Number.isSafeInteger(value.revision) && value.revision >= 0, 'request')
  const text = (key, max = 512) => check(typeof value[key] === 'string' && value[key].length > 0 && value[key].length <= max, 'request')
  switch (value.action) {
    case 'status':
      if (value.revision !== undefined) check(Number.isSafeInteger(value.revision) && value.revision >= 0, 'request')
      if (value.filters !== undefined) {
        const filters = value.filters
        check(plain(filters) && ownKeysOnly(filters, new Set(['from', 'to', 'model', 'channelId', 'keyId', 'groupBy'])), 'request')
        for (const key of ['from', 'to']) if (filters[key] !== undefined) {
          check((typeof filters[key] === 'number' && Number.isFinite(filters[key]) && filters[key] >= 0)
            || (typeof filters[key] === 'string' && filters[key].length <= 64), 'request')
        }
        for (const key of ['model', 'channelId', 'keyId']) if (filters[key] !== undefined) {
          check(typeof filters[key] === 'string' && filters[key].length <= 192, 'request')
        }
        if (filters.groupBy !== undefined) {
          check(typeof filters.groupBy === 'string' && filters.groupBy.length <= 16
             && (filters.groupBy === '' || ['time', 'model', 'channel', 'key', 'status'].includes(filters.groupBy)), 'request')
        }
      }
      break
    case 'add': text('name', 36); text('baseURL', 511); text('apiKey', 4096); if (value.manual !== undefined) check(typeof value.manual === 'string' && value.manual.length <= 13000, 'request'); if(value.prefix !== undefined) check(typeof value.prefix === 'string' && value.prefix.length <= 24, 'request'); if(value.protocol !== undefined) check(['openai','responses','anthropic','gemini'].includes(value.protocol), 'request'); break
    case 'routing': text('id',128); check(typeof value.prefix === 'string' && value.prefix.length <= 24 && ['openai','responses','anthropic','gemini'].includes(value.protocol) && typeof value.fallbackId === 'string' && typeof value.media === 'boolean' && value.confirm === true, 'request'); break
    case 'probe': text('id',128); check(value.confirm === true && (value.model === undefined || (typeof value.model === 'string' && value.model.length <= 192)), 'request'); break
    case 'remove': text('id', 128); check(value.confirm === true, 'request'); break
    case 'rotate': text('id', 128); text('apiKey', 4096); break
    case 'toggle': text('id', 128); check(typeof value.enabled === 'boolean', 'request'); break
    case 'select': text('id', 128); check(Array.isArray(value.selected) && value.selected.length <= 80 && value.selected.every(v => typeof v === 'string' && v.length <= 192), 'request'); break
    case 'sync': text('id', 128); break
    case 'rename': text('id', 128); text('name', 36); break
    case 'alias':
      text('id', 128)
      check(typeof value.model === 'string' && /^[\w.][\w./:@+~-]{0,159}$/.test(value.model), 'request')
      check(typeof value.alias === 'string' && (value.alias === '' || /^[\w.][\w./:@+~-]{0,159}$/.test(value.alias)), 'request')
      break
    case 'key-add':
      text('name', 36)
      check(typeof value.hash === 'string' && /^[a-f0-9]{64}$/.test(value.hash), 'request')
      check(Array.isArray(value.models) && value.models.length <= 1280 && value.models.every(v =>
        typeof v === 'string' && /^c[a-f0-9]{12}\/[\w.][\w./:@+~-]{0,159}$/.test(v)), 'request')
      break
    case 'key-remove': text('id', 128); check(value.confirm === true, 'request'); break
    case 'key-toggle': text('id', 128); check(typeof value.enabled === 'boolean', 'request'); break
    case 'key-scope':
      text('id', 128)
      check(Array.isArray(value.models) && value.models.length <= 1280 && value.models.every(v => typeof v === 'string' && /^c[a-f0-9]{12}\/[\w.][\w./:@+~-]{0,159}$/.test(v)), 'request')
      check(Array.isArray(value.groups) && value.groups.length <= 64 && value.groups.every(v => typeof v === 'string' && /^g[a-f0-9]{12}$/.test(v)), 'request')
      check(Array.isArray(value.channels) && value.channels.length <= 8 && value.channels.every(v => typeof v === 'string' && /^c[a-f0-9]{12}$/.test(v)), 'request')
      break
    case 'group-save':
      check(plain(value.group) && ownKeysOnly(value.group, new Set(['id','name','enabled','priority','weight','mode','sticky','models','failure','budget','circuit'])), 'request')
      textGroup(value.group)
      break
    case 'group-toggle': text('id', 128); check(typeof value.enabled === 'boolean', 'request'); break
    case 'group-remove': text('id', 128); check(value.confirm === true, 'request'); break
    case 'group-reset': text('id', 128); break
    case 'preferences':
      check(plain(value.preferences) && ownKeysOnly(value.preferences, new Set(['maxBodyBytes','firstByteTimeoutMs','aliasesEnabled','messagesEnabled','timeZone','retentionDays','bodyMemoryBudgetBytes']))
        && (value.preferences.maxBodyBytes === undefined || Number.isSafeInteger(value.preferences.maxBodyBytes) && value.preferences.maxBodyBytes >= 1048576 && value.preferences.maxBodyBytes <= 16777216)
        && (value.preferences.firstByteTimeoutMs === undefined || Number.isSafeInteger(value.preferences.firstByteTimeoutMs) && value.preferences.firstByteTimeoutMs >= 1000 && value.preferences.firstByteTimeoutMs <= 120000)
        && (value.preferences.aliasesEnabled === undefined || typeof value.preferences.aliasesEnabled === 'boolean')
        && (value.preferences.messagesEnabled === undefined || typeof value.preferences.messagesEnabled === 'boolean')
        && (value.preferences.timeZone === undefined || (typeof value.preferences.timeZone === 'string' && value.preferences.timeZone.length <= 64 && validTimeZone(value.preferences.timeZone)))
        && (value.preferences.retentionDays === undefined || Number.isSafeInteger(value.preferences.retentionDays) && value.preferences.retentionDays >= 0 && value.preferences.retentionDays <= 365)
        && (value.preferences.bodyMemoryBudgetBytes === undefined || (Number.isSafeInteger(value.preferences.bodyMemoryBudgetBytes)
          && (value.preferences.bodyMemoryBudgetBytes === 0 || value.preferences.bodyMemoryBudgetBytes >= 1048576
            && value.preferences.bodyMemoryBudgetBytes <= 67108864))), 'request')
      break
    case 'rate-save':
      check(plain(value.rate) && ownKeysOnly(value.rate, new Set(['model','inputPerMillion','outputPerMillion','currency','updatedAt'])), 'request')
      validateRate(value.rate)
      break
    case 'rate-remove':
      check(typeof value.model === 'string' && /^c[a-f0-9]{12}\/[\w.][\w./:@+~-]{0,159}$/.test(value.model), 'request')
      break
  }
  return value
}

function validatePlay(value) {
  check(plain(value) && ownKeysOnly(value, playFields) && value.stream === true, 'request')
  check(typeof value.model === 'string' && value.model.length > 0 && value.model.length <= 192, 'model')
  check(Array.isArray(value.messages) && value.messages.length > 0 && value.messages.length <= 64, 'request')
  let total = 0
  const messages = value.messages.map(message => {
    check(plain(message) && ownKeysOnly(message, new Set(['role', 'content']))
      && (message.role === 'user' || message.role === 'assistant')
      && typeof message.content === 'string' && message.content.length <= 8192, 'request')
    total += message.content.length
    check(total <= 24_000, 'size', 413)
    return { role: message.role, content: message.content }
  })
  const result = { model: value.model, messages, stream: true }
  if (value.temperature !== undefined) {
    check(typeof value.temperature === 'number' && Number.isFinite(value.temperature) && value.temperature >= 0 && value.temperature <= 2, 'request')
    result.temperature = value.temperature
  }
  if (value.max_tokens !== undefined) {
    check(Number.isSafeInteger(value.max_tokens) && value.max_tokens > 0 && value.max_tokens <= 131072, 'request')
    result.max_tokens = value.max_tokens
  }
  return result
}

export async function handleConsole(gateway, req, res) {
  const url = req.url || ''
  if (!['/console/login', '/console/manage', '/console/logout', '/console/play'].includes(url)) return false
  if (req.method !== 'POST') {
    send(res, 405, { ok: false, code: 'method' })
    return true
  }
  const auth = gateway.consoleAuth
  try {
    const rateKey = url === '/console/login' ? 'login' : url === '/console/play' ? 'play' : 'manage'
    const rateLimit = rateKey === 'login' ? 12 : rateKey === 'play' ? 24 : 120
    if (!auth.allowRequest(rateKey, rateLimit)) throw new HubError('busy', 429)
    if (url === '/console/login') check(req.headers.authorization === undefined, 'denied', 403)
    const value = await readConsoleJson(req, url === '/console/login' ? { allowTdsh: true, allowCookie: true } : undefined)
    if (url === '/console/login') {
      check(plain(value) && ownKeysOnly(value, new Set(['code'])) && typeof value.code === 'string', 'request')
      const session = auth.signIn(value.code)
      check(session, 'unauthorized', 401)
      send(res, 200, { ok: true, token: session.token, expiresAt: session.expiresAt })
      return true
    }

    const supplied = bearer(req)
    check(supplied && auth.authenticate(supplied), 'unauthorized', 401)
    if (url === '/console/logout') {
      check(plain(value) && Object.keys(value).length === 0, 'request')
      auth.logout()
      send(res, 200, { ok: true })
      return true
    }
    if (url === '/console/play') {
      const play = validatePlay(value)
      const ctrl = new AbortController()
      res.once('close', () => { if (!res.writableEnded) ctrl.abort() })
      await gateway.play(req, res, play, ctrl.signal)
      return true
    }
    const args = validateManagement(value)
    const ctrl = new AbortController()
    res.once('close', () => { if (!res.writableEnded) ctrl.abort() })
    const result = await gateway.owner.manage(args, true, ctrl.signal)
    send(res, result.ok ? 200 : result.status, result)
    return true
  } catch (error) {
    const result = safeError(error)
    send(res, result.status, result.body)
    return true
  }
}
