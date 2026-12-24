import { validateRateDraft } from '../pricing.js'

const DICT = {
  zh: {
    usage: '用量', requests: '请求记录', keys: 'API Key', refresh: '刷新', apply: '应用筛选', reset: '重置', rateTitle: '本地单价估算（近似）', rateModel: '规范模型 ID', inputRate: '输入 / 1M', outputRate: '输出 / 1M', currency: '币种', saveRate: '保存单价', removeRate: '移除', rateNote: '仅对最近保留的最多 500 条记录估算；无法唯一映射的记录标为未知；不是账单或余额。', localEstimate: '本地近似估算', unknownRate: '未知费率', requestsUnit: '条请求', perMillion: '每 1M Tokens',
    requestCount: '请求数', failed: '失败', input: '输入 Token', output: '输出 Token', active: '处理中',
    successRate: '成功率', latest: '最近请求', breakdown: '分组统计', noData: '暂无数据', noRequests: '当前条件下没有请求记录',
    status: '结果', model: '模型', channel: '渠道', key: 'Key', time: '时间', duration: '耗时', tokens: 'Tokens', groupKey: '分组 / 键',
    all: '全部', success: '成功', failure: '失败', search: '搜索模型、渠道或 Key', channelAll: '全部渠道',
    groupBy: '分组', groupNone: '不分组', groupTime: '按时间', groupModel: '按模型', groupChannel: '按渠道', groupKey: '按 Key', groupStatus: '按结果',
    from: '开始日期', to: '结束日期', details: '请求诊断', noDetails: '选择一条请求查看脱敏详情', outcomeFilter: '结果筛选', modelFilter: '模型筛选', channelFilter: '渠道筛选',
    name: '名称', enabled: '已启用', disabled: '已停用', created: '创建时间', modelScope: '模型权限', allModels: '全部已选模型',
    addKey: '新增 API Key', addHint: '密钥只在创建成功后显示一次；本机使用 WebCrypto 生成，服务端仅保存 SHA-256 摘要。',
    keyName: '备注名称', keyNamePlaceholder: '例如：我的桌面客户端', generate: '生成并保存',
    generated: '新 Key（仅显示一次）', copy: '复制', copied: '已复制', hide: '隐藏', copyFail: '复制失败，请长按文本复制',
    emptyKeys: '尚未配置 API Key', toggle: '切换状态', remove: '删除', removeConfirm: '确认删除此 API Key？此操作不可撤销。',
    modelsHint: '新 Key 未指定范围时沿用全部已选模型；编辑时空选 = 不允许任何模型。', modelsUnavailable: '暂无已选模型', emptyModelScope: '无模型访问权限',
    editScope: '编辑授权范围', saveScope: '保存范围', scopeSearch: '筛选当前已发布模型', scopeExactHint: '通配符仅筛选当前列表；保存为精确模型 ID，不会自动授权未来模型。', scopeConfirm: '确认将此 Key 的访问范围替换为当前勾选的模型、路由组和渠道？', scopeModels: '精确模型', scopeGroups: '路由组', scopeChannels: '渠道', emptyGroupScope: '未勾选路由组 = 不允许访问任何路由组。', emptyChannelScope: '至少勾选一个渠道才可保存；需完全撤权时请停用或删除此 Key。',
    status200: '成功', statusFailed: '失败', statusUnknown: '未知', total: '合计', latency: '端到端耗时', tokenBreakdown: 'Token 构成', inputOnly: '输入', outputOnly: '输出', channelKey: '渠道 ID', keyId: 'Key ID', dimensionTime: '时间', dimensionModel: '模型', dimensionChannel: '渠道', dimensionStatus: '结果', diagnostic: '诊断边界', close: '关闭',
    redactedFailure: '此摘要仅记录状态码，未提供上游错误文本。', attempts: '尝试链', attempt: '尝试', channelState: '渠道状态', wait: '等待', errorClass: '错误分类', unknown: '未知', stateHealthy: '正常', stateCooldown: '冷却中', stateUnavailable: '不可用', stateUnknown: '未知',
    today: '今天', allTime: '累计', statsHint: '仅显示本机网关返回的脱敏统计，不含请求内容或凭据。', exportCsv: '导出匹配记录 CSV', exportScope: '导出范围', exportScopeRetained: '仅限最近保留记录', exportFilters: '筛选条件', exportSummary: '匹配记录统计', searchApplied: '已应用搜索（不导出搜索词）', prev: '上一页', next: '下一页', ttfb: 'TTFB', kind: '类型', failover: '故障转移', localFilterHint: '搜索词与结果筛选仅作用于最近保留的最多 500 条记录。', historyStatus: '历史记录', historyPersistent: '持久化可用', historyMemory: '仅本次内存', historyStorageError: '存储错误（仅内存）', retained: '保留',
  },
  en: {
    usage: 'Usage', requests: 'Requests', keys: 'API Keys', refresh: 'Refresh', apply: 'Apply filters', reset: 'Reset', rateTitle: 'Local price estimate (approximation)', rateModel: 'Canonical model ID', inputRate: 'Input / 1M', outputRate: 'Output / 1M', currency: 'Currency', saveRate: 'Save price', removeRate: 'Remove', rateNote: 'Only the latest up to 500 retained records are estimated; ambiguous mappings are unknown. This is not a bill or balance.', localEstimate: 'Local approximate estimate', unknownRate: 'Unknown rate', requestsUnit: 'requests', perMillion: 'per 1M tokens',
    requestCount: 'Requests', failed: 'Failed', input: 'Input tokens', output: 'Output tokens', active: 'Active',
    successRate: 'Success rate', latest: 'Recent requests', breakdown: 'Grouped statistics', noData: 'No data',
    noRequests: 'No requests match the current filters', status: 'Result', model: 'Model', channel: 'Channel', key: 'Key',
    time: 'Time', duration: 'Duration', tokens: 'Tokens', groupKey: 'Group / key', all: 'All', success: 'Success', failure: 'Failed', outcomeFilter: 'Result filter', modelFilter: 'Model filter', channelFilter: 'Channel filter',
    search: 'Search model, channel, or key', channelAll: 'All channels', groupBy: 'Group by', groupNone: 'None', groupTime: 'Time',
    groupModel: 'Model', groupChannel: 'Channel', groupKey: 'Key', groupStatus: 'Result', from: 'From', to: 'To', details: 'Request details',
    noDetails: 'Select a request to view redacted details', name: 'Name', enabled: 'Enabled', disabled: 'Disabled',
    created: 'Created', modelScope: 'Model scope', allModels: 'All selected models', addKey: 'Add API Key',
    addHint: 'The key is shown only once after creation. It is generated with WebCrypto; only its SHA-256 digest is stored.',
    keyName: 'Label', keyNamePlaceholder: 'e.g. Desktop client', generate: 'Generate and save', generated: 'New key (shown once)',
    copy: 'Copy', copied: 'Copied', hide: 'Hide', copyFail: 'Copy failed; long-press the text to copy', emptyKeys: 'No API Keys configured',
    toggle: 'Toggle status', remove: 'Remove', removeConfirm: 'Remove this API Key? This cannot be undone.',
    modelsHint: 'New Keys with no scope use all selected models; an empty scope while editing denies every model.', modelsUnavailable: 'No selected models', emptyModelScope: 'No model access',
    editScope: 'Edit access scope', saveScope: 'Save scope', scopeSearch: 'Filter currently published models', scopeExactHint: 'Wildcards filter the current list only; the saved scope contains exact model IDs and does not authorize future models.', scopeConfirm: 'Replace this Key access scope with the currently checked models, route groups, and channels?', scopeModels: 'Exact models', scopeGroups: 'Route groups', scopeChannels: 'Channels', emptyGroupScope: 'No route groups selected = no route-group access.', emptyChannelScope: 'Select at least one channel to save; disable or remove the Key for complete revocation.',
    status200: 'Success', statusFailed: 'Failed', statusUnknown: 'Unknown', total: 'Total', latency: 'End-to-end latency', tokenBreakdown: 'Token breakdown', inputOnly: 'Input', outputOnly: 'Output', channelKey: 'Channel ID', keyId: 'Key ID', dimensionTime: 'Time', dimensionModel: 'Model', dimensionChannel: 'Channel', dimensionStatus: 'Result', diagnostic: 'Diagnostic boundary', close: 'Close', today: 'Today', allTime: 'All time',
    redactedFailure: 'This summary contains a status code only; no upstream error text is available.', attempts: 'Attempt chain', attempt: 'Attempt', channelState: 'Channel state', wait: 'Wait', errorClass: 'Error class', unknown: 'Unknown', stateHealthy: 'Healthy', stateCooldown: 'Cooldown', stateUnavailable: 'Unavailable', stateUnknown: 'Unknown',
    statsHint: 'Only redacted gateway statistics are shown; request content and credentials are never displayed.', exportCsv: 'Export matching CSV', exportScope: 'Export scope', exportScopeRetained: 'Latest retained records only', exportFilters: 'Filters', exportSummary: 'Matching-record summary', searchApplied: 'Search applied (query omitted)', prev: 'Previous', next: 'Next', ttfb: 'TTFB', kind: 'Kind', failover: 'Failover', localFilterHint: 'Search and result filters apply only to the latest up to 500 retained records.', historyStatus: 'History', historyPersistent: 'Persistent', historyMemory: 'In-memory this run', historyStorageError: 'Storage error (in-memory only)', retained: 'Retained',
  },
}

