import { randomBytes } from 'node:crypto'
import { Gateway } from './gateway.js'
import { hostPort, registerProvider } from './compat.js'
import { Metrics } from './metrics.js'
import { check, HubError, displayName, discover, endpoint, keyValue, manualRows, published, validId, resolveModel, LIMIT, effortNames } from './models.js'
import { validateRates, validateRate, estimateUsage, PRICE_LIMIT } from './pricing.js'

export const route = 'wb-mobile'
const maxChannels = 8
const maxClientKeys = 64
const credential = id => `workbuddy-hub/${id}`
const initial = () => ({ revision: 0, port: 8789, auto: true, channels: [], clientHash: '', keys: [], groups: [], rates: [],
  preferences: { maxBodyBytes: 16777216, firstByteTimeoutMs: 30000, aliasesEnabled: true, messagesEnabled: true,
    timeZone: 'UTC', retentionDays: 0, bodyMemoryBudgetBytes: 0 } })
const trusted = new Set(['add','remove','client','rotate','toggle','port','rename','alias','key-add','key-toggle','key-remove','key-scope','group-save','group-toggle','group-remove','group-reset','preferences','routing','probe','rate-save','rate-remove'])
export const common = ['status','start','stop','sync','select']

function validatePort(port, state, hostPort) {
  check(Number.isInteger(port) && port >= 1024 && port < 65536 && port !== hostPort, 'port')
  for (const ch of state.channels) endpoint(ch.baseURL, [port,hostPort])
}

function modelScopeId(value) {
  return typeof value === 'string' && /^c[a-f0-9]{12}\/[\w.][\w./:@+~-]{0,159}$/.test(value)
}

