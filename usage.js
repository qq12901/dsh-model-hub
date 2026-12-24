import { reply } from './gateway.js'

const PATHS = new Set(['/usage', '/usage/recent', '/usage/analytics', '/usage/timeseries', '/usage/perf', '/v1/usage', '/v1/usage/recent', '/v1/usage/analytics', '/v1/usage/timeseries', '/v1/usage/perf'])
const MAX_RANGE_MS = 365 * 24 * 60 * 60 * 1000

function fail(res, status, code) {
  reply(res, status, { error: { type: 'invalid_request_error', code, message: 'Usage request is invalid.' } })
  return true
}

/** Read-only local usage compatibility endpoints. Caller must authenticate first. */
export async function handleUsage({ gateway, req, res, principal } = {}) {
  let url
  try { url = new URL(req?.url || '/', 'http://127.0.0.1') } catch { return fail(res, 400, 'invalid_request') }
  if (!PATHS.has(url.pathname)) return false
  if (req.method !== 'GET' && req.method !== 'HEAD') return fail(res, 405, 'method_not_allowed')
  if (!gateway?.owner?.metrics || !principal || principal.kind !== 'client') return fail(res, 403, 'forbidden')

  const now = Date.now()
  const fromText = url.searchParams.get('from')
  const toText = url.searchParams.get('to')
  const from = fromText === null ? now - 30 * 86400000 : Number(fromText)
  const to = toText === null ? now : Number(toText)
  if (!Number.isSafeInteger(from) || !Number.isSafeInteger(to) || from < 0 || to < from || to - from > MAX_RANGE_MS) return fail(res, 400, 'invalid_range')

  const keyId = principal.keyId
  if (typeof keyId !== 'string' || !/^k[a-f0-9]{16}$/.test(keyId)) return fail(res, 403, 'forbidden')
  const metrics = gateway.owner.metrics
  const localPath = url.pathname.replace(/^\/v1/, '')
  const model = url.searchParams.get('model') || undefined
  const channelId = url.searchParams.get('channelId') || undefined
  const outcome = url.searchParams.get('outcome') || undefined
  if (model && (model.length > 192 || !/^[A-Za-z0-9][A-Za-z0-9_./:@+~-]*$/.test(model))) return fail(res, 400, 'invalid_filter')
  if (channelId && !/^c[a-f0-9]{12}$/.test(channelId)) return fail(res, 400, 'invalid_filter')
  if (outcome && !['success', 'failed'].includes(outcome)) return fail(res, 400, 'invalid_filter')
  const offset = Number(url.searchParams.get('offset') || 0)
  const limit = Number(url.searchParams.get('limit') || 50)
  if (!Number.isSafeInteger(offset) || offset < 0 || offset > 500 || !Number.isSafeInteger(limit) || limit < 1 || limit > 100) return fail(res, 400, 'invalid_pagination')
  const stats = metrics.usageSnapshot({ from, to, keyId, ...(model ? { model } : {}), ...(channelId ? { channelId } : {}), ...(outcome ? { outcome } : {}) })
  const output = localPath === '/usage/recent' ? { recent: stats.recent.slice(offset, offset + limit), pagination: { offset, limit, total: stats.recent.length } } :
    localPath === '/usage/analytics' ? { summary: stats.summary, groups: stats.groups } :
      localPath === '/usage/timeseries' ? { timeseries: stats.groups.time || [] } :
        localPath === '/usage/perf' ? { performance: stats.performance } : stats
  output.range = { from, to, defaulted: { from: fromText === null, to: toText === null }, timeZone: metrics.timeZone || 'UTC' }
  reply(res, 200, output, req.method === 'HEAD' ? { 'content-length': '0' } : {})
  return true
}
