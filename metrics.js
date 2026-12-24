const LIMIT = 500
const EVENT_TYPES = new Set(['start', 'stop', 'request-success', 'request-failure', 'failover', 'sync', 'select', 'error', 'group-reset', 'attempt-start', 'attempt-wait', 'attempt-result'])
const CHANNEL = /^c[a-f0-9]{12}$/
const KEY_ID = /^k[a-f0-9]{16}$/
const REQUEST_ID = /^r[a-f0-9]{16}$/
const MODEL = /^[A-Za-z0-9][A-Za-z0-9_./:@+~-]{0,191}$/
const CHANNEL_STATES = new Set(['healthy', 'cooldown', 'unavailable', 'unknown'])
const ERROR_CLASSES = new Set(['timeout', 'rate_limit', 'auth', 'upstream', 'network', 'cancelled', 'other'])

function timestamp(value) {
  if (Number.isSafeInteger(value) && value >= 0) return value
  if (typeof value === 'string') {
    const parsed = Date.parse(value)
    if (Number.isSafeInteger(parsed) && parsed >= 0) return parsed
  }
  return null
}

function count(value) {
  return Number.isSafeInteger(value) && value >= 0 ? value : 0
}

function safeModel(value) {
  return typeof value === 'string' && MODEL.test(value) && !/^https?:/i.test(value) ? value : ''
}
function safeChannel(value) { return typeof value === 'string' && CHANNEL.test(value) ? value : '' }
function safeRequestId(value) { return typeof value === 'string' && REQUEST_ID.test(value) ? value : '' }
function safeAttempt(value) {
  if (!value || typeof value !== 'object') return null
  const at = timestamp(value.at)
  if (at === null || !Number.isSafeInteger(value.attemptNo) || value.attemptNo < 1 || value.attemptNo > 32) return null
  const attempt = { at, attemptNo: value.attemptNo, channelId: safeChannel(value.channelId), status: Number.isSafeInteger(value.status) && value.status >= 100 && value.status <= 599 ? value.status : 0,
    ms: count(value.ms), waitMs: count(value.waitMs), channelState: CHANNEL_STATES.has(value.channelState) ? value.channelState : 'unknown' }
  if (ERROR_CLASSES.has(value.errorClass)) attempt.errorClass = value.errorClass
  return attempt
}
function safeStatus(value) { return Number.isSafeInteger(value) && value >= 100 && value <= 599 ? value : 500 }
function safeRow(value) {
  if (!value || typeof value !== 'object') return null
  const at = timestamp(value.at)
  if (at === null) return null
  const model = safeModel(value.model)
  const channelId = safeChannel(value.channelId)
  const status = safeStatus(value.status)
  const input = count(value.input), output = count(value.output)
  const row = { at, model, ms: count(value.durationMs ?? value.ms), status, input, output, tokens: input + output, channelId }
  if (typeof value.keyId === 'string' && KEY_ID.test(value.keyId)) row.keyId = value.keyId
  if (safeRequestId(value.requestId)) row.requestId = value.requestId
  if (Array.isArray(value.attempts)) {
    row.attempts = value.attempts.slice(0, 12).map(safeAttempt).filter(Boolean)
  }
  if (Number.isSafeInteger(value.ttfb) && value.ttfb >= 0) row.ttfb = value.ttfb
  if (value.kind === 'chat' || value.kind === 'embedding' || value.kind === 'image' || value.kind === 'video') row.kind = value.kind
  if (typeof value.failover === 'boolean') row.failover = value.failover
  return row
}

function aggregate(rows) {
  return rows.reduce((out, row) => {
    out.requests++
    if (row.status >= 400) out.failed++
    out.input += row.input
    out.output += row.output
    out.tokens += row.input + row.output
    out.durationMs += row.ms
    return out
  }, { requests: 0, failed: 0, input: 0, output: 0, tokens: 0, durationMs: 0 })
}

function grouped(rows, keyOf) {
  const buckets = new Map()
  for (const row of rows) {
    const key = keyOf(row)
    if (!buckets.has(key)) buckets.set(key, [])
    buckets.get(key).push(row)
  }
  return [...buckets].map(([key, group]) => ({ key, ...aggregate(group) }))
    .sort((a, b) => String(a.key).localeCompare(String(b.key)))
}

function filterValue(filters, primary, alternate) {
  return filters?.[primary] ?? (alternate ? filters?.[alternate] : undefined)
}

