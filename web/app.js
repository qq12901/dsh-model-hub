import { mount as mountChannels } from './channels.js'
import { mount as mountOperations, dateBoundaryInZone, formatDateInZone } from './operations.js'
import { mount as mountPool } from './pool.js'
import { mount as mountTools } from './tools.js'
import { mount as mountConnect } from './connect.js'
import { publishedRouteGroupModels } from './routing.js'
import { mount as mountPreferences } from './preferences.js'

const AUTH_KEY = 'wb-console-auth-v3'
const THEME_KEY = 'wb-hub-theme'
const ACCENT_KEY = 'wb-hub-accent'
const LANGUAGE_KEY = 'wb-hub-language'
const AUTO_KEY = 'wb-console-auto-refresh'
const $ = id => document.getElementById(id)
const root = document.documentElement
const appShell = $('appShell')
const gate = $('panelGate')
const gateForm = $('gateForm')
const gateCode = $('gateCode')
const gateError = $('gateErr')
const toastWrap = $('toastWrap')
let channelModule = null
let poolModule = null
let operationsModule = null
let toolsModule = null
let connectModule = null
let preferencesModule = null

/* Keep authorization and public gateway state in module memory; only the
   short-lived session token/expiry is serialized into this tab's sessionStorage. */
let session = null
let state = null
let activeRoute = 'overview'
let language = 'zh'
let trendRange = 'today'
let rankDimension = 'model'
let autoRefresh = false
let refreshTimer = null
let statusFields = {}
let toastSequence = 0
let connectModel = ''
let busyActions = new Set()
let mounted = false
let clearingSession = false
let reloadPending = false
let statusRevision = 0
let liveRequest = null

