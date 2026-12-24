import { authorizeGroup, resolveGroupCandidates } from './access.js'
import { resolveDirectory } from './directory.js'
import { reply } from './gateway.js'

const ROUTES = new Set(['/routes/explain', '/v1/routes/explain', '/models/disabled', '/v1/models/disabled',
  '/models/health', '/v1/models/health', '/logs', '/logs/export', '/activity/history'])
const groupIdPattern = /^g[a-f0-9]{12}$/
const modelPattern = /^[A-Za-z0-9][A-Za-z0-9_./:@+~-]{0,191}$/
const MAX_LOG_RANGE_MS = 365 * 24 * 60 * 60 * 1000
const LOG_HEADERS = {
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'cross-origin-resource-policy': 'same-origin',
}

function safeModel(value) {
  return typeof value === 'string' && modelPattern.test(value) && !/^https?:/i.test(value) ? value : ''
}

function fail(res, status, code, method = 'GET') {
  reply(res, status, { error: { type: 'invalid_request_error', code, message: 'Diagnostics request is invalid.' } },
    method === 'HEAD' ? { 'content-length': '0' } : {})
  return true
}

function safeRequest(row) {
  if (!row || typeof row !== 'object') return null
  const result = {
    at: Number.isSafeInteger(row.at) && row.at >= 0 ? row.at : 0,
    requestId: typeof row.requestId === 'string' && /^r[a-f0-9]{16}$/.test(row.requestId) ? row.requestId : '',
    model: safeModel(row.model),
    channelId: typeof row.channelId === 'string' && /^c[a-f0-9]{12}$/.test(row.channelId) ? row.channelId : '',
    status: Number.isSafeInteger(row.status) && row.status >= 100 && row.status <= 599 ? row.status : 0,
    ms: Number.isSafeInteger(row.ms) && row.ms >= 0 ? row.ms : 0,
    input: Number.isSafeInteger(row.input) && row.input >= 0 ? row.input : 0,
    output: Number.isSafeInteger(row.output) && row.output >= 0 ? row.output : 0,
  }
  result.tokens = result.input + result.output
  if (Array.isArray(row.attempts)) result.attempts = row.attempts.slice(0, 12).map(attempt => ({
    at: Number.isSafeInteger(attempt?.at) && attempt.at >= 0 ? attempt.at : 0,
    attemptNo: Number.isSafeInteger(attempt?.attemptNo) && attempt.attemptNo > 0 && attempt.attemptNo <= 32 ? attempt.attemptNo : 0,
    channelId: typeof attempt?.channelId === 'string' && /^c[a-f0-9]{12}$/.test(attempt.channelId) ? attempt.channelId : '',
    status: Number.isSafeInteger(attempt?.status) && attempt.status >= 100 && attempt.status <= 599 ? attempt.status : 0,
    ms: Number.isSafeInteger(attempt?.ms) && attempt.ms >= 0 ? attempt.ms : 0,
    waitMs: Number.isSafeInteger(attempt?.waitMs) && attempt.waitMs >= 0 ? attempt.waitMs : 0,
    channelState: ['healthy', 'cooldown', 'unavailable', 'unknown'].includes(attempt?.channelState) ? attempt.channelState : 'unknown',
    errorClass: ['timeout', 'rate_limit', 'auth', 'upstream', 'network', 'cancelled', 'other'].includes(attempt?.errorClass) ? attempt.errorClass : 'other',
  }))
  if (Number.isSafeInteger(row.ttfb) && row.ttfb >= 0) result.ttfb = row.ttfb
  if (['chat', 'embedding', 'image', 'video'].includes(row.kind)) result.kind = row.kind
  if (typeof row.failover === 'boolean') result.failover = row.failover
  return result
}