function textNode(value) {
  return document.createTextNode(String(value == null ? '' : value))
}

function node(tag, className, text) {
  const el = document.createElement(tag)
  if (className) el.className = className
  if (text != null) el.append(textNode(text))
  return el
}

function button(label, className, handler) {
  const el = node('button', className || 'btn', label)
  el.type = 'button'
  if (handler) el.addEventListener('click', handler)
  return el
}

function formatNumber(value) {
  if (value == null || value === '') return '—'
  const n = Number(value)
  const locale = document.documentElement.lang.startsWith('en') ? 'en-US' : 'zh-CN'
  return Number.isFinite(n) ? n.toLocaleString(locale) : '—'
}

function formatDate(value) {
  if (value == null || value === '') return '—'
  const date = new Date(typeof value === 'number' ? value : String(value))
  const locale = document.documentElement.lang.startsWith('en') ? 'en-US' : 'zh-CN'
  return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleString(locale)
}

function safeText(value) {
  return value == null || value === '' ? '—' : String(value)
}

export function csvEscapeCell(value) {
  let text = String(value == null ? '' : value)
  // Prevent formula execution even when an attacker prefixes whitespace/control chars.
  if (/^[\s\u0000-\u001f]*[=+\-@]/.test(text)) text = `'${text}`
  text = text.replace(/[\r\n]+/g, ' ')
  return `"${text.replace(/"/g, '""')}"`
}

export function dateBoundaryInZone(value, timeZone = 'UTC', endOfDay = false) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return undefined
  const [year, month, day] = value.split('-').map(Number)
  const target = Date.UTC(year, month - 1, day, endOfDay ? 23 : 0, endOfDay ? 59 : 0, endOfDay ? 59 : 0, endOfDay ? 999 : 0)
  const formatter = new Intl.DateTimeFormat('en-CA', { timeZone, year:'numeric', month:'2-digit', day:'2-digit', hour:'2-digit', minute:'2-digit', second:'2-digit', hourCycle:'h23' })
  let candidate = target
  // Resolve the wall clock in the selected IANA zone (including DST offset).
  for (let i=0;i<3;i++) {
    const parts = Object.fromEntries(formatter.formatToParts(new Date(candidate)).map(p=>[p.type,p.value]))
    const observed = Date.UTC(Number(parts.year),Number(parts.month)-1,Number(parts.day),Number(parts.hour),Number(parts.minute),Number(parts.second),endOfDay?999:0)
    candidate += target - observed
  }
  return candidate
}

export function formatDateInZone(value, timeZone = 'UTC', locale = 'en-US') {
  const date = new Date(typeof value === 'number' ? value : String(value ?? ''))
  if (Number.isNaN(date.getTime())) return '—'
  try { return new Intl.DateTimeFormat(locale, { timeZone, dateStyle:'medium', timeStyle:'medium' }).format(date) } catch { return date.toLocaleString(locale, { timeZone:'UTC' }) }
}

export function matchingRequests(rows, filters = {}, channels = new Map(), keys = new Map()) {
  const q = String(filters.search || '').toLowerCase()
  const from = dateBoundaryInZone(filters.from, filters.timeZone || 'UTC')
  const to = dateBoundaryInZone(filters.to, filters.timeZone || 'UTC', true)
  const retention = Number(filters.retentionDays) || 0
  const cutoff = retention > 0 ? Date.now() - retention * 86400000 : null
  return (Array.isArray(rows) ? rows : []).filter(row => {
    const timestamp = typeof (row?.at ?? row?.time) === 'number' ? (row.at ?? row.time) : Date.parse(String(row?.at ?? row?.time ?? ''))
    if (cutoff != null && Number.isFinite(timestamp) && timestamp < cutoff) return false
    if (from != null && Number(row?.at) < from) return false
    if (to != null && Number(row?.at) > to) return false
    if (filters.model && row?.model !== filters.model) return false
    if (filters.channelId && row?.channelId !== filters.channelId) return false
    if (filters.keyId && row?.keyId !== filters.keyId) return false
    const status = statusLabel(row, value => value)
    if (filters.outcome === 'success' && status.className === 'bad') return false
    if (filters.outcome === 'failed' && status.className !== 'bad') return false
    if (!q) return true
    return [row?.model, row?.channelId, channels.get(row?.channelId), row?.keyId, keys.get(row?.keyId), row?.status]
      .some(value => String(value ?? '').toLowerCase().includes(q))
  })
}

export function matchesCurrentModelFilter(id, pattern) {
  if (!pattern) return true
  const escaped = String(pattern).replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.')
  try { return new RegExp(`^${escaped}$`, 'i').test(String(id)) } catch { return false }
}

export function shouldPreserveOpenScopeEditor(editors) {
  return Array.isArray(editors) && editors.some(editor => editor?.open === true)
}

export function keyModelScope(key, publishedModels = []) {
  const explicit = key?.modelScopeSet === true
  const listed = Array.isArray(key?.models) ? key.models : []
  return { restricted: explicit || listed.length > 0, models: new Set(explicit ? listed : listed.length ? listed : publishedModels) }
}

export function keyModelScopeLabel(key, publishedModels = [], labels = {}) {
  const scope = keyModelScope(key, publishedModels)
  if (!scope.restricted) return labels.all || 'All selected models'
  if (!scope.models.size) return labels.none || 'No models allowed'
  return [...scope.models].join(' · ')
}

function resetPageForFilter(previous, next, page) {
  return previous === next ? page : 1
}

function statValue(state, key, fallback = 0) {
  const summary = state && state.summary && typeof state.summary === 'object' ? state.summary : {}
  const stats = state && state.stats && typeof state.stats === 'object' ? state.stats : {}
  const value = summary[key] ?? stats[key]
  return value == null ? fallback : value
}

function statusLabel(row, t) {
  const code = Number(row && row.status)
  const ok = row && (row.status === 200 || row.outcome === 'completed' || (!row.error && code > 0 && code < 400))
  if (ok) return { label: t('status200'), className: 'ok' }
  if (row && (row.status != null || row.error || row.outcome === 'failed')) {
    return { label: `${t('statusFailed')}${code ? ` ${code}` : ''}`, className: 'bad' }
  }
  return { label: t('statusUnknown'), className: '' }
}

function modelIds(state) {
  const result = []
  const seen = new Set()
  const add = id => {
    if (typeof id !== 'string' || !id || seen.has(id)) return
    seen.add(id)
    result.push(id)
  }
  const channels = Array.isArray(state?.channels) ? state.channels : []
  channels.forEach(channel => {
    if (!channel?.enabled || !Array.isArray(channel.selected)) return
    const cid = typeof channel?.id === 'string' ? channel.id : ''
    if (!cid) return
    const selected = new Set(channel.selected)
    const models = Array.isArray(channel?.models) ? channel.models : []
    models.forEach(row => {
      const id = typeof row === 'string' ? row : row?.id
      if (typeof id === 'string' && selected.has(id)) add(`${cid}/${id}`)
    })
    const aliases = channel.aliases && typeof channel.aliases === 'object' && !Array.isArray(channel.aliases) ? channel.aliases : {}
    Object.entries(aliases).forEach(([original, alias]) => {
      if (selected.has(original) && models.some(row => (typeof row === 'string' ? row : row?.id) === original) && typeof alias === 'string' && alias) add(`${cid}/${alias}`)
    })
  })
  return result
}