function t(zh, en) { return language === 'en' ? en : zh }
function finite(value, fallback = 0) {
  const n = Number(value)
  return Number.isFinite(n) ? n : fallback
}
function formatNumber(value) {
  const n = Number(value)
  return Number.isFinite(n) ? n.toLocaleString(language === 'en' ? 'en-US' : 'zh-CN') : '—'
}
function formatDate(value) {
  return formatDateInZone(value, state?.preferences?.timeZone || 'UTC', language === 'en' ? 'en-US' : 'zh-CN')
}
function expireTime(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string' && /^\d{10,13}$/.test(value)) {
    const n = Number(value)
    return value.length <= 10 ? n * 1000 : n
  }
  const parsed = Date.parse(String(value ?? ''))
  return Number.isFinite(parsed) ? parsed : 0
}
function readSession() {
  try {
    const value = JSON.parse(sessionStorage.getItem(AUTH_KEY) || 'null')
    const expiry = expireTime(value?.expiresAt)
    if (typeof value?.token !== 'string' || !value.token || !expiry || expiry <= Date.now()) {
      sessionStorage.removeItem(AUTH_KEY)
      return null
    }
    return { token: value.token, expiresAt: expiry }
  } catch {
    try { sessionStorage.removeItem(AUTH_KEY) } catch {}
    return null
  }
}
function saveSession(value) {
  const next = { token: value.token, expiresAt: expireTime(value.expiresAt) }
  if (!next.expiresAt || next.expiresAt <= Date.now()) throw new Error('expired')
  sessionStorage.setItem(AUTH_KEY, JSON.stringify(next))
  session = next
}
function clearSession() {
  if (clearingSession || reloadPending) return
  clearingSession = true
  try {
    session = null
    try { sessionStorage.removeItem(AUTH_KEY) } catch {}
    stopAutoRefresh()
    destroyModules()
    state = null
    statusFields = {}
    busyActions = new Set()
    connectModel = ''
    appShell.hidden = true
    gate.hidden = false
    gateForm.reset()
    gateCode.value = ''
    gateError.hidden = true
    document.querySelectorAll('.modal-mask').forEach(modal => { modal.hidden = true })
    $('connectCode')?.replaceChildren()
    $('diagGrid')?.replaceChildren()
    $('commandList')?.replaceChildren()
    toastWrap?.replaceChildren()
    document.body.classList.remove('nav-open')
    reloadPending = true
    try { history.replaceState(null, '', location.pathname) } catch {}
    location.reload()
  } finally {
    clearingSession = false
  }
}
function destroyModules() {
  for (const module of [toolsModule, operationsModule, channelModule, poolModule, connectModule, preferencesModule]) {
    try { module?.destroy?.() } catch {}
  }
  toolsModule = null
  connectModule = null
  preferencesModule = null
  operationsModule = null
  channelModule = null
  poolModule = null
  mounted = false
}
function authHeaders() {
  if (!session || session.expiresAt <= Date.now()) throw new Error('expired')
  return {
    'Content-Type': 'application/json',
    'X-WB-Console': '3',
    Authorization: `Bearer ${session.token}`,
  }
}
function jsonOrNull(response) {
  return response.json().catch(() => null)
}
function errorText(code, status) {
  const labels = {
    denied: t('该操作不允许。', 'This operation is not allowed.'),
    stale: t('设置已更新，请重新检查后再试。', 'Settings changed; review the current state and try again.'),
    expired: t('网页登录授权已过期，请重新生成授权码。', 'Web authorization expired. Generate a new code.'),
    unauthorized: t('授权无效或已过期，请重新登录。', 'Authorization is invalid or expired. Sign in again.'),
    auth: t('上游 API Key 未获授权或已失效；网页登录会话仍保持有效。', 'The upstream API key was rejected or expired; your web console session remains valid.'),
    invalid: t('输入内容无效。', 'The submitted value is invalid.'),
    channel: t('找不到该渠道。', 'Channel not found.'),
    model: t('模型选择无效。', 'Invalid model selection.'),
    port: t('端口无效或与控制台端口冲突。', 'Invalid port or conflict with the console port.'),
    occupied: t('端口已被占用。', 'Port is already in use.'),
    listen: t('无法监听本机端口。', 'Could not listen on the local port.'),
    connect: t('上游连接失败。', 'Upstream connection failed.'),
    route: t('网关路由未能启动。', 'Gateway route could not start.'),
    limit: t('已达到项目允许的数量上限。', 'The configured item limit has been reached.'),
    confirm: t('需要确认此操作。', 'This action requires confirmation.'),
    missing: t('缺少渠道授权。', 'Channel authorization is missing.'),
    conflict: t('与现有设置冲突。', 'This conflicts with an existing setting.'),
    storage: t('无法保存设置。', 'Could not save settings.'),
  }
  return labels[code] || (status ? t(`请求失败（${status}）。`, `Request failed (${status}).`) : t('请求未能完成。', 'The request could not be completed.'))
}
function toast(message, isError = false) {
  const item = document.createElement('div')
  item.className = `toast ${isError ? 'bad' : 'ok'}`
  item.setAttribute('role', 'status')
  const icon = document.createElement('span')
  icon.className = 'toast-ic'
  icon.textContent = isError ? '!' : '✓'
  const text = document.createElement('span')
  text.textContent = String(message ?? '')
  item.append(icon, text)
  item.dataset.toastId = String(++toastSequence)
  toastWrap.append(item)
  while (toastWrap.children.length > 4) toastWrap.firstElementChild.remove()
  const id = item.dataset.toastId
  window.setTimeout(() => {
    const current = toastWrap.querySelector(`[data-toast-id="${id}"]`)
    current?.remove()
  }, isError ? 5200 : 3000)
}
function authorizedFetch(path, body, signal) {
  return fetch(path, {
    method: 'POST',
    headers: authHeaders(),
    body: JSON.stringify(body),
    signal,
    credentials: 'omit',
    cache: 'no-store',
    redirect: 'error',
    referrerPolicy: 'same-origin',
  })
}
function applyState(next) {
  if (!next || typeof next !== 'object') return
  const previousZone = state?.preferences?.timeZone || 'UTC'
  state = next
  renderOverview(state)
  renderSettings(state)
  if (mounted) {
    for (const module of [channelModule, poolModule, operationsModule, toolsModule, connectModule, preferencesModule]) {
      try { module?.update?.(module === connectModule ? api.getConfig() : state) } catch {}
    }
  }
  if (session && activeRoute === 'overview' && previousZone !== (state?.preferences?.timeZone || 'UTC')) {
    statusFields = rangeFields(trendRange)
    void run('status', statusFields)
  }
}
function normalizeStatusFields(fields) {
  if (!fields || typeof fields !== 'object') return {}
  if (fields.filters && typeof fields.filters === 'object') return { ...fields, filters: { ...fields.filters } }
  const names = ['from', 'to', 'model', 'channelId', 'keyId', 'groupBy']
  if (!names.some(name => Object.hasOwn(fields, name))) return { ...fields }
  const rest = { ...fields }
  const filters = {}
  for (const name of names) {
    if (Object.hasOwn(rest, name)) {
      filters[name] = rest[name]
      delete rest[name]
    }
  }
  rest.filters = filters
  return rest
}
async function run(action, fields = {}) {
  const op = String(action || '')
  if (['start', 'stop', 'port', 'client'].includes(op)) {
    toast(t('此操作仅可在 Tdsh → 设置 → DSH Model Hub 中执行。', 'This operation is available only in Tdsh → Settings → DSH Model Hub.'), true)
    return { ok: false, code: 'denied' }
  }
  let cleanFields = op === 'status' ? normalizeStatusFields(fields) : { ...(fields || {}) }
  const requestRevision = op === 'status' ? ++statusRevision : statusRevision
  if (op === 'status') statusFields = cleanFields
  const body = { ...cleanFields, action: op }
  if (op !== 'status') body.revision = state?.revision ?? 0
  busyActions = new Set(busyActions).add(op)
  renderSettings(state)
  try {
    const response = await authorizedFetch('/console/manage', body)
    const result = await jsonOrNull(response)
    if (!session) return { ok: false, code: 'unauthorized' }
    if (result?.code === 'unauthorized' || result?.code === 'expired' || (response.status === 401 && result?.code !== 'auth')) {
      toast(errorText(result?.code || 'unauthorized', response.status), true)
      clearSession()
      return result || { ok: false, code: 'unauthorized', status: response.status }
    }
    if (!result || typeof result.ok !== 'boolean') {
      const failed = { ok: false, code: 'invalid', status: response.status }
      toast(errorText(failed.code, failed.status), true)
      return failed
    }
    if (result.state && (op !== 'status' || requestRevision === statusRevision) && (!state || Number(result.state.revision || 0) >= Number(state.revision || 0))) applyState(result.state)
    if (!response.ok || !result.ok) toast(errorText(result.code, result.status || response.status), true)
    return result
  } catch (error) {
    const result = { ok: false, code: error?.message === 'expired' ? 'expired' : 'connect' }
    toast(errorText(result.code), true)
    if (result.code === 'expired') clearSession()
    return result
  } finally {
    const next = new Set(busyActions)
    next.delete(op)
    busyActions = next
    renderSettings(state)
  }
}
async function refreshLive(fields = statusFields) {
  if (liveRequest) return liveRequest
  liveRequest = run('status', fields).finally(() => { liveRequest = null })
  return liveRequest
}
async function play(payload, signal) {
  const response = await authorizedFetch('/console/play', payload, signal)
  if (!session) return response
  if (response.status === 401) {
    const result = await response.clone().json().catch(() => null)
    const upstreamAuthFailure = result?.error?.code === 'auth'
    const consoleAuthFailure = result?.code === 'unauthorized' || result?.code === 'expired'
    if (consoleAuthFailure || (!upstreamAuthFailure && result?.code !== 'auth')) clearSession()
  }
  return response
}
const api = {
  run,
  play,
  toast,
  go: tab => go(tab),
  getState: () => state,
  getConfig: () => ({ baseURL: state ? localBaseURL(state) : '', model: connectModel || publishedModelRows(state)[0]?.id || '' }),
  getModels: () => publishedModelRows(state).map(item => item.id),
  refreshLive,
  lang: () => language,
}
function mountModules() {
  if (!channelModule) channelModule = mountChannels($('channelsRoot'), api)
  if (!poolModule) poolModule = mountPool($('poolRoot'), api)
  if (!operationsModule) operationsModule = mountOperations($('operationsRoot'), api)
  if (!toolsModule) toolsModule = mountTools($('toolsRoot'), api)
  if (!connectModule) connectModule = mountConnect($('connectRoot'), api)
  if (!preferencesModule) preferencesModule = mountPreferences($('preferencesRoot'), api)
  mounted = true
}
mountModules()