function safeEvent(row) {
  if (!row || typeof row !== 'object') return null
  const event = {
    at: Number.isSafeInteger(row.at) && row.at >= 0 ? row.at : 0,
    type: ['start', 'stop', 'request-success', 'request-failure', 'failover', 'sync', 'select', 'error', 'group-reset', 'attempt-start', 'attempt-wait', 'attempt-result'].includes(row.type) ? row.type : '',
    status: Number.isSafeInteger(row.status) && row.status >= 100 && row.status <= 599 ? row.status : 0,
    ms: Number.isSafeInteger(row.ms) && row.ms >= 0 ? row.ms : 0,
    channelId: typeof row.channelId === 'string' && /^c[a-f0-9]{12}$/.test(row.channelId) ? row.channelId : '',
    model: safeModel(row.model),
  }
  if (typeof row.requestId === 'string' && /^r[a-f0-9]{16}$/.test(row.requestId)) event.requestId = row.requestId
  if (Number.isSafeInteger(row.attemptNo) && row.attemptNo > 0 && row.attemptNo <= 32) event.attemptNo = row.attemptNo
  if (Number.isSafeInteger(row.waitMs) && row.waitMs >= 0) event.waitMs = row.waitMs
  if (['healthy', 'cooldown', 'unavailable', 'unknown'].includes(row.channelState)) event.channelState = row.channelState
  if (['timeout', 'rate_limit', 'auth', 'upstream', 'network', 'cancelled', 'other'].includes(row.errorClass)) event.errorClass = row.errorClass
  return event
}

function filteredRows(rows, from, to) {
  return rows.filter(row => row.at >= from && row.at <= to)
}

function parseLogQuery(url, maxLimit) {
  const single = name => {
    const values = url.searchParams.getAll(name)
    return values.length <= 1 ? values[0] : null
  }
  const fromText = single('from'), toText = single('to'), offsetText = single('offset'), limitText = single('limit')
  if ([fromText, toText, offsetText, limitText].some(value => value === null)) return null
  const from = fromText === undefined ? 0 : Number(fromText)
  const to = toText === undefined ? Number.MAX_SAFE_INTEGER : Number(toText)
  const offset = offsetText === undefined ? 0 : Number(offsetText)
  const limit = limitText === undefined ? maxLimit : Number(limitText)
  if (![from, to, offset, limit].every(Number.isSafeInteger) || from < 0 || to < from ||
      (fromText !== undefined && toText !== undefined && to - from > MAX_LOG_RANGE_MS) ||
      offset < 0 || offset > 500 || limit < 1 || limit > maxLimit) return null
  return { from, to, offset, limit }
}

function csvCell(value) {
  let text = String(value == null ? '' : value)
  if (/^[\s\u0000-\u001f]*[=+\-@]/.test(text)) text = `'${text}`
  return `"${text.replace(/[\r\n]+/g, ' ').replace(/"/g, '""')}"`
}

function sendHead(res, status, headers = {}) {
  if (res.destroyed || res.writableEnded || res.headersSent) return
  res.writeHead(status, { ...LOG_HEADERS, ...headers })
  res.end()
}

function handleLocalLogs({ gateway, req, res, url, principal }) {
  if (principal?.kind !== 'internal') return fail(res, 403, 'forbidden', req.method)
  const metrics = gateway?.owner?.metrics
  if (!metrics) return fail(res, 503, 'unavailable', req.method)
  const exportCsv = url.pathname === '/logs/export'
  const activityOnly = url.pathname === '/activity/history'
  const query = parseLogQuery(url, activityOnly ? 100 : 500)
  if (!query) return fail(res, 400, 'invalid_range', req.method)
  const rawRequests = Array.isArray(metrics.recent) ? metrics.recent.slice(0, 500).map(safeRequest).filter(Boolean) : []
  const rawEvents = typeof metrics.events === 'function' ? metrics.events() : Array.isArray(metrics._events) ? metrics._events : []
  const requests = filteredRows(rawRequests, query.from, query.to)
  const events = filteredRows(rawEvents.slice(0, 100).map(safeEvent).filter(Boolean), query.from, query.to)
  if (activityOnly) {
    const data = events.slice(query.offset, query.offset + query.limit)
    const payload = { object: 'list', data, pagination: { offset: query.offset, limit: query.limit, total: events.length }, source: 'local-runtime', upstreamProbed: false }
    return req.method === 'HEAD' ? sendHead(res, 200) : reply(res, 200, payload)
  }
  if (exportCsv) {
    const rows = [
      ['at', 'type', 'requestId', 'model', 'channelId', 'status', 'ms', 'input', 'output', 'tokens', 'attemptNo', 'waitMs', 'channelState', 'errorClass'],
      ...requests.map(row => [row.at, 'request', row.requestId, row.model, row.channelId, row.status, row.ms, row.input, row.output, row.tokens, '', '', '', '']),
      ...events.map(row => [row.at, row.type, row.requestId || '', row.model, row.channelId, row.status, row.ms, '', '', '', row.attemptNo || '', row.waitMs ?? '', row.channelState || '', row.errorClass || '']),
    ]
    const body = rows.map(row => row.map(csvCell).join(',')).join('\r\n') + '\r\n'
    const headers = { ...LOG_HEADERS, 'content-type': 'text/csv; charset=utf-8', 'content-disposition': 'attachment; filename="workbuddy-logs.csv"' }
    if (req.method === 'HEAD') { sendHead(res, 200, headers); return true }
    if (res.destroyed || res.writableEnded) return true
    res.writeHead(200, headers); res.end(body); return true
  }
  const selectedRequests = requests.slice(query.offset, query.offset + query.limit)
  const selectedEvents = events.slice(query.offset, query.offset + Math.min(query.limit, 100))
  const payload = { object: 'logs', requests: selectedRequests, events: selectedEvents,
    pagination: { requests: { offset: query.offset, limit: query.limit, total: requests.length }, events: { offset: query.offset, limit: Math.min(query.limit, 100), total: events.length } },
    source: 'local-runtime', upstreamProbed: false }
  return req.method === 'HEAD' ? sendHead(res, 200) : reply(res, 200, payload)
}