function canonicalPriceModelIds(state) {
  const seen = new Set()
  const ids = []
  for (const channel of Array.isArray(state?.channels) ? state.channels : []) {
    if (!channel || !/^c[a-f0-9]{12}$/.test(channel.id || '')) continue
    for (const model of Array.isArray(channel.models) ? channel.models : []) {
      const id = typeof model === 'string' ? model : model?.id
      if (typeof id !== 'string' || !Array.isArray(channel.selected) || !channel.selected.includes(id)) continue
      const canonical = `${channel.id}/${id}`
      if (!seen.has(canonical)) { seen.add(canonical); ids.push(canonical) }
    }
  }
  return ids
}

function groupRows(groups) {
  const normalize = (row, name) => ({
    name,
    requests: row?.requests ?? row?.count ?? 0,
    failed: row?.failed ?? row?.errors ?? 0,
    input: row?.input ?? row?.input_tokens ?? 0,
    output: row?.output ?? row?.output_tokens ?? 0,
    tokens: row?.tokens ?? (Number(row?.input ?? row?.input_tokens ?? 0) + Number(row?.output ?? row?.output_tokens ?? 0)),
    durationMs: row?.durationMs ?? row?.duration_ms ?? 0,
  })
  if (Array.isArray(groups)) return groups.map((row, index) => normalize(row, row?.name ?? row?.model ?? row?.channelId ?? row?.key ?? `#${index + 1}`))
  if (!groups || typeof groups !== 'object') return []
  return Object.entries(groups).flatMap(([dimension, rows]) => {
    if (Array.isArray(rows)) return rows.map((row, index) => normalize(row, `${dimension}: ${row?.key ?? row?.name ?? `#${index + 1}`}`))
    const value = rows && typeof rows === 'object' ? rows : { requests: rows }
    return [normalize(value, `${dimension}: ${value.key ?? value.name ?? dimension}`)]
  })
}

export function mount(root, api) {
  if (!root || !api) throw new TypeError('operations mount requires root and api')
  const cleanups = []
  let state = (typeof api.getState === 'function' && api.getState()) || {}
  let currentTab = 'usage'
  let selectedRequest = null
  let displayedRequests = []
  let returnFocus = null
  let issuedKey = ''
  let issuedTimer = null
  let requestFilters = { search: '', outcome: '', model: '', channelId: '', keyId: '', from: '', to: '', groupBy: '' }
  let requestView = null
  let requestPage = 1
  let pageSize = 20
  let keyView = null
  let usageView = null

  const lang = () => (typeof api.lang === 'function' && api.lang() === 'en' ? 'en' : 'zh')
  const t = key => DICT[lang()][key] || key
  const addCleanup = fn => cleanups.push(fn)
  const on = (el, type, fn) => { el.addEventListener(type, fn); addCleanup(() => el.removeEventListener(type, fn)); return el }
  const run = async (action, fields = {}) => {
    try {
      const result = await api.run(action, fields)
      if (result?.state) update(result.state)
      return result
    } catch (error) {
      api.toast?.(error?.message || String(error), true)
      return { ok: false }
    }
  }

  root.classList.add('view', 'operations-root')
  root.replaceChildren()

  function makePanel(tab, title) {
    const section = node('section', 'view operations-panel panel')
    section.dataset.opTab = tab
    section.append(node('div', 'panel-pad operations-head', title))
    return section
  }

  usageView = makePanel('usage', t('usage'))
  usageView.id = 'view-usage'
  const usageBody = node('div', 'panel-pad operations-body')
  const usageHead = usageView.querySelector('.operations-head')
  const usageRefresh = button(t('refresh'), 'btn sm')
  usageHead.append(node('span', 'operations-head-spacer'), usageRefresh)
  const usageKpis = node('div', 'kpi-strip operations-kpis')
  usageBody.append(usageKpis)
  const usageHint = node('p', 'muted operations-hint', t('statsHint'))
  usageBody.append(usageHint)
  const usageBreakdown = node('section', 'operations-breakdown')
  usageBreakdown.append(node('h3', 'operations-subtitle', t('breakdown')))
  const usageTableWrap = node('div', 'table-scroll')
  const usageTable = document.createElement('table')
  const usageHeadRow = document.createElement('tr')
  ;[t('groupKey'), t('requestCount'), t('failed'), t('input'), t('output'), t('tokens'), t('duration')].forEach(label => usageHeadRow.append(node('th', '', label)))
  const usageThead = node('thead')
  usageThead.append(usageHeadRow)
  usageTable.append(usageThead)
  usageTableWrap.append(usageTable)
  usageBreakdown.append(usageTableWrap)
  usageBody.append(usageBreakdown)
  const pricePanel = node('section', 'operations-pricing');
  const priceTitle = node('h3', 'operations-subtitle', t('rateTitle'))
  const priceNote = node('p', 'muted operations-hint', t('rateNote'))
  const priceForm = document.createElement('form'); priceForm.className = 'operations-price-form'
  const priceModel = document.createElement('select'); priceModel.className = 'select'; priceModel.setAttribute('aria-label', t('rateModel'))
  const priceInput = document.createElement('input'); priceInput.className = 'input'; priceInput.type = 'number'; priceInput.min = '0'; priceInput.max = '1000000000'; priceInput.step = 'any'; priceInput.required = true; priceInput.setAttribute('aria-label', t('inputRate'))
  const priceOutput = document.createElement('input'); priceOutput.className = 'input'; priceOutput.type = 'number'; priceOutput.min = '0'; priceOutput.max = '1000000000'; priceOutput.step = 'any'; priceOutput.required = true; priceOutput.setAttribute('aria-label', t('outputRate'))
  const priceCurrency = document.createElement('input'); priceCurrency.className = 'input'; priceCurrency.type = 'text'; priceCurrency.maxLength = 3; priceCurrency.pattern = '[A-Z]{3}'; priceCurrency.value = 'USD'; priceCurrency.setAttribute('aria-label', t('currency'))
  const priceSave = button(t('saveRate'), 'btn sm primary'); priceSave.type = 'submit'
  const priceList = node('div', 'operations-price-list'); priceForm.append(priceModel, priceInput, priceOutput, priceCurrency, priceSave); pricePanel.append(priceTitle, priceNote, priceForm, priceList); usageBody.append(pricePanel)
  usageView.append(usageBody)
  on(usageRefresh, 'click', () => run('status', { ...requestFiltersForApi() }))

  requestView = makePanel('requests', t('requests'))
  requestView.id = 'view-requests'
  const requestHead = requestView.querySelector('.operations-head')
  const requestRefresh = button(t('refresh'), 'btn sm', () => run('status', requestFiltersForApi()))
  const exportButton = button(t('exportCsv'), 'btn sm')
  requestHead.append(node('span', 'operations-head-spacer'), exportButton, requestRefresh)
  const requestBody = node('div', 'operations-body')
  const filterbar = node('div', 'filterbar operations-filterbar')
  const search = document.createElement('input'); search.className = 'input search'; search.type = 'search'; search.placeholder = t('search'); search.autocomplete = 'off'
  const outcome = document.createElement('select'); outcome.className = 'select';
  const modelSelect = document.createElement('select'); modelSelect.className = 'select'
  const channelSelect = document.createElement('select'); channelSelect.className = 'select'
  const keySelect = document.createElement('select'); keySelect.className = 'select'
  const from = document.createElement('input'); from.className = 'input operations-date'; from.type = 'date'; from.title = t('from'); from.setAttribute('aria-label', t('from'))
  const to = document.createElement('input'); to.className = 'input operations-date'; to.type = 'date'; to.title = t('to'); to.setAttribute('aria-label', t('to'))
  const groupBy = document.createElement('select'); groupBy.className = 'select'
  outcome.setAttribute('aria-label', t('outcomeFilter')); modelSelect.setAttribute('aria-label', t('modelFilter')); channelSelect.setAttribute('aria-label', t('channelFilter')); keySelect.setAttribute('aria-label', t('key')); groupBy.setAttribute('aria-label', t('groupBy'))
  const apply = button(t('apply'), 'btn sm primary', () => { captureFilters(true); run('status', requestFiltersForApi()) })
  const reset = button(t('reset'), 'btn sm', () => { requestFilters = { search: '', outcome: '', model: '', channelId: '', keyId: '', from: '', to: '', groupBy: '' }; requestPage = 1; renderRequests() })
  ;[[outcome, [['', t('all')], ['success', t('success')], ['failed', t('failure')]]],
    [groupBy, [['', t('groupNone')], ['time', t('groupTime')], ['model', t('groupModel')], ['channel', t('groupChannel')], ['key', t('groupKey')], ['status', t('groupStatus')]]]].forEach(([select, options]) => options.forEach(([value, label]) => { const option = node('option', '', label); option.value = value; select.append(option) }))
  filterbar.append(search, outcome, modelSelect, channelSelect, keySelect, from, to, groupBy, apply, reset)
  requestBody.append(filterbar, node('p', 'muted operations-local-filter-hint', t('localFilterHint')))
  const incident = node('div', 'inc-strip operations-incidents'); requestBody.append(incident)
  const requestWrap = node('div', 'table-scroll')
  const requestTable = document.createElement('table')
  const requestThead = document.createElement('thead'); const requestHeaderRow = document.createElement('tr')
  ;[t('time'), t('model'), t('channel'), t('key'), t('status'), t('input'), t('output'), t('tokens'), t('duration')].forEach(label => requestHeaderRow.append(node('th', '', label)))
  requestThead.append(requestHeaderRow); requestTable.append(requestThead)
  const requestTbody = document.createElement('tbody'); requestTable.append(requestTbody); requestWrap.append(requestTable); requestBody.append(requestWrap)
    const pager = node('div', 'operations-pager'); const prevPage = button(t('prev'), 'btn sm'); const pageLabel = node('span', 'muted'); const nextPage = button(t('next'), 'btn sm'); const pageSizeSelect = document.createElement('select'); pageSizeSelect.className = 'select sm'; [20, 50, 100].forEach(size => { const option = node('option', '', String(size)); option.value = String(size); pageSizeSelect.append(option) }); pager.append(prevPage, pageLabel, pageSizeSelect, nextPage); requestBody.append(pager)
  const drawerMask = node('div', 'drawer-mask operations-trace-mask'); drawerMask.hidden = true
  const drawer = node('section', 'drawer operations-trace-drawer')
  drawer.setAttribute('role', 'dialog'); drawer.setAttribute('aria-modal', 'true'); drawer.setAttribute('aria-labelledby', 'operationsTraceTitle'); drawer.tabIndex = -1
  const drawerHeader = node('div', 'drawer-hd operations-trace-head')
  const drawerIdentity = node('div', 'operations-trace-identity')
  const drawerBadges = node('div', 'operations-trace-badges')
  const drawerStatus = node('span', 'badge'); drawerStatus.textContent = t('statusUnknown')
  const drawerTime = node('span', 'mono muted'); drawerBadges.append(drawerStatus, drawerTime)
  const drawerModel = node('div', 'mono operations-trace-model', '—'); const drawerTitle = node('span', '', t('details')); drawerTitle.id = 'operationsTraceTitle'
  drawerIdentity.append(drawerBadges, drawerModel, drawerTitle)
  const drawerClose = button('×', 'btn sm operations-trace-close')
  drawerClose.setAttribute('aria-label', t('close'))
  drawerHeader.append(drawerIdentity, drawerClose)
  const drawerBody = node('div', 'drawer-bd operations-trace-body')
  const latencyCard = node('section', 'trace-card')
  const latencyHead = node('div', 'trace-card-hd'); const latencyLabel = node('span', '', t('latency')); const latencyValue = node('span', 'mono num', '—'); latencyHead.append(latencyLabel, latencyValue)
  const latencyBar = node('div', 'wf-bar'); const latencySegment = node('div', 'wf-gen operations-latency-segment'); latencySegment.style.width = '100%'; latencyBar.append(latencySegment)
  const latencyLegend = node('div', 'trace-legend'); latencyCard.append(latencyHead, latencyBar, latencyLegend)
  const tokenCard = node('section', 'trace-card')
  const tokenHead = node('div', 'trace-card-hd'); const tokenLabel = node('span', '', t('tokenBreakdown')); const tokenValue = node('span', 'mono num', '—'); tokenHead.append(tokenLabel, tokenValue)
  const tokenBar = node('div', 'tok-bar'); const inputSegment = node('div', 'tok-p operations-token-in'); const outputSegment = node('div', 'tok-o operations-token-out'); tokenBar.append(inputSegment, outputSegment)
  const tokenLegend = node('div', 'trace-legend'); tokenCard.append(tokenHead, tokenBar, tokenLegend)
  const traceMeta = node('div', 'trace-kv operations-trace-meta')
  drawerBody.append(latencyCard, tokenCard, traceMeta)
  const drawerFooter = node('div', 'drawer-ft'); const drawerBoundary = node('span', 'muted operations-trace-boundary', t('statsHint')); const drawerFooterClose = button(t('close'), 'btn sm', () => closeTrace())
  drawerFooter.append(drawerBoundary, drawerFooterClose)
  drawer.append(drawerHeader, drawerBody, drawerFooter); drawerMask.append(drawer)
  requestView.append(requestBody, drawerMask)
  on(requestTbody, 'click', event => {
    const row = event.target.closest('tr[data-request-index]')
    const selected = row && displayedRequests[Number(row.dataset.requestIndex)]
    if (selected) openTrace(selected, row)
  })
  on(requestTbody, 'keydown', event => {
    if (event.key !== 'Enter' && event.key !== ' ') return
    const row = event.target.closest('tr[data-request-index]')
    const selected = row && displayedRequests[Number(row.dataset.requestIndex)]
    if (selected) { event.preventDefault(); openTrace(selected, row) }
  })
  on(drawerClose, 'click', closeTrace)
  on(drawerMask, 'click', event => { if (event.target === drawerMask) closeTrace() })
  on(document, 'keydown', event => { if (event.key === 'Escape' && !drawerMask.hidden) closeTrace() })
  const routeObserver = new MutationObserver(() => {
    if (root.hidden || !root.classList.contains('active')) { returnFocus = null; closeTrace() }
  })
  routeObserver.observe(root, { attributes: true, attributeFilter: ['hidden', 'class'] })
  addCleanup(() => routeObserver.disconnect())
  ;[search, outcome, modelSelect, channelSelect, keySelect, from, to, groupBy].forEach(el => on(el, 'change', () => { if (el === search) return; captureFilters(true); renderRequests() }))
  on(search, 'input', () => { captureFilters(true); renderRequests() })
  on(prevPage, 'click', () => { requestPage = Math.max(1, requestPage - 1); renderRequests() })
  on(nextPage, 'click', () => { requestPage += 1; renderRequests() })
  on(pageSizeSelect, 'change', () => { pageSize = Number(pageSizeSelect.value) || 20; requestPage = 1; renderRequests() })
  on(exportButton, 'click', exportCsv)

  keyView = makePanel('keys', t('keys'))
  keyView.id = 'view-keys'
  const keyHead = keyView.querySelector('.operations-head')
  const keyBody = node('div', 'operations-body')
  const keyNote = node('p', 'muted operations-hint', t('addHint')); keyBody.append(keyNote)
  const keyForm = node('form', 'panel operations-key-form')
  const keyNameLabel = node('label', 'field'); const keyNameTitle = node('span', '', t('keyName')); keyNameLabel.append(keyNameTitle)
  const keyNameInput = document.createElement('input'); keyNameInput.className = 'input'; keyNameInput.type = 'text'; keyNameInput.maxLength = 64; keyNameInput.placeholder = t('keyNamePlaceholder'); keyNameInput.autocomplete = 'off'; keyNameLabel.append(keyNameInput)
  const modelLabel = node('label', 'field'); const modelTitle = node('span', '', t('modelScope')); modelLabel.append(modelTitle)
  const modelSelectAdd = document.createElement('select'); modelSelectAdd.className = 'select operations-model-picker'; modelSelectAdd.multiple = true; modelSelectAdd.size = 4; modelLabel.append(modelSelectAdd)
  modelLabel.append(node('small', 'muted', t('modelsHint')))
  const keyGenerate = button(t('generate'), 'btn primary'); keyGenerate.type = 'submit'
  keyForm.append(keyNameLabel, modelLabel, keyGenerate)
  keyBody.append(keyForm)
  const issued = node('section', 'operations-issued'); issued.hidden = true
  const issuedTitle = node('h3', 'operations-subtitle', t('generated')); const issuedCode = node('code', 'mono operations-secret'); const issuedActions = node('div', 'operations-actions')
  const copyIssued = button(t('copy'), 'btn sm'); const hideIssued = button(t('hide'), 'btn sm'); issuedActions.append(copyIssued, hideIssued); issued.append(issuedTitle, issuedCode, issuedActions); keyBody.append(issued)
  const keyList = node('div', 'operations-key-list'); keyBody.append(keyList); keyView.append(keyBody)
  on(keyForm, 'submit', async event => {
    event.preventDefault()
    const name = keyNameInput.value.trim()
    if (!name) { api.toast?.(t('keyName'), true); keyNameInput.focus(); return }
    const models = Array.from(modelSelectAdd.selectedOptions).map(option => option.value).filter(Boolean)
    try {
      if (!globalThis.crypto?.getRandomValues || !globalThis.crypto?.subtle) throw new Error(t('copyFail'))
      const bytes = new Uint8Array(32); globalThis.crypto.getRandomValues(bytes)
      const raw = `wbk-${Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')}`
      const digest = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(raw))
      const hash = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('')
      const result = await run('key-add', { name, hash, models })
      if (!result?.ok) return
      issuedKey = raw; issuedCode.textContent = raw; issued.hidden = false; keyNameInput.value = ''
      if (issuedTimer) clearTimeout(issuedTimer)
      issuedTimer = setTimeout(() => { issuedKey = ''; issuedCode.textContent = ''; issued.hidden = true }, 60000)
    } catch (error) { api.toast?.(error?.message || t('copyFail'), true) }
  })
  on(copyIssued, 'click', async () => {
    if (!issuedKey) return
    try { await navigator.clipboard.writeText(issuedKey); api.toast?.(t('copied')) } catch { api.toast?.(t('copyFail'), true) }
  })
  on(hideIssued, 'click', () => { issuedKey = ''; issuedCode.textContent = ''; issued.hidden = true })

  root.append(usageView, requestView, keyView)

  function requestFiltersForApi() {
    const fields = {}
    const timeZone = state?.preferences?.timeZone || 'UTC'
    if (requestFilters.from) fields.from = dateBoundaryInZone(requestFilters.from, timeZone)
    if (requestFilters.to) fields.to = dateBoundaryInZone(requestFilters.to, timeZone, true)
    if (requestFilters.model) fields.model = requestFilters.model
    if (requestFilters.channelId) fields.channelId = requestFilters.channelId
    if (requestFilters.keyId) fields.keyId = requestFilters.keyId
    if (requestFilters.groupBy) fields.groupBy = requestFilters.groupBy
    return fields
  }

  function captureFilters(resetIfChanged = false) {
    const next = { search: search.value.trim(), outcome: outcome.value, model: modelSelect.value, channelId: channelSelect.value, keyId: keySelect.value, from: from.value, to: to.value, groupBy: groupBy.value }
    if (resetIfChanged && Object.keys(next).some(key => next[key] !== requestFilters[key])) requestPage = resetPageForFilter(JSON.stringify(requestFilters), JSON.stringify(next), requestPage)
    requestFilters = next
  }

  function renderKpis() {
    usageKpis.replaceChildren()
    const values = [
      [t('requestCount'), statValue(state, 'requests')], [t('failed'), statValue(state, 'failed')], [t('input'), statValue(state, 'input')],
      [t('output'), statValue(state, 'output')], [t('active'), statValue(state, 'active')],
    ]
     values.forEach(([label, value]) => { const cell = node('div', 'kpi-cell'); cell.append(node('div', 'k', label), node('div', 'v num', formatNumber(value))); usageKpis.append(cell) })
    const history = state?.history && typeof state.history === 'object' ? state.history : null
    if (history) {
      const status = history.error ? `${t('historyStorageError')}: ${safeText(history.error)}` : history.persistent ? t('historyPersistent') : t('historyMemory')
      usageKpis.append(node('div', 'operations-history-status', `${t('historyStatus')}: ${status} · ${t('retained')}: ${formatNumber(Math.min(500, history.retained ?? 0))}/500`))
    }
  }

  function renderUsage() {
    usageHead.firstChild.textContent = t('usage'); usageRefresh.textContent = t('refresh'); usageHint.textContent = t('statsHint'); usageBreakdown.querySelector('h3').textContent = t('breakdown')
    ;[t('groupKey'), t('requestCount'), t('failed'), t('input'), t('output'), t('tokens'), t('duration')].forEach((label, index) => { usageHeadRow.children[index].textContent = label })
    renderKpis()
    priceTitle.textContent = t('rateTitle'); priceNote.textContent = t('rateNote'); priceSave.textContent = t('saveRate')
    priceModel.setAttribute('aria-label', t('rateModel')); priceInput.setAttribute('aria-label', t('inputRate'))
    priceOutput.setAttribute('aria-label', t('outputRate')); priceCurrency.setAttribute('aria-label', t('currency'))
    pricePanel.hidden = !Array.isArray(state.rates)
    if (!pricePanel.hidden) {
      const current = priceModel.value; priceModel.replaceChildren()
      canonicalPriceModelIds(state).forEach(id => { const option = node('option', '', id); option.value = id; priceModel.append(option) })
      if ([...priceModel.options].some(option => option.value === current)) priceModel.value = current
      syncPriceFields()
      priceList.replaceChildren()
      const estimate = state.estimate
      ;(estimate?.bins || []).forEach(bin => priceList.append(node('div', 'operations-price-estimate', `${t('localEstimate')} · ${bin.currency} ${Number(bin.amount || 0).toFixed(6)} · ${formatNumber(bin.requests)} ${t('requestsUnit')}`)))
      if (estimate?.unknown?.requests) priceList.append(node('div', 'muted', `${t('unknownRate')}: ${formatNumber(estimate.unknown.requests)} ${t('requestsUnit')}`))
      ;(state.rates || []).forEach(rate => {
        const row = node('div', 'operations-price-row', `${rate.model} · ${rate.currency} ${rate.inputPerMillion} / ${rate.outputPerMillion} ${t('perMillion')}`)
        row.append(button(t('removeRate'), 'btn sm', async () => { await run('rate-remove', { model: rate.model }) })); priceList.append(row)
      })
    }
    const table = usageTable; const oldBody = table.tBodies[0]; if (oldBody) oldBody.remove()
    const body = document.createElement('tbody'); const rows = groupRows(state.groups)
    if (!rows.length) { const row = document.createElement('tr'); const cell = node('td', 'empty', t('noData')); cell.colSpan = 7; row.append(cell); body.append(row) }
    else rows.slice(0, 100).forEach(item => {
      const labels = { time: t('dimensionTime'), model: t('dimensionModel'), channel: t('dimensionChannel'), key: t('key'), status: t('dimensionStatus') }
      const names = new Map((Array.isArray(state.keys) ? state.keys : []).map(row => [row.id, row.name || row.id]))
      const name = item.name.replace(/^(time|model|channel|key): /, (match, dimension) => `${labels[dimension] || dimension}: ${dimension === 'key' ? names.get(match.slice(match.indexOf(': ') + 2)) || match.slice(match.indexOf(': ') + 2) : match.slice(match.indexOf(': ') + 2)}`)
      const row = document.createElement('tr')
      ;[name, formatNumber(item.requests), formatNumber(item.failed), formatNumber(item.input), formatNumber(item.output), formatNumber(item.tokens), item.durationMs == null ? '—' : `${formatNumber(item.durationMs)} ms`].forEach((value, index) => row.append(node('td', index ? 'num' : 'mono', value)))
      body.append(row)
    })
    table.append(body)
  }

  on(priceForm, 'submit', async event => {
    event.preventDefault()
    let rate
    try { rate = validateRateDraft({ model: priceModel.value, inputPerMillion: priceInput.value, outputPerMillion: priceOutput.value,
      currency: priceCurrency.value }, Date.now()) } catch { api.toast?.(t('rateTitle'), true); return }
    await run('rate-save', { rate })
  })
  function syncPriceFields() {
    const rate = (Array.isArray(state.rates) ? state.rates : []).find(row => row.model === priceModel.value)
    priceInput.value = rate ? String(rate.inputPerMillion) : ''
    priceOutput.value = rate ? String(rate.outputPerMillion) : ''
    priceCurrency.value = rate?.currency || 'USD'
  }
  on(priceModel, 'change', syncPriceFields)

  function populateRequestSelects(rows) {
    const model = modelSelect.value; const channel = channelSelect.value; const key = keySelect.value
    modelSelect.replaceChildren(); channelSelect.replaceChildren(); keySelect.replaceChildren()
    const allModel = node('option', '', t('all')); allModel.value = ''; modelSelect.append(allModel)
    const allChannel = node('option', '', t('channelAll')); allChannel.value = ''; channelSelect.append(allChannel)
    const allKey = node('option', '', t('all')); allKey.value = ''; keySelect.append(allKey)
    const models = Array.from(new Set(rows.map(row => row?.model).filter(Boolean))).sort()
    const channels = new Map((Array.isArray(state.channels) ? state.channels : []).map(row => [row.id, row.name || row.id]))
    rows.forEach(row => { if (row?.channelId && !channels.has(row.channelId)) channels.set(row.channelId, row.channelId) })
    const keys = new Map((Array.isArray(state.keys) ? state.keys : []).map(row => [row.id, row.name || row.id]))
    rows.forEach(row => { if (row?.keyId && !keys.has(row.keyId)) keys.set(row.keyId, row.keyId) })
    models.forEach(id => { const option = node('option', '', id); option.value = id; modelSelect.append(option) })
    channels.forEach((name, id) => { const option = node('option', '', name); option.value = id; option.title = id; channelSelect.append(option) })
    keys.forEach((name, id) => { const option = node('option', '', name); option.value = id; option.title = id; keySelect.append(option) })
    modelSelect.value = models.includes(model) ? model : ''
    channelSelect.value = channels.has(channel) ? channel : ''
    keySelect.value = keys.has(key) ? key : ''
    if (model && !models.includes(model)) requestFilters.model = ''
    if (channel && !channels.has(channel)) requestFilters.channelId = ''
    if (key && !keys.has(key)) requestFilters.keyId = ''
    outcome.options[0].textContent = t('all'); outcome.options[1].textContent = t('success'); outcome.options[2].textContent = t('failure')
    groupBy.options[0].textContent = t('groupNone'); groupBy.options[1].textContent = t('groupTime'); groupBy.options[2].textContent = t('groupModel'); groupBy.options[3].textContent = t('groupChannel'); groupBy.options[4].textContent = t('groupKey'); groupBy.options[5].textContent = t('groupStatus')
    outcome.setAttribute('aria-label', t('outcomeFilter')); modelSelect.setAttribute('aria-label', t('modelFilter')); channelSelect.setAttribute('aria-label', t('channelFilter')); keySelect.setAttribute('aria-label', t('key')); groupBy.setAttribute('aria-label', t('groupBy'))
    outcome.value = requestFilters.outcome; groupBy.value = requestFilters.groupBy; from.value = requestFilters.from; to.value = requestFilters.to; search.value = requestFilters.search
    search.placeholder = t('search'); from.title = t('from'); from.setAttribute('aria-label', t('from')); to.title = t('to'); to.setAttribute('aria-label', t('to'))
  }

  function closeTrace() {
    if (drawerMask.hidden) return
    drawerMask.hidden = true
    const previous = returnFocus
    returnFocus = null
    if (previous?.isConnected) previous.focus()
    else if (!root.hidden && root.classList.contains('active')) requestRefresh.focus()
  }

  function openTrace(row, opener) {
    selectedRequest = row
    returnFocus = opener || document.activeElement
    renderRequestDetails(row)
    drawerMask.hidden = false
    drawer.focus()
  }

  function metaItem(label, value) {
    const item = node('div', 'trace-kv-item')
    item.append(node('div', 'k', label), node('div', 'v', safeText(value)))
    return item
  }

  function renderRequestDetails(row) {
    const status = statusLabel(row, t)
    drawerTitle.textContent = t('details')
    drawerClose.setAttribute('aria-label', t('close'))
    drawerFooterClose.textContent = t('close')
    latencyLabel.textContent = t('latency')
    tokenLabel.textContent = t('tokenBreakdown')
    drawerBoundary.textContent = t('statsHint')
    if (!row) {
      drawerStatus.className = 'badge'
      drawerStatus.textContent = t('statusUnknown')
      drawerTime.textContent = '—'
      drawerModel.textContent = '—'
      latencyValue.textContent = '—'
      latencyLegend.replaceChildren()
      latencyBar.hidden = true
      tokenValue.textContent = '—'
      tokenLegend.replaceChildren()
      inputSegment.style.width = '0%'; outputSegment.style.width = '0%'
      traceMeta.replaceChildren()
      return
    }
    drawerStatus.className = `badge ${status.className}`
    drawerStatus.textContent = status.label
    drawerTime.textContent = formatDateInZone(row.at ?? row.time ?? row.iso, state?.preferences?.timeZone || 'UTC', lang() === 'en' ? 'en-US' : 'zh-CN')
    drawerModel.textContent = safeText(row.model)
    drawerModel.title = safeText(row.model)
    const elapsedKnown = row.ms != null && Number.isFinite(Number(row.ms))
    latencyValue.textContent = elapsedKnown ? `${formatNumber(row.ms)} ms` : '—'
    latencyBar.hidden = !elapsedKnown
    latencyLegend.replaceChildren()
    if (elapsedKnown) latencyLegend.append(node('span', '', `${t('latency')}: ${formatNumber(row.ms)} ms`))

    const input = row.input == null ? null : Number(row.input)
    const output = row.output == null ? null : Number(row.output)
    const calculated = input != null || output != null ? Number(input || 0) + Number(output || 0) : null
    const totalTokens = row.tokens ?? calculated
    tokenValue.textContent = formatNumber(totalTokens)
    const denom = Number(totalTokens) > 0 ? Number(totalTokens) : 0
    inputSegment.style.width = denom ? `${Math.max(0, Number(input || 0) / denom * 100)}%` : '0%'
    outputSegment.style.width = denom ? `${Math.max(0, Number(output || 0) / denom * 100)}%` : '0%'
    tokenLegend.replaceChildren()
    if (input != null) tokenLegend.append(node('span', '', `${t('inputOnly')}: ${formatNumber(input)}`))
    if (output != null) tokenLegend.append(node('span', '', `${t('outputOnly')}: ${formatNumber(output)}`))

    const channels = new Map((Array.isArray(state.channels) ? state.channels : []).map(channel => [channel.id, channel.name || channel.id]))
    const keys = new Map((Array.isArray(state.keys) ? state.keys : []).map(key => [key.id, key.name || key.id]))
    traceMeta.replaceChildren(
      metaItem(t('model'), row.model),
      metaItem(t('channel'), row.channelId ? `${channels.get(row.channelId) || row.channelId} (${row.channelId})` : null),
      metaItem(t('key'), row.keyId ? `${keys.get(row.keyId) || row.keyId} (${row.keyId})` : null),
      metaItem(t('status'), status.label),
      metaItem(t('input'), formatNumber(row.input)),
      metaItem(t('output'), formatNumber(row.output)),
      metaItem(t('tokens'), formatNumber(totalTokens)),
      metaItem(t('duration'), elapsedKnown ? `${formatNumber(row.ms)} ms` : null),
      metaItem(t('ttfb'), row.ttfb == null ? null : `${formatNumber(row.ttfb)} ms`),
      metaItem(t('kind'), row.kind),
      metaItem(t('failover'), typeof row.failover === 'boolean' ? (row.failover ? 'yes' : 'no') : null),
    )
    const attemptRows = Array.isArray(row.attempts) ? row.attempts : (Array.isArray(state.events) && row.requestId
      ? state.events.filter(item => item?.requestId === row.requestId && ['attempt-start', 'attempt-wait', 'attempt-result'].includes(item?.type)) : [])
    if (attemptRows.length) {
      traceMeta.append(node('div', 'operations-attempt-title', t('attempts')))
      attemptRows.slice(0, 12).forEach(item => {
        const channel = channels.get(item?.channelId) || item?.channelId || t('unknown')
        const stateCode = ['healthy', 'cooldown', 'unavailable', 'unknown'].includes(item?.channelState) ? item.channelState : 'unknown'
        const stateName = t(`state${stateCode[0].toUpperCase()}${stateCode.slice(1)}`)
        const errorName = ['timeout', 'rate_limit', 'auth', 'upstream', 'network', 'cancelled', 'other'].includes(item?.errorClass) ? item.errorClass : ''
        const detail = `${t('attempt')} ${Number(item?.attemptNo) || '—'} · ${formatDate(item?.at)} · ${channel} · ${t('channelState')}: ${stateName} · ${t('wait')}: ${formatNumber(item?.waitMs)} ms · ${t('duration')}: ${formatNumber(item?.ms)} ms · ${t('status')}: ${Number(item?.status) || t('unknown')}${errorName ? ` · ${t('errorClass')}: ${errorName}` : ''}`
        traceMeta.append(node('div', 'operations-attempt-row', detail))
      })
    }
    if (status.className === 'bad') traceMeta.append(metaItem(t('diagnostic'), t('redactedFailure')))
  }

  function renderRequests() {
    requestHead.firstChild.textContent = t('requests'); requestRefresh.textContent = t('refresh'); apply.textContent = t('apply'); reset.textContent = t('reset')
    ;[t('time'), t('model'), t('channel'), t('key'), t('status'), t('input'), t('output'), t('tokens'), t('duration')].forEach((label, index) => { requestHeaderRow.children[index].textContent = label })
    const rows = Array.isArray(state.recent) ? state.recent : []
    populateRequestSelects(rows)
    const channelNames = new Map((Array.isArray(state.channels) ? state.channels : []).map(channel => [channel.id, channel.name || channel.id]))
    const keyNames = new Map((Array.isArray(state.keys) ? state.keys : []).map(key => [key.id, key.name || key.id]))
    const q = requestFilters.search.toLowerCase()
    const filtered = rows.filter(row => {
      if (requestFilters.model && row?.model !== requestFilters.model) return false
      if (requestFilters.channelId && row?.channelId !== requestFilters.channelId) return false
      if (requestFilters.keyId && row?.keyId !== requestFilters.keyId) return false
      const status = statusLabel(row, t); const failed = status.className === 'bad'
      if (requestFilters.outcome === 'success' && failed) return false
      if (requestFilters.outcome === 'failed' && !failed) return false
      if (!q) return true
      return [row?.model, row?.channelId, channelNames.get(row?.channelId), row?.keyId, keyNames.get(row?.keyId), row?.status].some(value => String(value ?? '').toLowerCase().includes(q))
    })
     const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize)); requestPage = Math.min(requestPage, totalPages)
     displayedRequests = filtered.slice((requestPage - 1) * pageSize, requestPage * pageSize)
     pageLabel.textContent = `${requestPage} / ${totalPages} · ${filtered.length}`; pageSizeSelect.value = String(pageSize); prevPage.disabled = requestPage <= 1; nextPage.disabled = requestPage >= totalPages
     requestTbody.replaceChildren()
    if (selectedRequest && (!rows.includes(selectedRequest) || !filtered.includes(selectedRequest))) { selectedRequest = null; closeTrace() }
    if (!filtered.length) { const row = document.createElement('tr'); const cell = node('td', 'empty', t('noRequests')); cell.colSpan = 9; row.append(cell); requestTbody.append(row) }
     else displayedRequests.forEach(rowData => {
      const row = document.createElement('tr'); row.tabIndex = 0; row.className = 'operations-request-row'
      const status = statusLabel(rowData, t)
      const totalTokens = rowData?.tokens ?? ((rowData?.input != null || rowData?.output != null) ? Number(rowData?.input || 0) + Number(rowData?.output || 0) : null)
       ;[formatDateInZone(rowData?.at ?? rowData?.time ?? rowData?.iso, state?.preferences?.timeZone || 'UTC', lang() === 'en' ? 'en-US' : 'zh-CN'), safeText(rowData?.model), safeText(channelNames.get(rowData?.channelId) || rowData?.channelId), safeText(keyNames.get(rowData?.keyId) || rowData?.keyId), status.label, formatNumber(rowData?.input), formatNumber(rowData?.output), formatNumber(totalTokens), rowData?.ms == null ? '—' : `${formatNumber(rowData.ms)} ms`].forEach((value, index) => row.append(node('td', index === 0 || index === 1 || index === 2 || index === 3 ? 'mono' : index > 4 ? 'num' : '', value)))
      row.querySelectorAll('td')[4].classList.add(status.className)
       row.dataset.requestIndex = String(displayedRequests.indexOf(rowData))
      requestTbody.append(row)
    })
    const failed = rows.filter(row => statusLabel(row, t).className === 'bad').length
    incident.textContent = failed ? `${t('failed')}: ${formatNumber(failed)}` : ''
    incident.hidden = !failed
    if (!drawerMask.hidden && selectedRequest) renderRequestDetails(selectedRequest)
  }

  function exportCsv() {
    const channels = new Map((Array.isArray(state.channels) ? state.channels : []).map(c => [c.id, c.name || c.id]))
    const keys = new Map((Array.isArray(state.keys) ? state.keys : []).map(k => [k.id, k.name || k.id]))
     const allRows = matchingRequests(state.recent, { ...requestFilters, timeZone: state?.preferences?.timeZone || 'UTC', retentionDays: state?.preferences?.retentionDays || 0 }, channels, keys)
    const summary = allRows.reduce((total, row) => {
      total.requests++; if (statusLabel(row, t).className === 'bad') total.failed++
      total.input += Number(row?.input) || 0; total.output += Number(row?.output) || 0
      return total
    }, { requests: 0, failed: 0, input: 0, output: 0 })
    const headers = ['time','model','channel','key','status','input','output','tokens','duration','ttfb','kind','failover']
    const lines = [
      [t('exportScope'), `${t('exportScopeRetained')} (${allRows.length}/${state.recent?.length || 0})`].map(csvEscapeCell).join(','),
       [t('exportFilters'), `${requestFilters.from || '—'} → ${requestFilters.to || '—'} (${state?.preferences?.timeZone || 'UTC'}); ${requestFilters.model || t('all')}; ${requestFilters.channelId || t('channelAll')}; ${requestFilters.keyId || t('all')}; ${requestFilters.outcome || t('all')}; ${requestFilters.search ? t('searchApplied') : t('all')}`].map(csvEscapeCell).join(','),
      [t('exportSummary'), `${t('requestCount')}=${summary.requests}; ${t('failed')}=${summary.failed}; ${t('input')}=${summary.input}; ${t('output')}=${summary.output}`].map(csvEscapeCell).join(','),
      headers.map(k => csvEscapeCell(t(k) || k)).join(','),
    ]
     allRows.forEach(r => lines.push([formatDateInZone(r.at ?? r.time ?? r.iso, state?.preferences?.timeZone || 'UTC', lang() === 'en' ? 'en-US' : 'zh-CN'), r.model, channels.get(r.channelId) || r.channelId, keys.get(r.keyId) || r.keyId, statusLabel(r,t).label, r.input, r.output, r.tokens, r.ms, r.ttfb, r.kind, r.failover === true ? 'yes' : r.failover === false ? 'no' : ''].map(csvEscapeCell).join(',')))
     const zone = state?.preferences?.timeZone || 'UTC'; const date = new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date()).replaceAll('-','')
     const blob = new Blob([lines.join('\r\n')], { type: 'text/csv;charset=utf-8' }); const url = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = url; a.download = `workbuddy-requests-${date}.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  function renderModelPicker() {
    const current = new Set(Array.from(modelSelectAdd.selectedOptions).map(option => option.value))
    modelSelectAdd.replaceChildren()
    const ids = modelIds(state)
    if (!ids.length) { const option = node('option', '', t('modelsUnavailable')); option.disabled = true; modelSelectAdd.append(option); return }
    ids.forEach(id => { const option = node('option', '', id); option.value = id; option.selected = current.has(id); modelSelectAdd.append(option) })
  }

  function renderKeys() {
    keyHead.firstChild.textContent = t('keys'); keyNote.textContent = t('addHint'); keyGenerate.textContent = t('generate'); issuedTitle.textContent = t('generated'); copyIssued.textContent = t('copy'); hideIssued.textContent = t('hide')
    keyNameTitle.textContent = t('keyName'); keyNameInput.placeholder = t('keyNamePlaceholder'); modelTitle.textContent = t('modelScope'); modelLabel.querySelector('small').textContent = t('modelsHint')
    renderModelPicker()
    // Polling/state refreshes must not destroy an in-progress authorization edit.
    if (shouldPreserveOpenScopeEditor(Array.from(keyList.querySelectorAll('.operations-scope-editor')))) return
    keyList.replaceChildren()
    const keys = Array.isArray(state.keys) ? state.keys : []
    if (!keys.length) { keyList.append(node('div', 'empty', t('emptyKeys'))); return }
    keys.forEach(key => {
      const card = node('article', 'operations-key-card')
      const header = node('div', 'operations-key-card-head'); const title = node('div', 'operations-key-name', safeText(key?.name || key?.id)); title.title = safeText(key?.id)
      const badge = node('span', `badge ${key?.enabled === false ? 'off' : 'ok'}`, key?.enabled === false ? t('disabled') : t('enabled')); header.append(title, badge); card.append(header)
      const meta = node('div', 'operations-key-meta'); meta.append(node('span', 'mono', safeText(key?.id)), node('span', 'muted', `${t('created')}: ${formatDate(key?.created)}`)); card.append(meta)
      card.append(node('div', 'muted operations-key-models', keyModelScopeLabel(key, modelIds(state), { all: t('allModels'), none: t('emptyModelScope') })))
      const scopeEditor = node('details', 'operations-scope-editor')
      const scopeSummary = node('summary', '', t('editScope')); scopeEditor.append(scopeSummary)
      const scopeForm = node('div', 'operations-scope-form')
      const publishedModels = modelIds(state)
      const modelScopeLabel = node('label', 'field'); modelScopeLabel.append(node('span', '', t('scopeModels')))
      const modelScopeSearch = document.createElement('input'); modelScopeSearch.className = 'input'; modelScopeSearch.type = 'search'; modelScopeSearch.placeholder = t('scopeSearch'); modelScopeSearch.setAttribute('aria-label', t('scopeSearch')); modelScopeSearch.autocomplete = 'off'
      const modelScopeSelect = document.createElement('select'); modelScopeSelect.className = 'select operations-model-picker'; modelScopeSelect.multiple = true; modelScopeSelect.size = 5
      modelScopeSelect.setAttribute('aria-label', t('scopeModels'))
      modelScopeLabel.append(modelScopeSearch, modelScopeSelect, node('small', 'muted', t('scopeExactHint')))
      const groupScopeLabel = node('label', 'field'); groupScopeLabel.append(node('span', '', t('scopeGroups')))
      const groupScopeSelect = document.createElement('select'); groupScopeSelect.className = 'select operations-model-picker'; groupScopeSelect.multiple = true; groupScopeSelect.size = 5; groupScopeLabel.append(groupScopeSelect, node('small', 'muted', t('emptyGroupScope')))
      groupScopeSelect.setAttribute('aria-label', t('scopeGroups'))
      const channelScopeLabel = node('label', 'field'); channelScopeLabel.append(node('span', '', t('scopeChannels')))
      const channelScopeSelect = document.createElement('select'); channelScopeSelect.className = 'select operations-model-picker'; channelScopeSelect.multiple = true; channelScopeSelect.size = 5; channelScopeLabel.append(channelScopeSelect, node('small', 'muted', t('emptyChannelScope')))
      channelScopeSelect.setAttribute('aria-label', t('scopeChannels'))
      const currentModels = keyModelScope(key, publishedModels).models
      const currentGroups = new Set(Array.isArray(key?.groups) ? key.groups : [])
      const currentChannels = new Set(Array.isArray(key?.channels) ? key.channels : (Array.isArray(state.channels) ? state.channels.map(channel => channel?.id).filter(Boolean) : []))
      const selectedModelIds = new Set(currentModels)
      const addOptions = (select, rows, chosen) => {
        select.replaceChildren()
        rows.forEach(entry => {
          const id = typeof entry === 'string' ? entry : entry?.id
          if (typeof id !== 'string' || !id) return
          const option = node('option', '', typeof entry === 'object' ? (entry.name || id) : id)
          option.value = id; option.selected = chosen.has(id); option.title = id; select.append(option)
        })
      }
      const renderScopeModels = () => {
        addOptions(modelScopeSelect, publishedModels.filter(id => matchesCurrentModelFilter(id, modelScopeSearch.value.trim())), selectedModelIds)
      }
      renderScopeModels()
      addOptions(groupScopeSelect, Array.isArray(state.routeGroups) ? state.routeGroups : [], currentGroups)
      addOptions(channelScopeSelect, Array.isArray(state.channels) ? state.channels : [], currentChannels)
      modelScopeSearch.addEventListener('input', renderScopeModels)
      modelScopeSelect.addEventListener('change', () => {
        const visible = new Set(Array.from(modelScopeSelect.options).map(option => option.value))
        visible.forEach(id => selectedModelIds.delete(id))
        Array.from(modelScopeSelect.selectedOptions).forEach(option => selectedModelIds.add(option.value))
      })
      scopeForm.append(modelScopeLabel, groupScopeLabel, channelScopeLabel)
      const saveScope = button(t('saveScope'), 'btn sm primary', async () => {
        const chosenModels = Array.from(selectedModelIds).filter(id => publishedModels.includes(id))
        const groups = Array.from(groupScopeSelect.selectedOptions).map(option => option.value).filter(Boolean)
        const channels = Array.from(channelScopeSelect.selectedOptions).map(option => option.value).filter(Boolean)
        if (!channels.length) { api.toast?.(t('emptyChannelScope'), true); channelScopeSelect.focus(); return }
        if (globalThis.confirm?.(t('scopeConfirm'))) {
          const result = await run('key-scope', { id: key.id, models: chosenModels, groups, channels })
          if (result?.ok) { scopeEditor.open = false; renderKeys() }
        }
      })
      scopeForm.append(saveScope); scopeEditor.append(scopeForm); card.append(scopeEditor)
      scopeEditor.addEventListener('toggle', () => { if (!scopeEditor.open && !keyList.querySelector('.operations-scope-editor[open]')) renderKeys() })
      const actions = node('div', 'operations-actions')
      actions.append(button(key?.enabled === false ? t('enabled') : t('disabled'), 'btn sm', () => run('key-toggle', { id: key.id, enabled: key?.enabled === false })))
      actions.append(button(t('remove'), 'btn sm danger', () => { if (globalThis.confirm?.(t('removeConfirm'))) run('key-remove', { id: key.id, confirm: true }) }))
      card.append(actions); keyList.append(card)
    })
  }

  function update(nextState) {
    if (nextState && typeof nextState === 'object') state = nextState
    renderUsage(); renderRequests(); renderKeys(); show(currentTab)
  }

  function show(tab) {
    currentTab = ['usage', 'requests', 'keys'].includes(tab) ? tab : 'usage'
    ;[usageView, requestView, keyView].forEach(view => view.classList.toggle('active', view.dataset.opTab === currentTab))
    if (currentTab !== 'requests') { returnFocus = null; closeTrace() }
    renderUsage(); renderRequests(); renderKeys()
  }

  function destroy() {
    if (issuedTimer) clearTimeout(issuedTimer)
    issuedTimer = null; issuedKey = ''
    cleanups.splice(0).forEach(fn => fn())
    root.replaceChildren()
  }

  update(state)
  return { update, show, destroy }
}