function setText(id, value) {
  const element = $(id)
  if (element) element.textContent = String(value ?? '')
}
function setBadge(id, label, status = '') {
  const element = $(id)
  if (!element) return
  element.classList.remove('ok', 'warn', 'bad', 'off')
  if (status) element.classList.add(status)
  const text = element.querySelector('[data-badge-text]')
  if (text) text.textContent = label
  else {
    const dot = element.querySelector('.dot')
    if (dot) {
      const trailing = Array.from(element.childNodes).find(child => child.nodeType === Node.TEXT_NODE)
      if (trailing) trailing.textContent = label
      else if (element.lastElementChild && element.lastElementChild !== dot) element.lastElementChild.textContent = label
      else element.append(document.createTextNode(label))
    } else element.textContent = label
  }
}
function localBaseURL(current) {
  const port = Number(current?.port)
  return Number.isInteger(port) && port > 0 ? `http://127.0.0.1:${port}/v1` : '—'
}
function publishedModelRows(current) {
  const rows = []
  const seen = new Set()
  for (const channel of Array.isArray(current?.channels) ? current.channels : []) {
    if (!channel?.enabled || !Array.isArray(channel.selected)) continue
    const selected = new Set(channel.selected)
    for (const model of Array.isArray(channel.models) ? channel.models : []) {
      const modelId = typeof model === 'string' ? model : model?.id || model?.model || model?.name
      if (typeof modelId !== 'string' || !selected.has(modelId)) continue
      const id = `${channel.prefix || channel.id}/${modelId}`
      if (!seen.has(id)) { seen.add(id); rows.push({ id, channel: channel.name || channel.id, model: modelId }) }
    }
    if (current?.preferences?.aliasesEnabled === false) continue
    for (const [original, alias] of Object.entries(channel.aliases || {})) {
      if (selected.has(original) && typeof alias === 'string' && alias) { const id = `${channel.prefix || channel.id}/${alias}`; if (!seen.has(id)) { seen.add(id); rows.push({ id, channel: channel.name || channel.id, model: alias }) } }
    }
  }
  for (const row of publishedRouteGroupModels(current)) if (!seen.has(row.id)) { seen.add(row.id); rows.push(row) }
  return rows
}
function renderRecent(current) {
  const body = $('ovRecentBody')
  if (!body) return
  body.replaceChildren()
  const rows = Array.isArray(current?.recent) ? current.recent.slice(0, 10) : []
  if (!rows.length) {
    const row = document.createElement('tr')
    const cell = document.createElement('td')
    cell.className = 'empty'
    cell.colSpan = 6
    cell.textContent = t('尚无请求记录。', 'No requests have been recorded.')
    row.append(cell)
    body.append(row)
    return
  }
  const channels = new Map((current.channels || []).map(channel => [channel.id, channel.name || channel.id]))
  for (const item of rows) {
    const row = document.createElement('tr')
    const values = [
      [formatDate(item.at), 'mono'],
      [channels.get(item.channelId) || item.channelId || '—', 'recent-channel'],
      [item.model || '—', 'mono'],
      [Number(item.status) >= 200 && Number(item.status) < 400 ? t('成功', 'Success') : t('失败', 'Failed'), ''],
      [formatNumber(item.tokens ?? finite(item.input) + finite(item.output)), 'num'],
      [item.ms == null ? '—' : `${formatNumber(item.ms)} ms`, 'num'],
    ]
    values.forEach(([value, className], index) => {
      const cell = document.createElement('td')
      cell.textContent = String(value)
      if (className) cell.className = className
      if (index === 3) {
        cell.replaceChildren()
        const badge = document.createElement('span')
        badge.className = 'recent-outcome'
        badge.dataset.ok = String(Number(item.status) >= 200 && Number(item.status) < 400)
        badge.textContent = value
        cell.append(badge)
      }
      row.append(cell)
    })
    body.append(row)
  }
}
function groupItems(current, dimension) {
  const items = current?.groups?.[dimension]
  return Array.isArray(items) ? items : []
}
function renderTrend(current) {
  const chart = $('trendChart')
  const empty = $('trendEmpty')
  const groups = groupItems(current, 'time').slice().sort((a, b) => String(a.key).localeCompare(String(b.key))).slice(-30)
  chart.replaceChildren()
  empty.hidden = groups.length > 0
  if (!groups.length) return
  const max = Math.max(1, ...groups.map(row => finite(row.requests)))
  for (const item of groups) {
    const value = finite(item.requests)
    const bar = document.createElement('div')
    bar.className = 'hub-trend-bar'
    bar.style.setProperty('--bar-h', `${value ? Math.max(5, value / max * 100) : 2}%`)
    bar.dataset.label = String(item.key || '').slice(-5)
    bar.dataset.failed = String(finite(item.failed) > 0)
    bar.title = `${item.key || ''} · ${formatNumber(value)} ${t('次请求', 'requests')} · ${formatNumber(item.failed || 0)} ${t('失败', 'failed')}`
    chart.append(bar)
  }
}
function renderRank(current) {
  const list = $('topModelsList')
  const title = $('topRankTitle')
  const dimension = rankDimension === 'channel' ? 'channel' : 'model'
  title.textContent = dimension === 'model' ? t('热门模型', 'Top models') : t('热门渠道', 'Top channels')
  list.replaceChildren()
  const channels = new Map((current?.channels || []).map(channel => [channel.id, channel.name || channel.id]))
  const rows = groupItems(current, dimension).slice().sort((a, b) => finite(b.requests) - finite(a.requests)).slice(0, 5)
  if (!rows.length) {
    const hint = document.createElement('span')
    hint.className = 'muted'
    hint.textContent = t('尚无排行数据', 'No ranking data yet')
    list.append(hint)
    return
  }
  rows.forEach(item => {
    const row = document.createElement('div')
    row.className = 'top-rank-row'
    const name = document.createElement('span')
    name.className = 'top-rank-name mono'
    name.textContent = dimension === 'channel' ? channels.get(item.key) || item.key : item.key
    name.title = item.key || ''
    const count = document.createElement('span')
    count.className = 'top-rank-value'
    count.textContent = `${formatNumber(item.requests)} ${t('次', 'req')}`
    row.append(name, count)
    list.append(row)
  })
}
function renderOverview(current) {
  if (!current) return
  const stats = current.stats || {}
  const channels = Array.isArray(current.channels) ? current.channels : []
  const activeChannels = channels.filter(channel => channel.enabled)
  const modelRows = publishedModelRows(current)
  const running = Boolean(current.running)
  const ready = Boolean(current.ready)
  const error = current.error
  const statusLabel = error ? errorText(error) : (running ? (ready ? t('网关运行就绪', 'Gateway ready') : t('网关运行中', 'Gateway running')) : t('网关已停止', 'Gateway stopped'))
  const statusClass = error ? 'bad' : (running ? (ready ? 'ok' : 'warn') : 'off')
  setBadge('heroStateBadge', statusLabel, statusClass)
  setText('heroState', statusLabel)
  $('heroDot')?.classList.remove('ok', 'warn', 'bad')
  $('heroDot')?.classList.add(statusClass === 'off' ? 'warn' : statusClass)
  setText('heroBaseUrl', localBaseURL(current))
  setText('heroChannelCount', `${activeChannels.length} ${t('个渠道', 'channels')}`)
  setText('heroModelCount', formatNumber(current.modelCount ?? modelRows.length))
  setText('heroModelSub', t(`${activeChannels.length} 个启用渠道 · 按所选模型发布`, `${activeChannels.length} enabled channels · selected models only`))
  setText('heroRunState', running ? t('服务正在运行', 'Service running') : t('服务已停止', 'Service stopped'))
  setText('heroRunSub', current.started ? `${t('启动于', 'Started')} ${formatDate(current.started)}` : (error ? errorText(error) : t('仅监听本机回环地址', 'Bound to the local loopback interface')))
  setText('consoleStateText', statusLabel)
  const statusDot = $('consoleStateDot')
  if (statusDot) {
    statusDot.classList.remove('ok', 'warn', 'bad')
    statusDot.classList.add(statusClass === 'off' ? 'warn' : statusClass)
  }
  setText('sideSvcText', error ? t('网关需关注', 'Gateway needs attention') : (running ? t('网关在线', 'Gateway online') : t('网关已停止', 'Gateway stopped')))
  $('sideSvcDot')?.classList.remove('ok', 'warn', 'bad')
  $('sideSvcDot')?.classList.add(error ? 'bad' : (running ? 'ok' : 'warn'))
  const badge = $('navBadgeProvs')
  if (badge) { badge.textContent = String(activeChannels.length); badge.hidden = !activeChannels.length }
  setText('gatewayControlHint', t('启停与端口请在 Tdsh → 设置 → DSH Model Hub 操作', 'Start, stop, and port changes are available in Tdsh → Settings → DSH Model Hub'))
  setText('settingsGatewayBadge', statusLabel)
  setText('settingsClientState', `${t('客户端 Key 状态', 'Client key status')}: ${current.client ? t('已配置', 'Configured') : t('未配置', 'Not configured')}`)
  setText('kpiRequests', formatNumber(stats.requests))
  setText('kpiFailed', formatNumber(stats.failed))
  setText('kpiInput', formatNumber(stats.input))
  setText('kpiOutput', formatNumber(stats.output))
  setText('kpiActive', `${t('当前活动请求', 'Active requests')} ${formatNumber(stats.active)}`)
  const trendSummary = current.summary
  setText('trendSummary', trendSummary
    ? `${formatNumber(trendSummary.requests)} ${t('次 · 最近保留记录', 'requests · retained records')}`
    : t('最近保留记录，不代表历史全量', 'Retained records only; not a full historical archive'))
  setText('overviewWindowBadge', t('当前运行期累计', 'Current runtime totals'))
  renderTrend(current)
  renderRank(current)
  renderRecent(current)
}
function renderSettings(current) {
  if (!current) return
  const badge = $('settingsGatewayBadge')
  if (badge) {
    badge.classList.remove('ok', 'warn', 'bad', 'off')
    badge.classList.add(current.error ? 'bad' : (current.running ? (current.ready ? 'ok' : 'warn') : 'off'))
  }
}