function groupChoice(filters) {
  const requested = filters?.groupBy
  if (requested === '' || requested === undefined || requested === null) return null
  if (requested === 'channelId') return 'channel'
  return ['time', 'model', 'channel', 'key', 'status'].includes(requested) ? requested : null
}

function validTimeZone(value) {
  if (typeof value !== 'string' || value.length > 64) return false
  try { new Intl.DateTimeFormat('en', { timeZone: value }).format(0); return true } catch { return false }
}

function dayKey(at, timeZone) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(at)
  const values = Object.fromEntries(parts.map(part => [part.type, part.value]))
  return `${values.year}-${values.month}-${values.day}`
}

export class Metrics {
  constructor(limit = LIMIT, unit = null) {
    this.limit = Math.max(1, Math.min(LIMIT, Number.isSafeInteger(limit) ? limit : LIMIT))
    this.unit = unit
    this.recent = []
    this.stats = { requests: 0, failed: 0, input: 0, output: 0 }
    this._events = []
    this._write = Promise.resolve()
    this._error = false
    this._loaded = false
    this._loadFailed = false
    this.timeZone = 'UTC'
    this.retentionDays = 0
  }

  configure(preferences = {}) {
    const timeZone = preferences.timeZone ?? 'UTC'
    const retentionDays = preferences.retentionDays ?? 0
    if (!validTimeZone(timeZone) || !Number.isSafeInteger(retentionDays) || retentionDays < 0 || retentionDays > 365) throw new RangeError('invalid metrics preferences')
    this.timeZone = timeZone
    this.retentionDays = retentionDays
    if (this._loaded && !this._loadFailed) {
      const before = `${this.recent.length}:${this._events.length}`
      this.prune()
      if (before !== `${this.recent.length}:${this._events.length}`) this.persist()
    }
    return { timeZone: this.timeZone, retentionDays: this.retentionDays }
  }

  prune(now = Date.now()) {
    if (this.retentionDays <= 0) return false
    const oldRecent = this.recent.length, oldEvents = this._events.length
    const cutoff = now - this.retentionDays * 86400000
    this.recent = this.recent.filter(row => row.at >= cutoff).slice(0, this.limit)
    this._events = this._events.filter(event => event.at >= cutoff).slice(0, 100)
    return oldRecent !== this.recent.length || oldEvents !== this._events.length
  }

  async load() {
    if (this._loaded) return
    this._loaded = true
    if (!this.unit) return
    try {
      const data = await this.unit.loadAll()
      const stored = data?.global
      if (!stored || typeof stored !== 'object') return
      // Accept previous versions which stored only recent rows or cumulative stats.
      this.recent = (Array.isArray(stored.recent) ? stored.recent : []).map(safeRow).filter(Boolean).slice(0, this.limit)
      const stats = stored.stats && typeof stored.stats === 'object' ? stored.stats : {}
      this.stats = {
        requests: count(stats.requests) || this.recent.length,
        failed: count(stats.failed) || this.recent.filter(row => row.status >= 400).length,
        input: count(stats.input) || this.recent.reduce((n, row) => n + row.input, 0),
        output: count(stats.output) || this.recent.reduce((n, row) => n + row.output, 0),
      }
      this._events = (Array.isArray(stored.events) ? stored.events : []).map(event => this.safeEvent(event)).filter(Boolean).slice(0, 100)
      if (this.prune()) this.persist()
    } catch {
      this._error = true
      this._loadFailed = true
    }
  }

  persist() {
    if (!this.unit || !this._loaded || this._loadFailed) return
    const snapshot = { stats: { ...this.stats }, recent: this.recent.map(row => ({ ...row })), events: this._events.map(row => ({ ...row })) }
    this._write = this._write.then(() => this.unit.setGlobal(snapshot)).then(() => { this._error = false }, () => { this._error = true })
  }

  async flush() { await this._write }

  /** Store the fixed allowlisted request metrics; never accepts body or credential fields. */
  record(value = {}) {
    const row = safeRow({ ...value, at: timestamp(value.at) ?? Date.now() })
    if (safeRequestId(value.requestId)) row.requestId = value.requestId
    if (Array.isArray(value.attempts)) row.attempts = value.attempts.slice(0, 12).map(safeAttempt).filter(Boolean)
    if (value.ttfb !== undefined && Number.isSafeInteger(value.ttfb) && value.ttfb >= 0) row.ttfb = value.ttfb
    if (['chat', 'embedding', 'image', 'video'].includes(value.kind)) row.kind = value.kind
    if (typeof value.failover === 'boolean') row.failover = value.failover
    this.recent.unshift(row)
    this.recent.length = Math.min(this.recent.length, this.limit)
    this.prune()
    this.stats.requests++
    if (row.status >= 400) this.stats.failed++
    this.stats.input += row.input
    this.stats.output += row.output
    this.event(row.status >= 400 ? 'request-failure' : 'request-success', row)
    this.persist()
    return { ...row }
  }