function keyFor(gateway, principal) {
  if (principal?.kind === 'internal') return null
  if (principal?.kind !== 'client' || typeof principal.keyId !== 'string') return false
  const key = (gateway?.owner?.state?.keys || []).find(row => row?.id === principal.keyId && row.enabled === true)
  return key || false
}

function healthRows(gateway) {
  try {
    const rows = gateway?.scheduler?.snapshot?.()?.channels
    return Array.isArray(rows) ? rows : []
  } catch { return [] }
}

function routeRows(gateway, model, groupId, key) {
  const state = gateway.owner.state || {}
  if (groupId) {
    const group = (state.groups || []).find(row => row?.id === groupId && row.enabled !== false)
    if (!group) return null
    const suffix = model.slice(groupId.length + 1)
    const auth = key === null ? resolveGroupCandidates(state, groupId, suffix)
      : authorizeGroup(state, key, groupId, suffix)
    const passive = healthRows(gateway)
    return auth.members.map(member => ({
      groupId, channelId: member.channelId, modelId: member.modelId, canonicalId: member.canonicalId,
      weight: member.weight ?? 1, priority: member.priority ?? 0,
      ...(Number.isSafeInteger(member.concurrencyLimit) ? { concurrencyLimit: member.concurrencyLimit } : {}),
      health: passive.find(row => row.id === member.canonicalId && row.group === groupId)?.health ??
        { state: 'unknown', source: 'passive-runtime', checkedAt: null },
    }))
  }
  const resolved = resolveDirectory(state, { model, keyId: key?.id ?? null })
  if (!resolved.ok) return resolved.code === 'ambiguous' ? resolved.candidates.map(row => ({
    channelId: row.channelId, modelId: row.modelId, canonicalId: row.canonicalId,
    health: { state: 'unknown', source: 'passive-runtime', checkedAt: null },
  })) : null
  return [{ channelId: resolved.channelId, modelId: resolved.modelId, canonicalId: resolved.canonicalId,
    health: { state: 'unknown', source: 'passive-runtime', checkedAt: null } }]
}

function disabledModels(gateway) {
  const rows = []
  for (const channel of gateway?.owner?.state?.channels || []) {
    if (!channel || typeof channel.id !== 'string') continue
    for (const model of Array.isArray(channel.models) ? channel.models : []) {
      if (typeof model?.id !== 'string') continue
      if (channel.enabled !== true) rows.push({ channelId: channel.id, modelId: model.id, canonicalId: `${channel.id}/${model.id}`, state: 'channel_disabled' })
      else if (!Array.isArray(channel.selected) || !channel.selected.includes(model.id))
        rows.push({ channelId: channel.id, modelId: model.id, canonicalId: `${channel.id}/${model.id}`, state: 'not_selected' })
    }
  }
  return rows
}