function routeFromHash(hash = location.hash) {
  const value = String(hash || '').replace(/^#\/?/, '').split(/[?&]/, 1)[0]
  const [head, child] = value.split('/')
  const aliases = { channels: 'providers', provider: 'providers', 'settings/keys': 'keys' }
  const key = aliases[value] || aliases[head] || head
  if (key === 'settings' && child === 'keys') return 'keys'
  return ['overview', 'accounts', 'tasks', 'providers', 'models', 'requests', 'settings', 'usage', 'keys'].includes(key) ? key : 'overview'
}
function hashFor(route) {
  if (route === 'keys') return '#settings/keys'
  if (route === 'channels') return '#providers'
  return `#${route}`
}
function pageMeta(route) {
  const entries = {
    overview: [t('总览', 'Overview'), t('本机网关 · 接入地址、请求趋势与运行摘要', 'Local gateway · endpoint, request trends, and runtime summary')],
    accounts: [t('账号池', 'Account pool'), t('经本机授权的 API 渠道状态', 'Locally authorized API channel status')],
    tasks: [t('任务', 'Tasks'), t('本机任务能力与授权边界', 'Local task capabilities and authorization boundaries')],
    providers: [t('聚合渠道', 'Channels'), t('配置上游 API 渠道与路由', 'Configure upstream API channels and routing')],
    models: [t('模型目录', 'Model catalog'), t('已选模型、别名与渠道状态', 'Selected models, aliases, and channel status')],
    requests: [t('请求记录', 'Requests'), t('有界脱敏请求摘要与统计筛选', 'Bounded redacted request summaries and filters')],
    usage: [t('用量', 'Usage'), t('当前运行期用量与最近保留记录', 'Runtime usage and retained recent records')],
    keys: [t('设置与 Key', 'Settings & Keys'), t('安全管理网关 API Key', 'Manage gateway API keys securely')],
    settings: [t('设置与 Key', 'Settings & Keys'), t('本机网关控制、授权与外观', 'Local gateway controls, authorization, and appearance')],
  }
  return entries[route] || entries.overview
}
function go(route) {
  const requested = String(route || 'overview')
  const normalized = requested === 'channels' ? 'providers' : requested
  const next = ['overview', 'accounts', 'tasks', 'providers', 'models', 'requests', 'settings', 'usage', 'keys'].includes(normalized) ? normalized : 'overview'
  showRoute(next, true)
}
function showRoute(route, updateHash = false, refreshOverview = true) {
  activeRoute = route
  const activeRoot = ['accounts', 'tasks'].includes(route) ? $('poolRoot')
    : ['providers', 'models'].includes(route) ? $('channelsRoot')
      : route === 'overview' ? $('view-overview') : $('view-settings')
  for (const id of ['view-overview', 'poolRoot', 'channelsRoot', 'view-settings']) {
    const element = $(id)
    if (element) element.classList.toggle('active', element === activeRoot)
  }
  if (route === 'accounts' || route === 'tasks') poolModule?.show?.(route)
  if (route === 'providers' || route === 'models') channelModule?.show?.(route === 'providers' ? 'channels' : 'models')
  const settingsMain = $('settingsMain')
  const operationsRoot = $('operationsRoot')
  const operationTab = ['usage', 'requests', 'keys'].includes(route) ? route : ''
  if (settingsMain) settingsMain.hidden = Boolean(operationTab)
  if (operationsRoot) operationsRoot.hidden = !operationTab
  if (operationsRoot) operationsRoot.classList.toggle('active', Boolean(operationTab))
  if (operationTab) operationsModule?.show?.(operationTab)
  // Trend filters are not request-log filters: restore the full bounded window.
  if (route === 'requests' && session) void run('status', {})
  const activeNav = route === 'keys' || route === 'settings' ? 'settings'
    : route === 'usage' ? 'overview'
      : route === 'channels' ? 'providers' : route
  document.querySelectorAll('#mainNav [data-tab]').forEach(button => button.classList.toggle('active', button.dataset.tab === activeNav))
  const [title, subtitle] = pageMeta(route)
  setText('topTitle', title)
  setText('topSub', subtitle)
  document.body.classList.remove('nav-open')
  if (updateHash && location.hash !== hashFor(route)) history.replaceState(null, '', hashFor(route))
  if (route === 'overview' && refreshOverview && session) void run('status', rangeFields(trendRange))
}

function startOfToday() {
  const zone = state?.preferences?.timeZone || 'UTC'
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date())
  const current = Object.fromEntries(parts.map(part => [part.type, part.value]))
  return dateBoundaryInZone(`${current.year}-${current.month}-${current.day}`, zone) ?? Date.now()
}
function rangeFields(range) {
  if (range === 'all') return {}
  const now = Date.now()
  if (range === 'today') return { filters: { from: startOfToday(), to: now } }
  const days = range === 'month' ? 30 : 7
  return { filters: { from: now - days * 24 * 60 * 60 * 1000, to: now } }
}
function setTrendRange(range) {
  trendRange = ['today', 'week', 'month', 'all'].includes(range) ? range : 'today'
  document.querySelectorAll('#trendRangeSeg [data-range]').forEach(button => button.classList.toggle('active', button.dataset.range === trendRange))
  void run('status', rangeFields(trendRange))
}
function refreshStatus() {
  return run('status', statusFields)
}
function stopAutoRefresh() {
  if (refreshTimer) clearInterval(refreshTimer)
  refreshTimer = null
  autoRefresh = false
  const button = $('btnAutoRefresh')
  if (button) {
    button.setAttribute('aria-pressed', 'false')
    button.textContent = t('自动刷新：关', 'Auto refresh: off')
  }
}
function setAutoRefresh(value, persist = true) {
  autoRefresh = Boolean(value)
  if (refreshTimer) clearInterval(refreshTimer)
  refreshTimer = null
  const button = $('btnAutoRefresh')
  if (button) {
    button.setAttribute('aria-pressed', String(autoRefresh))
    button.textContent = autoRefresh ? t('自动刷新：开', 'Auto refresh: on') : t('自动刷新：关', 'Auto refresh: off')
  }
  if (persist) {
    try { localStorage.setItem(AUTO_KEY, autoRefresh ? '1' : '0') } catch {}
  }
  if (autoRefresh && session) {
    refreshTimer = setInterval(() => {
       if (document.visibilityState === 'visible' && session) void refreshLive(statusFields)
    }, 10000)
  }
}