function validate(state, hostPort) {
  check(Array.isArray(state.channels) && state.channels.length <= maxChannels && typeof state.auto === 'boolean', 'storage')
  if (state.groups === undefined) state.groups = []
  check(Array.isArray(state.groups) && state.groups.length <= 64, 'storage')
  if (state.preferences === undefined) state.preferences = initial().preferences
  else state.preferences = { ...initial().preferences, ...state.preferences }
  try { new Intl.DateTimeFormat('en', { timeZone: state.preferences.timeZone }).format(0) } catch { check(false, 'storage') }
  check(state.preferences && Number.isSafeInteger(state.preferences.maxBodyBytes) && state.preferences.maxBodyBytes >= 1048576
    && state.preferences.maxBodyBytes <= 16777216 && Number.isSafeInteger(state.preferences.firstByteTimeoutMs)
    && state.preferences.firstByteTimeoutMs >= 1000 && state.preferences.firstByteTimeoutMs <= 120000
    && typeof state.preferences.aliasesEnabled === 'boolean' && typeof state.preferences.messagesEnabled === 'boolean'
    && typeof state.preferences.timeZone === 'string' && Number.isSafeInteger(state.preferences.retentionDays)
    && state.preferences.retentionDays >= 0 && state.preferences.retentionDays <= 365
    && Number.isSafeInteger(state.preferences.bodyMemoryBudgetBytes)
    && (state.preferences.bodyMemoryBudgetBytes === 0 || (state.preferences.bodyMemoryBudgetBytes >= state.preferences.maxBodyBytes && state.preferences.bodyMemoryBudgetBytes <= 67108864)), 'storage')
  check(state.clientHash === '' || /^[a-f0-9]{64}$/.test(state.clientHash), 'storage')
  check(Number.isSafeInteger(state.revision) && state.revision >= 0, 'storage')
  check(Array.isArray(state.rates) && state.rates.length <= PRICE_LIMIT, 'storage')
  const canonicalModels = new Set(state.channels.flatMap(channel => channel.models.map(model => `${channel.id}/${model.id}`)))
  const checkedRates = validateRates(state.rates)
  check(checkedRates.every(rate => canonicalModels.has(rate.model)), 'storage')
  validatePort(state.port, state, hostPort)
  const channelIds = new Set()
  for (const c of state.channels) {
    check(/^c[a-f0-9]{12}$/.test(c.id) && !channelIds.has(c.id) && c.name === displayName(c.name) && typeof c.enabled === 'boolean', 'storage')
    channelIds.add(c.id)
    check(c.baseURL === endpoint(c.baseURL) && Array.isArray(c.models) && c.models.length <= LIMIT, 'storage')
    check(c.prefix === undefined || c.prefix === '' || (typeof c.prefix === 'string' && /^[a-z][a-z0-9_-]{0,23}$/.test(c.prefix) && !/^c[a-f0-9]{12}$/.test(c.prefix)), 'storage')
    check(c.protocol === undefined || ['openai','responses','anthropic','gemini'].includes(c.protocol), 'storage')
    check(c.fallbackId === undefined || c.fallbackId === '' || /^c[a-f0-9]{12}$/.test(c.fallbackId), 'storage')
    check(c.media === undefined || typeof c.media === 'boolean', 'storage')
    check(!c.media || (c.protocol ?? 'openai') === 'openai', 'storage')
    check(c.models.every(m => validId(m.id) && Array.isArray(m.input) && m.input.every(t => ['text','image'].includes(t))
      && Number.isSafeInteger(m.contextWindow) && m.contextWindow > 0 && Number.isSafeInteger(m.maxTokens) && m.maxTokens > 0
      && Object.entries(m.reasoningEfforts || {}).every(([k,v]) => k === v && effortNames.includes(k))), 'storage')
    check(new Set(c.models.map(m => m.id)).size === c.models.length, 'storage')
    check(Array.isArray(c.selected) && c.selected.every(id => c.models.some(m => m.id === id)), 'storage')
    if (c.aliases !== undefined) {
      check(c.aliases && typeof c.aliases === 'object' && !Array.isArray(c.aliases), 'storage')
      const aliasValues = Object.values(c.aliases)
      check(Object.entries(c.aliases).every(([model, alias]) => validId(model) && c.models.some(m => m.id === model) && validId(alias)
        && !c.models.some(m => m.id === alias)), 'storage')
      check(new Set(aliasValues).size === aliasValues.length, 'storage')
    }
  }
  const groupIds = new Set()
  for (const group of state.groups) {
    check(/^g[a-f0-9]{12}$/.test(group.id) && !groupIds.has(group.id), 'storage')
    groupIds.add(group.id)
    check(group.name === displayName(group.name) && typeof group.enabled === 'boolean', 'storage')
    check(Number.isSafeInteger(group.priority) && group.priority >= 0 && group.priority <= 100000
      && Number.isSafeInteger(group.weight) && group.weight > 0 && group.weight <= 100000, 'storage')
    check(['primary','round_robin','least_busy','weighted','priority'].includes(group.mode), 'storage')
    check(group.sticky && typeof group.sticky.enabled === 'boolean' && Number.isSafeInteger(group.sticky.ttlMs)
      && group.sticky.ttlMs >= 0 && group.sticky.ttlMs <= 86400000, 'storage')
    check(Array.isArray(group.models) && group.models.length > 0 && group.models.length <= 1280, 'storage')
    const members = new Set()
    for (const member of group.models) {
      check(modelScopeId(member.id) && /^c[a-f0-9]{12}$/.test(member.channelId) && typeof member.enabled === 'boolean'
        && Number.isSafeInteger(member.weight) && member.weight > 0 && member.weight <= 100000
        && Number.isSafeInteger(member.priority) && member.priority >= 0 && member.priority <= 100000
        && Number.isSafeInteger(member.concurrencyLimit) && member.concurrencyLimit >= 0 && member.concurrencyLimit <= 4, 'storage')
      const channel = state.channels.find(row => row.id === member.channelId)
      check(channel && channel.models.some(row => `${channel.id}/${row.id}` === member.id), 'storage')
      check(!members.has(member.id), 'storage')
      members.add(member.id)
    }
    check(group.failure && Number.isSafeInteger(group.failure.maxRetries) && group.failure.maxRetries >= 0
      && group.failure.maxRetries <= 3 && Number.isSafeInteger(group.failure.cooldownMs)
      && group.failure.cooldownMs >= 0 && group.failure.cooldownMs <= 3600000
      && (group.failure.initialBackoffMs === undefined || Number.isSafeInteger(group.failure.initialBackoffMs) && group.failure.initialBackoffMs >= 0 && group.failure.initialBackoffMs <= 30000)
      && (group.failure.maxBackoffMs === undefined || Number.isSafeInteger(group.failure.maxBackoffMs) && group.failure.maxBackoffMs >= 0 && group.failure.maxBackoffMs <= 30000)
      && (group.failure.retryStatuses === undefined || (Array.isArray(group.failure.retryStatuses)
        && new Set(group.failure.retryStatuses).size === group.failure.retryStatuses.length
        && group.failure.retryStatuses.every(status => [502,503,504].includes(status))))
      && (group.failure.initialBackoffMs === undefined || group.failure.maxBackoffMs === undefined || group.failure.maxBackoffMs >= group.failure.initialBackoffMs), 'storage')
    if (group.budget !== undefined) check(group.budget && typeof group.budget === 'object' && !Array.isArray(group.budget)
      && Object.keys(group.budget).every(key => key === 'maxRequests' || key === 'maxTokens')
      && Object.keys(group.budget).length > 0
      && (group.budget.maxRequests === undefined || Number.isSafeInteger(group.budget.maxRequests) && group.budget.maxRequests > 0)
      && (group.budget.maxTokens === undefined || Number.isSafeInteger(group.budget.maxTokens) && group.budget.maxTokens > 0), 'storage')
    check(group.circuit && Number.isSafeInteger(group.circuit.failureThreshold) && group.circuit.failureThreshold >= 1
      && group.circuit.failureThreshold <= 100 && Number.isSafeInteger(group.circuit.cooldownMs)
      && group.circuit.cooldownMs >= 0 && group.circuit.cooldownMs <= 3600000, 'storage')
  }
  for (const c of state.channels) {
    check(!c.fallbackId || (c.fallbackId !== c.id && state.channels.some(row => row.id === c.fallbackId)), 'storage')
    check(!c.prefix || !state.channels.some(row => row.id !== c.id && (row.prefix === c.prefix || row.id === c.prefix)), 'storage')
  }
  const keys = state.keys ?? []
  check(Array.isArray(keys) && keys.length <= maxClientKeys, 'storage')
  const keyIds = new Set()
  for (const key of keys) {
    check(/^k[a-f0-9]{16}$/.test(key.id) && !keyIds.has(key.id), 'storage')
    keyIds.add(key.id)
    check(key.name === displayName(key.name) && typeof key.enabled === 'boolean' && /^[a-f0-9]{64}$/.test(key.hash), 'storage')
    check(Number.isSafeInteger(key.created) && key.created >= 0 && Array.isArray(key.models)
      && key.models.length <= maxChannels * LIMIT * 2 && key.models.every(modelScopeId), 'storage')
    if (key.groups !== undefined) check(Array.isArray(key.groups) && key.groups.length <= 64
      && key.groups.every(id => groupIds.has(id)) && new Set(key.groups).size === key.groups.length, 'storage')
    check(key.modelScopeSet === undefined || typeof key.modelScopeSet === 'boolean', 'storage')
    if (key.channels !== undefined) check(Array.isArray(key.channels) && key.channels.length <= maxChannels
      && key.channels.every(id => channelIds.has(id)) && new Set(key.channels).size === key.channels.length, 'storage')
    check(new Set(key.models).size === key.models.length, 'storage')
  }
  check(!state.clientHash || !keys.some(key => key.hash === state.clientHash), 'storage')
}