function authorizedHealth(gateway, key) {
  const state = gateway.owner.state || {}
  const passive = healthRows(gateway)
  const result = []
  for (const group of Array.isArray(state.groups) ? state.groups : []) {
    if (group?.enabled === false || !Array.isArray(group?.models)) continue
    if (key && (!Array.isArray(key.groups) || !key.groups.includes(group.id))) continue
    for (const member of group.models) {
      if (member?.enabled !== true || typeof member.id !== 'string' || typeof member.channelId !== 'string') continue
      const prefix = `${member.channelId}/`
      if (!member.id.startsWith(prefix)) continue
      const modelId = member.id.slice(prefix.length)
      try {
        const authorized = key === null ? resolveGroupCandidates(state, group.id, modelId).members
          : authorizeGroup(state, key, group.id, modelId).members
        if (!authorized.some(row => row.canonicalId === member.id && row.channelId === member.channelId)) continue
      } catch { continue }
      const runtime = passive.find(row => row.group === group.id && row.id === member.id)
      result.push({ groupId: group.id, channelId: member.channelId, modelId, canonicalId: member.id,
        health: runtime?.health ?? { state: 'unknown', source: 'passive-runtime', checkedAt: null } })
    }
  }
  return result
}

/** Read-only, authorization-scoped route explanations and internal disabled-model listing. */
export async function handleDiagnostics({ gateway, req, res, principal } = {}) {
  let url
  try { url = new URL(req?.url || '/', 'http://127.0.0.1') } catch { return false }
  if (!ROUTES.has(url.pathname)) return false
  if (req.method !== 'GET' && req.method !== 'HEAD') return fail(res, 405, 'method_not_allowed', req.method)
  if (!gateway?.owner?.state || !principal) return fail(res, 403, 'forbidden', req.method)

  if (url.pathname === '/logs' || url.pathname === '/logs/export' || url.pathname === '/activity/history')
    return handleLocalLogs({ gateway, req, res, url, principal })

  if (url.pathname.endsWith('/models/disabled')) {
    if (principal.kind !== 'internal') return fail(res, 403, 'forbidden', req.method)
    const data = disabledModels(gateway)
    reply(res, 200, { object: 'list', data, source: 'local-configuration', upstreamProbed: false },
      req.method === 'HEAD' ? { 'content-length': '0' } : {})
    return true
  }

  const key = keyFor(gateway, principal)
  if (key === false) return fail(res, 403, 'forbidden', req.method)
  if (url.pathname.endsWith('/models/health')) {
    const data = authorizedHealth(gateway, key)
    reply(res, 200, { object: 'list', data, source: 'passive-runtime', upstreamProbed: false },
      req.method === 'HEAD' ? { 'content-length': '0' } : {})
    return true
  }
  const modelValues = url.searchParams.getAll('model')
  if (modelValues.length !== 1 || !modelValues[0] || modelValues[0].length > 192 ||
      !/^[A-Za-z0-9][A-Za-z0-9_./:@+~-]*$/.test(modelValues[0])) return fail(res, 400, 'invalid_model', req.method)
  const model = modelValues[0]
  const slash = model.indexOf('/')
  const namespace = slash > 0 ? model.slice(0, slash) : ''
  const groupId = groupIdPattern.test(namespace) ? namespace : null
  try {
    const rows = routeRows(gateway, model, groupId, key)
    if (!rows?.length) return fail(res, 404, 'model_not_found', req.method)
    const slashAt = model.indexOf('/')
    const requestedGroup = slashAt > 0 ? (gateway.owner.state.groups || []).find(row => row?.id === model.slice(0, slashAt)) : null
    reply(res, 200, {
      object: 'route_explanation', model, mode: requestedGroup?.mode ?? 'single-channel', ambiguous: rows.length > 1, candidates: rows,
      source: 'local-configuration+passive-runtime', upstreamProbed: false,
    }, req.method === 'HEAD' ? { 'content-length': '0' } : {})
    return true
  } catch {
    // Do not echo hidden model IDs, channel data, credentials, or internal errors.
    return fail(res, 404, 'model_not_found', req.method)
  }
}