function setTheme(theme) {
  const next = theme === 'dark' ? 'dark' : 'light'
  root.dataset.theme = next
  try { localStorage.setItem(THEME_KEY, next) } catch {}
  const title = next === 'dark' ? t('切换到浅色主题', 'Switch to light theme') : t('切换到深色主题', 'Switch to dark theme')
  $('btnTheme')?.setAttribute('title', title)
  $('btnTheme')?.setAttribute('aria-label', title)
  $('btnThemeSettings')?.setAttribute('title', title)
}
function setAccent(accent) {
  const available = new Set(['indigo', 'emerald', 'obsidian', 'amber', 'violet'])
  const next = available.has(accent) ? accent : 'indigo'
  root.dataset.accent = next
  try { localStorage.setItem(ACCENT_KEY, next) } catch {}
  document.querySelectorAll('button[data-accent]').forEach(button => button.classList.toggle('active', button.dataset.accent === next))
}
function applyPreferences() {
  try {
    const theme = localStorage.getItem(THEME_KEY)
    const accent = localStorage.getItem(ACCENT_KEY)
    const lang = localStorage.getItem(LANGUAGE_KEY)
    const refresh = localStorage.getItem(AUTO_KEY)
    if (theme) root.dataset.theme = theme === 'dark' ? 'dark' : 'light'
    if (accent) root.dataset.accent = ['indigo', 'emerald', 'obsidian', 'amber', 'violet'].includes(accent) ? accent : 'indigo'
    if (lang === 'en' || lang === 'zh') language = lang
    autoRefresh = refresh === '1'
  } catch {}
  document.querySelectorAll('button[data-accent]').forEach(button => button.classList.toggle('active', button.dataset.accent === root.dataset.accent))
}
function renderLanguage() {
  root.lang = language === 'en' ? 'en' : 'zh-CN'
  document.title = t('DSH Model Hub', 'DSH Model Hub')
  setText('btnLang', language === 'zh' ? 'EN' : '中文')
  setText('btnLogout', t('退出', 'Sign out'))
  setText('cmdLabel', t('快捷命令…', 'Quick commands…'))
  const nav = { overview: t('总览', 'Overview'), accounts: t('账号池', 'Account pool'), tasks: t('任务', 'Tasks'), providers: t('聚合渠道', 'Channels'), models: t('模型目录', 'Model catalog'), requests: t('请求记录', 'Requests'), settings: t('设置与 Key', 'Settings & Keys') }
  document.querySelectorAll('#mainNav [data-tab]').forEach(button => {
    const label = button.querySelector('span')
    if (label) label.textContent = nav[button.dataset.tab] || button.dataset.tab
    button.title = nav[button.dataset.tab] || button.dataset.tab
  })
  const staticText = {
    heroTitle: t('接入与路由', 'Endpoint & routing'),
    btnOpenConnectLabel: t('快速接入示例', 'Quick setup example'),
    btnOpenUsage: t('查看用量趋势 →', 'View usage trends →'),
    btnGoRequests: t('查看请求记录 →', 'View requests →'),
    copyBaseTag: t('复制', 'Copy'),
    overviewWindowBadge: t('当前运行期累计', 'Current runtime totals'),
    topRankTitle: rankDimension === 'channel' ? t('热门渠道', 'Top channels') : t('热门模型', 'Top models'),
    gatewayControlHint: t('启停与端口请在 Tdsh → 设置 → DSH 模型中枢操作', 'Start, stop, and port changes are available in Tdsh → Settings → DSH Model Hub'),
    trendRetention: t('趋势根据本机保留的最近 500 条脱敏记录计算，实际范围受保留天数限制。', 'Trends use up to 500 recent redacted records within the local retention period.'),
    btnOpenKeys: t('管理网关 Key →', 'Manage gateway keys →'),
    btnOpenDiagSettings: t('查看本机诊断', 'View local diagnostics'),
    btnThemeSettings: t('切换浅色 / 深色', 'Toggle light / dark'),
    btnDiagRefresh: t('刷新诊断', 'Refresh diagnostics'),
    btnCopyConnect: t('复制示例', 'Copy example'),
  }
  for (const [id, value] of Object.entries(staticText)) setText(id, value)
  setText('topTitle', pageMeta(activeRoute)[0])
  setText('topSub', pageMeta(activeRoute)[1])
  setText('sideSvcText', state?.running ? t('网关在线', 'Gateway online') : t('等待授权…', 'Waiting for authorization…'))
  const auto = $('btnAutoRefresh')
  if (auto) auto.textContent = autoRefresh ? t('自动刷新：开', 'Auto refresh: on') : t('自动刷新：关', 'Auto refresh: off')
  setText('gateTitle', t('DSH 模型中枢授权', 'DSH Model Hub console authorization'))
  setText('gateHelp', t('请在 Tdsh → 设置 → DSH 模型中枢中生成一次性网页登录码，然后在此输入。', 'In signed-in Tdsh, open Settings → DSH Model Hub, generate a one-time web login code, then enter it here.'))
  setText('gateCodeLabel', t('一次性网页登录码', 'One-time web login code'))
  setText('gateSecurity', t('授权仅保存在当前标签页的 sessionStorage 中，并在服务端到期后失效。不会从 URL 读取密钥。', 'Authorization is stored only in this tab’s sessionStorage and expires server-side. No key is read from the URL.'))
  setText('btnGateLogin', t('登录控制台', 'Sign in to console'))
  setText('connectTitle', t('客户端快速接入示例', 'Quick client setup example'))
  setText('diagTitle', t('本机运行诊断', 'Local runtime diagnostics'))
  setText('commandTitle', t('快捷命令', 'Quick commands'))
  if (state) {
    renderOverview(state)
    renderSettings(state)
    for (const module of [channelModule, poolModule, operationsModule, toolsModule, connectModule, preferencesModule]) {
      try { module?.update?.(module === connectModule ? api.getConfig() : state) } catch {}
    }
  }
}