  event(type, value = {}) {
    if (!EVENT_TYPES.has(type)) return
    const event = this.safeEvent({ ...value, at: timestamp(value.at) ?? Date.now(), type })
    if (!event) return
    this._events.unshift(event)
    this._events.length = Math.min(this._events.length, 100)
    this.prune()
    this.persist()
  }

  safeEvent(value) {
    if (!value || !EVENT_TYPES.has(value.type)) return null
    const event = { at: timestamp(value.at) ?? Date.now(), type: value.type,
      status: Number.isSafeInteger(value.status) && value.status >= 100 && value.status <= 599 ? value.status : 0,
      ms: count(value.ms), channelId: safeChannel(value.channelId), model: safeModel(value.model) }
    if (safeRequestId(value.requestId)) event.requestId = value.requestId
    if (Number.isSafeInteger(value.attemptNo) && value.attemptNo > 0 && value.attemptNo <= 32) event.attemptNo = value.attemptNo
    if (Number.isSafeInteger(value.waitMs) && value.waitMs >= 0) event.waitMs = value.waitMs
    if (CHANNEL_STATES.has(value.channelState)) event.channelState = value.channelState
    if (ERROR_CLASSES.has(value.errorClass)) event.errorClass = value.errorClass
    return event
  }

  events() { return this._events.map(event => ({ ...event })) }

  history() { return { persistent: Boolean(this.unit), limit: this.limit, retained: this.recent.length, error: this._error } }

  usageSnapshot(filters = {}) {
    const scoped = this.snapshot(filters, 0)
    const rows = scoped.recent
    const latencies = rows.map(row => row.ms).sort((a, b) => a - b)
    const percentile = p => latencies.length ? latencies[Math.min(latencies.length - 1, Math.ceil(latencies.length * p) - 1)] : null
    return { recent: rows, summary: scoped.summary, groups: scoped.groups,
      performance: { requests: rows.length, failed: rows.filter(row => row.status >= 400).length,
        avgDurationMs: latencies.length ? Math.round(latencies.reduce((sum, n) => sum + n, 0) / latencies.length) : null,
        p50DurationMs: percentile(0.5), p95DurationMs: percentile(0.95) } }
  }

  /** Return cumulative runtime totals plus bounded history and optional one-dimension grouping. */
  snapshot(filters = {}, active = 0) {
    if (this.prune()) this.persist()
    const from = timestamp(filterValue(filters, 'from', 'since'))
    const to = timestamp(filterValue(filters, 'to', 'until'))
    const model = typeof filters?.model === 'string' && filters.model ? filters.model : null
    const channelId = typeof filters?.channelId === 'string' && filters.channelId ? filters.channelId : null
    const keyId = typeof filters?.keyId === 'string' && filters.keyId ? filters.keyId : null
    const outcome = filters?.outcome === 'success' || filters?.outcome === 'failed' ? filters.outcome : null
    const rows = this.recent.filter(row => (from === null || row.at >= from) && (to === null || row.at <= to) &&
      (model === null || row.model === model) && (channelId === null || row.channelId === channelId) && (keyId === null || row.keyId === keyId) &&
      (outcome === null || (outcome === 'failed' ? row.status >= 400 : row.status < 400)))
    const allGroups = {
      time: grouped(rows, row => dayKey(row.at, this.timeZone)),
      model: grouped(rows, row => row.model),
      channel: grouped(rows, row => row.channelId),
      status: grouped(rows, row => row.status < 400 ? 'success' : 'failed'),
    }
    const groupBy = groupChoice(filters)
    if (groupBy === 'key') allGroups.key = grouped(rows, row => row.keyId || '')
    const groups = groupBy ? { [groupBy]: allGroups[groupBy] } : allGroups
    const totals = aggregate(rows)
    return {
      stats: { ...this.stats, active: count(active) },
      recent: rows.map(row => ({ ...row })),
      summary: totals,
      groups,
    }
  }
}