export function safeFailure(e) {
  return { ok: false, code: e instanceof HubError ? e.code : 'storage', status: e instanceof HubError ? e.status : 500 }
}

/** Single controller for the owner panel and restricted agent tool. No raw client key is returned. */
export class Hub {
  constructor(ctx, unit, metricsUnit = null) {
    this.ctx = ctx
    this.unit = unit
    this.state = initial()
    this.gateway = new Gateway(this)
    this.metrics = new Metrics(500, metricsUnit)
    this.hostPort = hostPort(ctx.webServer)
    this.end = new AbortController()
    this.pending = Promise.resolve()
    this.error = null
  }
  async init() {
    const loaded = (await this.unit.loadAll()).global ?? initial()
    // Only missing fields belong to the legacy schema. Never migrate a damaged
    // collection into an empty one and then write it over the original data.
    for (const field of ['groups', 'rates', 'keys']) check(loaded[field] === undefined || Array.isArray(loaded[field]), 'storage')
    check(loaded.preferences === undefined || (loaded.preferences && typeof loaded.preferences === 'object' && !Array.isArray(loaded.preferences)), 'storage')
    const state = { ...loaded, groups: loaded.groups ?? [], rates: loaded.rates ?? [], preferences: { ...initial().preferences, ...loaded.preferences },
      keys: (loaded.keys ?? []).map(key => ({ ...key })) }
    // v1 persisted states predate named client keys and aliases. Keep their revision, clientHash,
    // channels and DSH credentials intact; absent new optional values remain absent on disk until edited.
    validate(state, this.hostPort)
    this.state = state
    // Persist the additive migration only; do not bump revision, expand key scopes,
    // or touch credential records. Older keys retain their exact 3.1 semantics.
    if (loaded.groups === undefined || loaded.preferences === undefined || loaded.preferences.timeZone === undefined
      || loaded.preferences.retentionDays === undefined || loaded.preferences.bodyMemoryBudgetBytes === undefined || loaded.rates === undefined) await this.unit.setGlobal(state)
    await this.metrics.load()
    this.metrics.configure?.(state.preferences)
    if (state.auto) {
      try { await this.start() } catch (e) { this.error = safeFailure(e).code }
    }
  }
  models() {
    let direct = published(this.state.channels)
    if (this.state.preferences?.aliasesEnabled === false) {
      direct = direct.filter(row => {
        const slash = row.id.indexOf('/')
        const channel = this.state.channels.find(item => item.id === row.id.slice(0, slash))
        const suffix = row.id.slice(slash + 1)
        return !!channel?.models.some(model => model.id === suffix)
      })
    }
    const groups = []
    for (const group of this.state.groups) {
      if (!group.enabled) continue
      const seen = new Set()
      for (const member of group.models) {
        const modelId = member.id.slice(member.channelId.length + 1)
        if (seen.has(modelId) || !member.enabled) continue
        const channel = this.state.channels.find(row => row.id === member.channelId)
        const model = channel?.models.find(row => row.id === modelId)
        if (channel?.enabled && channel.selected.includes(modelId) && model) {
          seen.add(modelId)
          groups.push({ ...model, id: `${group.id}/${modelId}`, name: `${group.name} · ${modelId}` })
        }
      }
    }
    return [...direct, ...groups]
  }
  async key(channel) {
    const result = await this.ctx.credentials.readRecord(credential(channel.id))
    // A changed address must never inherit a previously authorized key.
    check(result?.kind === 'grant' && result.payload?.url === channel.baseURL, 'missing', 403)
    return keyValue(result.payload.key)
  }
  async grant(channel, key, create) {
    await this.ctx.credentials.modifyRecord(credential(channel.id), async previous => {
      if (create) check(!previous, 'conflict', 409)
      else check(!previous || previous.payload?.url === channel.baseURL, 'conflict', 409)
      return { kind: 'grant', payload: { url: channel.baseURL, key } }
    })
  }
  async commit(next) {
    next.channels = next.channels.map(channel => ({ ...channel,
      selected: channel.selected.filter(id => channel.models.some(model => model.id === id)),
      aliases: Object.fromEntries(Object.entries(channel.aliases ?? {}).filter(([modelId, alias]) =>
        channel.models.some(model => model.id === modelId) && !channel.models.some(model => model.id === alias))),
    }))
    const canonicalModels = new Set(next.channels.flatMap(channel => channel.models.map(model => `${channel.id}/${model.id}`)))
    next.rates = (next.rates ?? []).filter(rate => canonicalModels.has(rate.model))
    // Catalog refreshes, selection changes and channel revocation may invalidate
    // previously authorized route members. Prune them atomically; never keep a
    // dangling route that would prevent configuration load or point elsewhere.
    next.groups = (next.groups ?? []).map(group => ({ ...group, models: group.models.filter(member => {
      const channel = next.channels.find(row => row.id === member.channelId)
      const modelId = member.id.slice(member.channelId.length + 1)
      return channel?.models.some(model => model.id === modelId) && channel.selected.includes(modelId)
    }) })).filter(group => group.models.length)
    const groupIds = new Set(next.groups.map(group => group.id))
    next.keys = (next.keys ?? []).map(key => ({ ...key,
      ...(key.groups === undefined ? {} : { groups: key.groups.filter(id => groupIds.has(id)) }),
      ...(key.channels === undefined ? {} : { channels: key.channels.filter(id => next.channels.some(channel => channel.id === id)) }),
    }))
    next.revision++
    validate(next, this.hostPort)
    await this.unit.setGlobal(next)
    this.state = next
  }
  view(filters = {}) {
    const g = this.gateway
    const metrics = this.metrics.snapshot(filters, g.calls.size)
    const scheduler = g.scheduler?.snapshot?.() ?? { channels: [], healthSummary: {} }
    const passive = scheduler.channels ?? []
    const healthFor = channel => {
      const rows = passive.filter(row => row.channelId === channel.id)
      const failures = rows.reduce((sum, row) => sum + Number(row.health?.consecutiveFailures || 0), 0)
      const cooling = rows.filter(row => row.health?.state === 'cooldown')
      const state = cooling.length ? 'cooldown' : rows.some(row => row.health?.state === 'degraded') ? 'degraded'
        : rows.some(row => row.health?.state === 'circuit-open') ? 'circuit-open'
          : rows.some(row => row.health?.state === 'healthy') ? 'healthy' : 'unknown'
      const latencies = rows.map(row => row.health?.latencyMs).filter(Number.isFinite)
      const checked = rows.map(row => row.health?.checkedAt).filter(Number.isFinite)
      const cooldowns = cooling.map(row => row.health?.cooldownUntil).filter(Number.isFinite)
      return { state, checkedAt: checked.length ? Math.max(...checked) : null,
        latencyMs: latencies.length ? Math.round(latencies.reduce((a,b) => a+b,0) / latencies.length) : null,
        errorClass: rows.find(row => row.health?.errorClass)?.health.errorClass ?? null,
        consecutiveFailures: failures, cooldownUntil: cooldowns.length ? Math.max(...cooldowns) : null, source: 'passive' }
    }
    const result = {
      revision: this.state.revision, running: !!g.server, port: g.port && g.server ? g.port : this.state.port,
      started: g.started || null, auto: this.state.auto, ready: !!this.registration, error: this.error,
      client: !!this.state.clientHash, route, modelCount: this.models().length,
      channels: this.state.channels.map(c => ({ id: c.id, name: c.name, baseURL: c.baseURL, enabled: c.enabled,
        synced: c.synced, models: c.models, selected: c.selected, aliases: { ...(c.aliases ?? {}) }, health: healthFor(c),
        prefix: c.prefix ?? '', protocol: c.protocol ?? 'openai', fallbackId: c.fallbackId ?? '', media: c.media ?? false })),
      keys: (this.state.keys ?? []).map(k => ({ id: k.id, name: k.name, enabled: k.enabled, models: [...k.models],
        ...(k.modelScopeSet === true ? { modelScopeSet: true } : {}),
        ...(k.groups === undefined ? {} : { groups: [...k.groups] }), ...(k.channels === undefined ? {} : { channels: [...k.channels] }), created: k.created })),
      routeGroups: this.state.groups.map(group => structuredClone(group)),
      preferences: { ...this.state.preferences },
      scheduler: { channels: passive, healthSummary: scheduler.healthSummary ?? {}, resetAvailable: typeof g.scheduler?.reset === 'function' },
      stats: metrics.stats, summary: metrics.summary, groups: metrics.groups,
      recent: metrics.recent, events: this.metrics.events(), history: this.metrics.history(),
    }
    if (filters?.owner === true) {
      result.rates = structuredClone(this.state.rates ?? [])
      const pricingCatalog = {
        channels: this.state.channels.map(channel => ({ id: channel.id, prefix: channel.prefix || '', selected: [...channel.selected],
          models: channel.models.map(model => ({ id: model.id })), aliases: { ...(channel.aliases || {}) } })),
        groups: (this.state.groups || []).map(group => ({ id: group.id,
          models: group.models.map(member => ({ id: member.id, channelId: member.channelId, enabled: member.enabled })) })),
      }
      result.estimate = estimateUsage(this.metrics.recent, result.rates, pricingCatalog)
    }
    return result
  }
  publish() {
    const models = this.models()
    if (!this.gateway.server || !models.length) {
      this.registration?.()
      this.registration = null
      return
    }
    const profile = {
      // Keep the wb-mobile route id stable; changing it would orphan saved model selections.
      displayName: 'DSH Model Hub', baseURL: this.gateway.baseURL, api: 'openai-completions', models,
      compat: { maxTokensField: 'max_tokens', thinkingFormat: 'openai', supportsReasoningEffort: true,
        supportsUsageInStreaming: true, supportsStore: false, supportsDeveloperRole: false },
      maxRequestImageBytes: 8388608, retryPolicy: { mode: 'normal', maxRetries: 1, retryableCodes: ['RATE_LIMIT'] },
    }
    if (this.registration) this.registration.replace(profile)
    else {
      check(!this.ctx.llm.listProviders().some(p => p.id === route), 'duplicate', 409)
      this.registration = registerProvider(this, route, profile)
    }
    this.ctx.emit('llm/models-updated', route)
    this.error = null
  }
  async start() {
    this.end.signal.throwIfAborted()
    try {
      await this.gateway.open(this.state.port)
      this.end.signal.throwIfAborted()
      this.error = null
      this.publish()
      this.metrics.event('start')
    } catch (e) {
      await this.stop()
      this.error = e instanceof HubError ? e.code : 'route'
      throw new HubError(this.error, 409)
    }
  }
  async stop() {
    this.registration?.()
    this.registration = null
    await this.gateway.close()
    this.metrics.event('stop')
    this.error = null
  }
  onFailure() {
    this.pending = this.pending.then(async () => { await this.stop(); this.error = 'listen' }).catch(() => {})
  }
  async dispose() {
    this.end.abort()
    await this.pending
    try { await this.stop() } finally { await this.metrics.flush(); await this.unit.close() }
  }
  async manage(args, owner = false, signal = this.end.signal) {
    const { action } = args
    if (action === 'status') return { ok: true, state: this.view({ ...(args.filters ?? {}), owner: owner === true }) }
    if (!common.includes(action) && !(owner && trusted.has(action))) return safeFailure(new HubError('denied',403))
    const run = this.pending.then(async () => {
      const stop = AbortSignal.any([signal,this.end.signal])
      stop.throwIfAborted()
      check(!owner || args.revision === this.state.revision, 'stale',409)
      await this.change(args, stop)
      return { ok: true, state: this.view({ ...(args.filters ?? {}), owner: owner === true }), ...(args.action === 'probe' ? { probe: this.lastProbe } : {}) }
    }).catch(e => ({ ...safeFailure(e), state: this.view({ ...(args.filters ?? {}), owner: owner === true }) }))
    this.pending = run.then(() => {})
    return run
  }
  addKey(next, args) {
    const name = displayName(args.name)
    check(typeof args.hash === 'string' && /^[a-f0-9]{64}$/.test(args.hash), 'key')
    check(Array.isArray(args.models) && args.models.length <= maxChannels * LIMIT * 2, 'model')
    check((next.keys ?? []).length < maxClientKeys, 'limit')
    check(args.hash !== next.clientHash && !(next.keys ?? []).some(row => row.hash === args.hash), 'conflict', 409)
    check(!(next.keys ?? []).some(row => row.name === name), 'nameUsed')
    const models = []
    for (const requestedId of args.models) {
      const resolved = resolveModel(next.channels, requestedId)
      const id = resolved.canonicalId
      if (!models.includes(id)) models.push(id)
    }
    const key = { id: 'k' + randomBytes(8).toString('hex'), name, hash: args.hash, enabled: true, models, created: Date.now() }
    next.keys = [...(next.keys ?? []), key]
    return key.id
  }
  saveGroup(next, source) {
    check(source && typeof source === 'object' && !Array.isArray(source), 'group')
    const creating = source.id === undefined
    const id = creating ? 'g' + randomBytes(6).toString('hex') : source.id
    check(/^g[a-f0-9]{12}$/.test(id), 'group')
    const existing = next.groups.find(row => row.id === id)
    check(creating ? !existing : !!existing, creating ? 'conflict' : 'group', creating ? 409 : 404)
    const group = { id, name: displayName(source.name), enabled: source.enabled, priority: source.priority,
      weight: source.weight, mode: source.mode, sticky: { enabled: source.sticky?.enabled, ttlMs: source.sticky?.ttlMs },
      models: source.models.map(member => ({ id: member.id, channelId: member.channelId, enabled: member.enabled,
        weight: member.weight, priority: member.priority, concurrencyLimit: member.concurrencyLimit })),
      failure: { maxRetries: source.failure?.maxRetries, cooldownMs: source.failure?.cooldownMs,
        ...(source.failure?.initialBackoffMs === undefined ? {} : { initialBackoffMs: source.failure.initialBackoffMs }),
        ...(source.failure?.maxBackoffMs === undefined ? {} : { maxBackoffMs: source.failure.maxBackoffMs }),
        ...(source.failure?.retryStatuses === undefined && existing?.failure?.retryStatuses !== undefined
          ? { retryStatuses: [...existing.failure.retryStatuses] }
          : source.failure?.retryStatuses === undefined ? {} : { retryStatuses: [...source.failure.retryStatuses] }) },
      ...(source.budget === undefined ? {} : { budget: Object.fromEntries(['maxRequests','maxTokens']
        .filter(key => source.budget[key] !== undefined).map(key => [key, source.budget[key]])) }),
      circuit: { failureThreshold: source.circuit?.failureThreshold, cooldownMs: source.circuit?.cooldownMs } }
    check(!next.groups.some(row => row.id !== id && row.name === group.name), 'nameUsed')
    check(!next.channels.some(channel => channel.prefix === id), 'prefix')
    if (creating) next.groups.push(group)
    else next.groups = next.groups.map(row => row.id === id ? group : row)
    // Explicit group changes cannot grant scopes to existing keys. Remove a
    // revoked group reference from key scopes instead of broadening anything.
  }
  async change(args, signal) {
    const next = structuredClone(this.state)
    const { action, id } = args
    const g = this.gateway
    if (action === 'start') {
      await this.start()
      if (!next.auto) {
        next.auto = true
        try { await this.commit(next) } catch (e) { await this.stop(); throw e }
      }
      return
    }
    if (action === 'group-save') {
      this.saveGroup(next, args.group)
      await this.commit(next)
      this.publish()
      return
    }
    if (action === 'group-toggle') {
      check(typeof args.enabled === 'boolean', 'invalid')
      const group = next.groups.find(row => row.id === id)
      check(group, 'group', 404)
      group.enabled = args.enabled
      await this.commit(next)
      this.publish()
      return
    }
    if (action === 'group-remove') {
      check(args.confirm === true, 'confirm')
      check(next.groups.some(row => row.id === id), 'group', 404)
      next.groups = next.groups.filter(row => row.id !== id)
      next.keys = (next.keys ?? []).map(key => ({ ...key, groups: (key.groups ?? []).filter(value => value !== id) }))
      await this.commit(next)
      this.publish()
      return
    }
    if (action === 'group-reset') {
      check(next.groups.some(group => group.id === id), 'group', 404)
      g.scheduler?.reset?.(id)
      this.metrics.event('group-reset', { groupId: id })
      return
    }
    if (action === 'preferences') {
      const updatedPreferences = { ...next.preferences, ...args.preferences }
      check(updatedPreferences.bodyMemoryBudgetBytes === 0 || updatedPreferences.bodyMemoryBudgetBytes >= updatedPreferences.maxBodyBytes, 'request', 400)
      next.preferences = updatedPreferences
      await this.commit(next)
      this.metrics.configure?.(next.preferences)
      this.publish()
      return
    }
    if (action === 'rate-save') {
      const rate = validateRate(args.rate)
      check(next.channels.some(channel => channel.models.some(model => `${channel.id}/${model.id}` === rate.model)), 'model')
      const rates = next.rates ?? []
      check(rates.some(item => item.model === rate.model) || rates.length < PRICE_LIMIT, 'limit')
      next.rates = [...rates.filter(item => item.model !== rate.model), rate]
      await this.commit(next)
      return
    }
    if (action === 'rate-remove') {
      check(typeof args.model === 'string', 'request')
      check((next.rates ?? []).some(item => item.model === args.model), 'model', 404)
      next.rates = next.rates.filter(item => item.model !== args.model)
      await this.commit(next)
      return
    }
    if (action === 'key-scope') {
      const key = next.keys.find(row => row.id === id)
      check(key, 'key', 404)
      check(Array.isArray(args.models) && Array.isArray(args.groups) && Array.isArray(args.channels), 'scope')
      const knownModels = new Set(next.channels.flatMap(channel => channel.models.map(model => `${channel.id}/${model.id}`)))
      check(args.models.length <= maxChannels * LIMIT * 2 && args.models.every(modelScopeId) && args.models.every(model => knownModels.has(model)), 'scope')
      check(args.groups.length <= next.groups.length && args.groups.every(value => next.groups.some(group => group.id === value)), 'scope')
      check(args.channels.length <= maxChannels && args.channels.every(value => next.channels.some(channel => channel.id === value)), 'scope')
      key.models = [...new Set(args.models)]; key.modelScopeSet = true
      key.groups = [...new Set(args.groups)]; key.channels = [...new Set(args.channels)]
      await this.commit(next)
      for (const call of g.calls) if (call.keyId === key.id) call.controller.abort()
      return
    }
    if (action === 'stop') {
      await this.stop()
      if (next.auto) { next.auto = false; await this.commit(next) }
      return
    }
    if (action === 'port') {
      check(!g.server, 'stopFirst')
      validatePort(args.port, next, this.hostPort)
      next.port = args.port
      await this.commit(next)
      this.error = null
      return
    }
    if (action === 'client') {
      check(args.hash === '' || (typeof args.hash === 'string' && /^[a-f0-9]{64}$/.test(args.hash)), 'key')
      check(!args.hash || !(next.keys ?? []).some(key => key.hash === args.hash), 'conflict', 409)
      next.clientHash = args.hash
      await this.commit(next)
      for (const call of g.calls) if (call.external) call.controller.abort()
      return
    }
    if (action === 'add') {
      check(next.channels.length < maxChannels, 'limit')
      const name = displayName(args.name)
      check(!next.channels.some(c => c.name === name), 'nameUsed')
      const baseURL = endpoint(args.baseURL, [this.hostPort,next.port])
      const key = keyValue(args.apiKey)
      check(key.length < 6 || (!baseURL.includes(key) && !name.includes(key)), 'key')
      const manual = Boolean(args.manual?.trim())
      const protocol = args.protocol ?? 'openai'
      check(['openai','responses','anthropic','gemini'].includes(protocol), 'protocol')
      const prefix = args.prefix ?? ''
      check(prefix === '' || (typeof prefix === 'string' && /^[a-z][a-z0-9_-]{0,23}$/.test(prefix) && !/^c[a-f0-9]{12}$/.test(prefix)), 'prefix')
      check(!prefix || !next.channels.some(c => c.prefix === prefix || c.id === prefix), 'prefix')
      check(!prefix || !next.groups.some(group => group.id === prefix), 'prefix')
      const models = manual ? manualRows(args.manual, key) : await discover(baseURL, key, signal, protocol)
      signal.throwIfAborted()
      const channel = { id: 'c' + randomBytes(6).toString('hex'), name, baseURL, enabled: true, prefix, protocol, fallbackId: '', media: false,
        synced: manual ? 0 : Date.now(), models, selected: models.slice(0, 12).map(m => m.id), aliases: {} }
      next.channels.push(channel)
      await this.grant(channel, key, true)
      try { await this.commit(next) } catch (e) {
        await this.ctx.credentials.deleteRecord(credential(channel.id))
        throw e
      }
    } else if (action === 'key-add') {
      this.addKey(next, args)
      await this.commit(next)
    } else if (action === 'key-toggle') {
      check(typeof args.enabled === 'boolean', 'invalid')
      const key = (next.keys ?? []).find(row => row.id === id)
      check(key, 'key', 404)
      key.enabled = args.enabled
      await this.commit(next)
      if (!key.enabled) g.cancelKey(key.id)
      return
    } else if (action === 'key-remove') {
      check(args.confirm === true, 'confirm')
      const key = (next.keys ?? []).find(row => row.id === id)
      check(key, 'key', 404)
      next.keys = next.keys.filter(row => row.id !== id)
      await this.commit(next)
      g.cancelKey(id)
      return
    } else {
      const c = next.channels.find(row => row.id === id)
      check(c, 'channel', 404)
      if (action === 'remove') {
        check(args.confirm === true, 'confirm')
        // Disable first, so an interrupted revocation cannot keep accepting calls.
        c.enabled = false
        await this.commit(next)
        g.cancel(c.id)
        this.publish()
        await this.ctx.credentials.deleteRecord(credential(c.id))
        const after = structuredClone(this.state)
        after.channels = after.channels.filter(row => row.id !== id)
        for (const row of after.channels) if (row.fallbackId === id) row.fallbackId = ''
        await this.commit(after)
        return
      }
      if (action === 'rotate') {
        const key = keyValue(args.apiKey)
        await this.grant(c, key, false)
        g.cancel(c.id)
      } else if (action === 'sync') {
        const rows = await discover(c.baseURL, await this.key(c), signal, c.protocol ?? 'openai')
        signal.throwIfAborted()
        // Retain explicit selections only. Never enable a new destination silently on refresh.
        c.selected = c.selected.filter(model => rows.some(m => m.id === model))
        c.models = rows
        c.aliases = Object.fromEntries(Object.entries(c.aliases ?? {}).filter(([model, alias]) =>
          rows.some(row => row.id === model) && !rows.some(row => row.id === alias)))
        c.synced = Date.now()
        this.metrics.event('sync', { channelId: c.id })
      } else if (action === 'select') {
        check(Array.isArray(args.selected) && args.selected.length <= LIMIT && args.selected.every(item => c.models.some(m => m.id === item)), 'model')
        c.selected = [...new Set(args.selected)]
        this.metrics.event('select', { channelId: c.id })
      } else if (action === 'routing') {
        check(args.confirm === true, 'confirm')
        const prefix = args.prefix
        check(prefix === '' || (typeof prefix === 'string' && /^[a-z][a-z0-9_-]{0,23}$/.test(prefix) && !/^c[a-f0-9]{12}$/.test(prefix)), 'prefix')
        check(!prefix || !next.channels.some(row => row.id !== c.id && (row.prefix === prefix || row.id === prefix)), 'prefix')
        check(!prefix || !next.groups.some(group => group.id === prefix), 'prefix')
        check(['openai','responses','anthropic','gemini'].includes(args.protocol), 'protocol')
        check(typeof args.media === 'boolean' && (!args.media || args.protocol === 'openai'), 'media')
        check(typeof args.fallbackId === 'string' && (args.fallbackId === '' || (args.fallbackId !== id && next.channels.some(row => row.id === args.fallbackId && row.enabled))), 'fallback')
        if (args.fallbackId) await this.key(next.channels.find(row => row.id === args.fallbackId))
        c.prefix = prefix; c.protocol = args.protocol; c.fallbackId = args.fallbackId; c.media = args.media
      } else if (action === 'probe') {
        check(args.confirm === true, 'confirm')
        const key = await this.key(c), start = Date.now(), kind = args.model ? 'inference' : 'catalog'
        try {
          if (!args.model) await discover(c.baseURL, key, signal, c.protocol ?? 'openai')
          else {
            check(typeof args.model === 'string' && c.models.some(m => m.id === args.model && c.selected.includes(m.id)), 'model')
            const { fetchInference } = await import('./protocols.js')
            const response = await fetchInference({ channel: c, key, path: '/v1/chat/completions', signal: AbortSignal.any([signal, AbortSignal.timeout(8000)]),
              body: { model: args.model, messages: [{ role: 'user', content: 'Reply with OK.' }], max_tokens: 8, stream: false } })
            await response.body?.cancel()
            this.lastProbe = { ok: response.ok, kind, status: response.status, ms: Date.now() - start, code: response.ok ? 'ok' : 'upstream' }
          }
          if (!args.model) this.lastProbe = { ok: true, kind, status: 200, ms: Date.now() - start, code: 'ok' }
        } catch (e) { this.lastProbe = { ok: false, kind, status: e.status ?? 0, ms: Date.now() - start, code: e.code ?? 'connect' } }
        return
      } else if (action === 'toggle') {
        check(typeof args.enabled === 'boolean', 'invalid')
        c.enabled = args.enabled
      } else if (action === 'rename') {
        const name = displayName(args.name)
        check(!next.channels.some(row => row.id !== c.id && row.name === name), 'nameUsed')
        c.name = name
      } else if (action === 'alias') {
        check(validId(args.model) && c.models.some(row => row.id === args.model), 'model')
        const aliases = { ...(c.aliases ?? {}) }
        if (args.alias === '') delete aliases[args.model]
        else {
          check(validId(args.alias) && args.alias !== args.model && !c.models.some(row => row.id === args.alias), 'model')
          check(!Object.entries(aliases).some(([source, value]) => source !== args.model && value === args.alias), 'nameUsed')
          aliases[args.model] = args.alias
        }
        c.aliases = aliases
      } else throw new HubError('denied',403)
      await this.commit(next)
      if (!c.enabled) g.cancel(c.id)
    }
    try { this.publish() } catch (e) {
      await this.stop()
      this.error = e instanceof HubError ? e.code : 'route'
      throw new HubError(this.error,409)
    }
  }
}