function setGateError(message) {
  gateError.textContent = String(message ?? '')
  gateError.hidden = !message
}
async function login(code) {
  const response = await fetch('/console/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-WB-Console': '3' },
    body: JSON.stringify({ code }),
    credentials: 'omit',
    cache: 'no-store',
    redirect: 'error',
    referrerPolicy: 'same-origin',
  })
  const result = await jsonOrNull(response)
  if (!response.ok || !result?.ok || typeof result.token !== 'string') throw new Error(errorText(result?.code || 'unauthorized', result?.status || response.status))
  saveSession(result)
}
async function logout() {
  try {
    if (session && session.expiresAt > Date.now()) await authorizedFetch('/console/logout', {})
  } catch {}
  clearSession()
}
async function enterConsole() {
  mountModules()
  gate.hidden = true
  appShell.hidden = false
  applyPreferences()
  renderLanguage()
  const savedRange = trendRange
  statusFields = rangeFields(savedRange)
  showRoute(routeFromHash(), false, false)
  const result = await run('status', statusFields)
  if (result?.ok && autoRefresh) setAutoRefresh(true, false)
}
function focusGate() {
  appShell.hidden = true
  gate.hidden = false
  window.setTimeout(() => gateCode.focus(), 0)
}

function modelOptions(current) {
  const select = $('connectModel')
  select.replaceChildren()
  const items = publishedModelRows(current)
  if (!items.length) {
    const option = document.createElement('option')
    option.value = ''
    option.textContent = t('请先添加并选择已启用的模型', 'Add and select an enabled model first')
    select.append(option)
    connectModel = ''
    return
  }
  items.forEach(item => {
    const option = document.createElement('option')
    option.value = item.id
    option.textContent = `${item.id} · ${item.channel}`
    select.append(option)
  })
  if (!items.some(item => item.id === connectModel)) connectModel = items[0].id
  select.value = connectModel
}
function connectExample(current) {
  const model = connectModel || publishedModelRows(current)[0]?.id || '<selected-model>'
  const base = localBaseURL(current)
  const keyPlaceholder = '<your gateway API key>'
  const code = [
    `Base URL: ${base}`,
    `Model: ${model}`,
    `API Key: ${keyPlaceholder}`,
    '',
    '# Python (OpenAI-compatible)',
    'from openai import OpenAI',
    `client = OpenAI(base_url=${JSON.stringify(base)}, api_key=${JSON.stringify(keyPlaceholder)})`,
    `response = client.chat.completions.create(model=${JSON.stringify(model)}, messages=[{"role":"user","content":"Hello"}])`,
    'print(response.choices[0].message.content)',
    '',
    '# curl',
    `curl ${JSON.stringify(base + '/chat/completions')} -H 'Content-Type: application/json' -H 'Authorization: Bearer ${keyPlaceholder}' -d '{"model":"${model}","messages":[{"role":"user","content":"Hello"}]}'`,
  ].join('\n')
  $('connectCode').textContent = code
}
function openModal(id) {
  const modal = $(id)
  if (!modal) return
  modal.hidden = false
  modal.querySelector('button,input,select,[tabindex="0"]')?.focus()
}
function closeModal(id) {
  const modal = $(id)
  if (modal && id !== 'panelGate') modal.hidden = true
}
function renderDiagnostics() {
  const grid = $('diagGrid')
  grid.replaceChildren()
  if (!state) return
  const values = [
    [t('网关状态', 'Gateway state'), state.running ? t('运行中', 'Running') : t('已停止', 'Stopped')],
    [t('模型就绪', 'Models ready'), state.ready ? t('是', 'Yes') : t('否', 'No')],
    [t('本机端口', 'Local port'), String(state.port ?? '—')],
    [t('已启用渠道', 'Enabled channels'), String((state.channels || []).filter(channel => channel.enabled).length)],
    [t('已发布模型', 'Published models'), String(state.modelCount ?? '—')],
    [t('活动请求', 'Active requests'), String(state.stats?.active ?? 0)],
    [t('累计请求', 'Runtime requests'), String(state.stats?.requests ?? 0)],
    [t('客户端 Key', 'Client key'), state.client ? t('已配置（不回显）', 'Configured (never revealed)') : t('未配置', 'Not configured')],
  ]
  values.forEach(([label, value]) => {
    const item = document.createElement('div')
    item.className = 'diag-item'
    const key = document.createElement('div')
    key.className = 'k'
    key.textContent = label
    const val = document.createElement('div')
    val.className = 'v'
    val.textContent = value
    item.append(key, val)
    grid.append(item)
  })
}
function renderCommands() {
  const list = $('commandList')
  list.replaceChildren()
  const commands = [
    [t('打开总览', 'Open overview'), '1', () => go('overview')],
    [t('管理授权 API 渠道', 'Manage authorized API channels'), '4', () => go('channels')],
    [t('查看模型目录', 'Open model catalog'), '5', () => go('models')],
    [t('查看用量', 'Open usage'), 'U', () => go('usage')],
    [t('查看请求记录', 'Open requests'), '6', () => go('requests')],
    [t('设置与网关 Key', 'Settings and gateway keys'), '7', () => go('settings')],
    [t('切换浅色 / 深色', 'Toggle light / dark'), '', () => setTheme(root.dataset.theme === 'dark' ? 'light' : 'dark')],
    [t('立即刷新状态', 'Refresh status now'), 'R', () => void refreshStatus()],
  ]
  commands.forEach(([label, key, action]) => {
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'cmd-choice'
    const text = document.createElement('span')
    text.textContent = label
    button.append(text)
    if (key) {
      const hint = document.createElement('span')
      hint.className = 'kbd'
      hint.textContent = key
      button.append(hint)
    }
    button.addEventListener('click', () => { action(); closeModal('modalCommand') })
    list.append(button)
  })
}

gateForm.addEventListener('submit', async event => {
  event.preventDefault()
  if ($('btnGateLogin').disabled) return
  setGateError('')
  const code = gateCode.value.trim()
  if (!code) { setGateError(t('请输入一次性网页登录码。', 'Enter a one-time web login code.')); gateCode.focus(); return }
  const button = $('btnGateLogin')
  button.disabled = true
  try {
    await login(code)
    gateCode.value = ''
    await enterConsole()
  } catch (error) {
    setGateError(error?.message || t('登录失败，请检查授权码。', 'Sign-in failed. Check the authorization code.'))
  } finally {
    button.disabled = false
  }
})

$('mainNav').addEventListener('click', event => {
  const button = event.target.closest('[data-tab]')
  if (button) go(button.dataset.tab)
})
document.querySelectorAll('[data-go]').forEach(button => button.addEventListener('click', () => go(button.dataset.go)))
$('btnRefresh').addEventListener('click', () => void refreshStatus())
$('btnLogout').addEventListener('click', () => void logout())
$('btnDiagRefresh').addEventListener('click', async () => { await refreshStatus(); renderDiagnostics() })
$('btnOpenDiag').addEventListener('click', () => { renderDiagnostics(); openModal('modalDiagnostics') })
$('btnOpenDiagSettings').addEventListener('click', () => { renderDiagnostics(); openModal('modalDiagnostics') })
  $('btnOpenConnect').addEventListener('click', () => { connectModule?.update?.(api.getConfig()); openModal('modalConnect') })
$('btnCopyBase').addEventListener('click', async () => {
  const base = localBaseURL(state)
  try { await navigator.clipboard.writeText(base); setText('copyBaseTag', t('已复制', 'Copied')); window.setTimeout(() => setText('copyBaseTag', t('复制', 'Copy')), 1800) }
  catch { toast(t('无法访问剪贴板。', 'Clipboard unavailable.'), true) }
})
$('btnGoRequests').addEventListener('click', () => go('requests'))
$('btnOpenUsage').addEventListener('click', () => go('usage'))
$('btnOpenKeys').addEventListener('click', () => go('keys'))
$('btnTheme').addEventListener('click', () => setTheme(root.dataset.theme === 'dark' ? 'light' : 'dark'))
$('btnThemeSettings').addEventListener('click', () => setTheme(root.dataset.theme === 'dark' ? 'light' : 'dark'))
document.querySelectorAll('button[data-accent]').forEach(button => button.addEventListener('click', () => setAccent(button.dataset.accent)))
$('btnLang').addEventListener('click', () => {
  language = language === 'zh' ? 'en' : 'zh'
  try { localStorage.setItem(LANGUAGE_KEY, language) } catch {}
  renderLanguage()
})
$('btnAutoRefresh').addEventListener('click', () => setAutoRefresh(!autoRefresh))
$('btnMenu').addEventListener('click', () => document.body.classList.toggle('nav-open'))
$('navBackdrop').addEventListener('click', () => document.body.classList.remove('nav-open'))
$('btnCollapseSide').addEventListener('click', () => document.body.classList.toggle('side-mini'))
$('btnBrandToggle').addEventListener('click', () => document.body.classList.toggle('side-mini'))
$('btnOpenCmd').addEventListener('click', () => { renderCommands(); openModal('modalCommand') })
document.querySelectorAll('[data-close-modal]').forEach(button => button.addEventListener('click', () => closeModal(button.dataset.closeModal)))
document.querySelectorAll('.modal-mask').forEach(mask => mask.addEventListener('click', event => { if (event.target === mask && mask.id !== 'panelGate') closeModal(mask.id) }))
document.addEventListener('keydown', event => {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') { event.preventDefault(); renderCommands(); openModal('modalCommand') }
  if (event.key === 'Escape') {
    for (const id of ['modalCommand', 'modalDiagnostics', 'modalConnect']) if (!$(id).hidden) closeModal(id)
    document.body.classList.remove('nav-open')
  }
})
window.addEventListener('hashchange', () => showRoute(routeFromHash(), false))
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && session && autoRefresh) void run('status', statusFields)
})
document.addEventListener('click', event => {
  const button = event.target.closest('[data-range]')
  if (button?.closest('#trendRangeSeg')) setTrendRange(button.dataset.range)
  const rank = event.target.closest('#topRankSeg [data-rank]')
  if (rank) {
    rankDimension = rank.dataset.rank === 'channel' ? 'channel' : 'model'
    document.querySelectorAll('#topRankSeg [data-rank]').forEach(item => item.classList.toggle('active', item === rank))
    renderRank(state)
  }
})

applyPreferences()
renderLanguage()
setAutoRefresh(autoRefresh, false)
session = readSession()
// Only allow a submission once the module graph and form handler are ready.
gateCode.disabled = false
$('btnGateLogin').disabled = false
$('gateLoading').hidden = true
if (session) void enterConsole().catch(() => { toast(t('无法初始化控制台，请刷新页面重试。', 'Could not initialize the console. Refresh and try again.'), true) })
else focusGate()
