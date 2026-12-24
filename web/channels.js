/*
 * DSH Model Hub mobile channel/model panel.
 *
 * The surrounding shell owns navigation and the page theme. This module only
 * owns the two shared views and deliberately keeps credentials in form
 * controls: state returned by the gateway never contains an API key.
 */

import { mountRoutes } from './routes.js'
import { mount as mountRouting } from './routing.js'

const text = (value) => value == null ? '' : String(value)
const WORDS = {
  zh: {
    addTitle: '添加授权 API 渠道',
    addHint: '仅使用你主动填写的 API Key；保存成功后清空。支持 HTTPS，或本机 127.0.0.1 / localhost 地址。',
    name: '名称', namePlaceholder: '渠道名称', baseURL: 'Base URL',
    protocol: '协议', prefix: '模型前缀', template: '官方模板（只填入表单）',
    basePlaceholder: 'https://api.example.com/v1 或 http://127.0.0.1:1234/v1',
    upstreamKey: '专用 API Key', keyPlaceholder: 'API Key（不保存到页面状态）',
    manual: '手动模型 ID（可选）', manualPlaceholder: '可选：模型 ID 用逗号或空格分隔；留空则从 /models 同步',
    add: '添加并同步', channelSearch: '搜索渠道、地址或模型', filterChannels: '筛选渠道',
    modelSearch: '搜索模型 ID、别名、渠道或能力', searchModels: '搜索模型',
    all: '全部', free: '免费', reasoning: '推理', tools: '工具', vision: '视觉',
    refreshCatalog: '刷新模型清单',
    modelHeaders: ['渠道', '模型 ID / 别名（点击复制）', '倍率', '能力', '上下文 / 输出', '思考档位', '状态'],
    channelCount: (shown, total) => `${shown} / ${total} 个渠道`,
    modelCount: (shown, total) => `共 ${shown} / ${total} 个模型`,
    noChannelMatch: '没有匹配的渠道', noChannels: '尚未添加渠道。请使用自己的 API Key 授权一个上游渠道。',
    channelName: '渠道名称', enabled: '已启用', disabled: '已停用',
    modelsCount: n => `${n} 个模型`, synced: stamp => `同步于 ${stamp}`, notSynced: '尚未同步',
    rename: '改名', sync: '同步', enable: '启用', disable: '停用', remove: '删除',
    deleteConfirm: name => `确认删除渠道“${name}”？这会停用并撤销它的本地 API Key。`,
    emptyName: '渠道名称不能为空', rotatePlaceholder: '新 API Key（写入后清空）', rotate: '轮换 Key',
    enterNewKey: '请先填写新的 API Key', modelAliases: '模型与别名', selectedCount: n => `${n} 个已选`,
    aliasPlaceholder: '可选别名', saveAlias: '保存别名', noModels: '尚未发现模型；点击同步或填写手动模型 ID。',
    saveSelection: '保存选中模型', noModelMatch: '没有匹配的模型', noModelCatalog: '暂无模型目录；先添加并同步一个渠道。',
    copyModel: '点击复制模型 ID', aliasPrefix: '别名：', copied: '模型 ID 已复制', copyFail: '无法访问剪贴板，请长按复制模型 ID',
    noCapability: '—', contextUnknown: '—', outputUnknown: '—',
    capFree: '免费', capReasoning: '推理', capTools: '工具', capVision: '视觉',
    modelEnabled: '已启用', notSelected: '未选择', channelOff: '渠道停用', manage: '管理',
    added: '渠道已添加，模型清单已更新', nothingToSync: '暂无渠道可同步',
    requiredAdd: '请填写名称、Base URL 和 API Key',
    routing: '路由与能力', fallback: '备用渠道', noFallback: '关闭备用（默认）', media: '允许媒体输入（可能产生额外费用）', saveRouting: '保存路由设置',
    fallbackConfirm: '备用渠道可能会收到请求内容。仅在相同选中模型且主渠道返回 502–504 时使用；默认关闭。确定保存？',
    mediaConfirm: '媒体输入会把图片等内容发送至上游并可能产生费用。仅允许 OpenAI 协议且模型范围 Key。确定启用？',
    probeCatalog: '测渠道/目录', probeModel: '测此模型（可能计费）', probeSelected: '逐个测已选模型（每次可能计费）', probeConfirm: '将向该渠道发送真实探测请求。单模型测试可能产生费用；继续？', probeStop: '停止后续测试', probeDone: '探测完成', unpublished: '未发布（未启用或未选择）',
  },
  en: {
    addTitle: 'Add an authorized API channel',
    addHint: 'Use an API key you enter yourself. The form clears after a successful save. HTTPS is supported; HTTP is limited to localhost.',
    name: 'Name', namePlaceholder: 'Channel name', baseURL: 'Base URL',
    protocol: 'Protocol', prefix: 'Model prefix', template: 'Official template (fills form only)',
    basePlaceholder: 'https://api.example.com/v1 or http://127.0.0.1:1234/v1',
    upstreamKey: 'Dedicated API key', keyPlaceholder: 'API key (not retained in page state)',
    manual: 'Manual model IDs (optional)', manualPlaceholder: 'Optional: comma- or space-separated model IDs; leave empty to sync /models',
    add: 'Add and sync', channelSearch: 'Search channels, URLs, or models', filterChannels: 'Filter channels',
    modelSearch: 'Search model ID, alias, channel, or capability', searchModels: 'Search models',
    all: 'All', free: 'Free', reasoning: 'Reasoning', tools: 'Tools', vision: 'Vision',
    refreshCatalog: 'Refresh model catalog',
    modelHeaders: ['Channel', 'Model ID / alias (click to copy)', 'Multiplier', 'Capabilities', 'Context / output', 'Reasoning effort', 'Status'],
    channelCount: (shown, total) => `${shown} / ${total} channels`,
    modelCount: (shown, total) => `${shown} / ${total} models`,
    noChannelMatch: 'No matching channels', noChannels: 'No channels yet. Authorize an upstream using your own API key.',
    channelName: 'Channel name', enabled: 'Enabled', disabled: 'Disabled',
    modelsCount: n => `${n} models`, synced: stamp => `Synced ${stamp}`, notSynced: 'Not synced yet',
    rename: 'Rename', sync: 'Sync', enable: 'Enable', disable: 'Disable', remove: 'Remove',
    deleteConfirm: name => `Remove “${name}”? This disables the channel and revokes its stored upstream API key.`,
    emptyName: 'Channel name cannot be empty', rotatePlaceholder: 'New API key (cleared after submission)', rotate: 'Rotate key',
    enterNewKey: 'Enter a new API key first', modelAliases: 'Models and aliases', selectedCount: n => `${n} selected`,
    aliasPlaceholder: 'Optional alias', saveAlias: 'Save alias', noModels: 'No models found yet. Sync or enter manual model IDs.',
    saveSelection: 'Save selected models', noModelMatch: 'No matching models', noModelCatalog: 'No model catalog yet. Add and sync a channel first.',
    copyModel: 'Click to copy model ID', aliasPrefix: 'Alias: ', copied: 'Model ID copied', copyFail: 'Clipboard unavailable; long-press the model ID to copy',
    noCapability: '—', contextUnknown: '—', outputUnknown: '—',
    capFree: 'Free', capReasoning: 'Reasoning', capTools: 'Tools', capVision: 'Vision',
    modelEnabled: 'Enabled', notSelected: 'Not selected', channelOff: 'Channel disabled', manage: 'Manage',
    added: 'Channel added and model catalog updated', nothingToSync: 'No channels to sync',
    requiredAdd: 'Enter a name, Base URL, and API key',
    routing: 'Routing and capabilities', fallback: 'Fallback channel', noFallback: 'Off (default)', media: 'Allow media input (may incur extra charges)', saveRouting: 'Save routing settings',
    fallbackConfirm: 'Fallback may receive request content. It is used only for the same selected model and primary-channel 502–504 responses; off by default. Save?',
    mediaConfirm: 'Media input sends content such as images upstream and may incur charges. Only OpenAI protocol and model-scoped keys are allowed. Enable?',
    probeCatalog: 'Probe channel/catalog', probeModel: 'Probe this model (may incur charges)', probeSelected: 'Probe selected models one by one (each may incur charges)', probeConfirm: 'This sends a real probe request to the channel. A model probe may incur charges. Continue?', probeStop: 'Stop remaining probes', probeDone: 'Probe complete', unpublished: 'Unpublished (disabled or not selected)',
  },
}

const PROVIDER_TEMPLATES = [
  ['cliproxy','本机 CLIProxyAPI','http://127.0.0.1:8317/v1','openai','cpa'],['deepseek','DeepSeek 官方','https://api.deepseek.com/v1','openai','ds'],['openrouter','OpenRouter','https://openrouter.ai/api/v1','openai','or'],
  ['gemini','Google Gemini','https://generativelanguage.googleapis.com/v1','gemini','gm'],['nvidia','NVIDIA NIM','https://integrate.api.nvidia.com/v1','openai','nv'],['modelscope','魔搭 ModelScope','https://api-inference.modelscope.cn/v1','openai','ms'],
  ['github','GitHub Models','https://models.github.ai/inference','openai','gh'],['siliconflow','硅基流动','https://api.siliconflow.cn/v1','openai','sf'],['dashscope','阿里百炼','https://dashscope.aliyuncs.com/compatible-mode/v1','openai','ali'],
  ['volcengine','火山方舟','https://ark.cn-beijing.volces.com/api/v3','openai','ark'],['zhipu','智谱 BigModel','https://open.bigmodel.cn/api/paas/v4','openai','glm'],['kimi','Moonshot Kimi','https://api.moonshot.cn/v1','openai','kimi'],
  ['groq','Groq','https://api.groq.com/openai/v1','openai','groq'],['openai','OpenAI 官方','https://api.openai.com/v1','openai','oai'],['anthropic','Anthropic','https://api.anthropic.com/v1','anthropic','ant'],
  ['responses','OpenAI Responses','https://api.openai.com/v1','responses','resp'],['ollama','本机 Ollama','http://127.0.0.1:11434/v1','openai','local'],['lmstudio','本机 LM Studio','http://127.0.0.1:1234/v1','openai','lms'],
]

function node(tag, className, value) {
  const el = document.createElement(tag)
  if (className) el.className = className
  if (value != null) el.textContent = text(value)
  return el
}

function button(label, className = 'btn sm') {
  const el = node('button', className, label)
  el.type = 'button'
  return el
}

function field(label, inputEl) {
  const wrap = node('label', 'field wb-channel-field')
  wrap.append(node('span', 'wb-field-label', label), inputEl)
  return wrap
}

function input(type, placeholder = '') {
  const el = document.createElement('input')
  el.className = 'input'
  el.type = type
  el.placeholder = placeholder
  return el
}

function capabilityList(model) {
  const result = []
  const inputTypes = Array.isArray(model?.input) ? model.input : []
  const caps = model?.capabilities && typeof model.capabilities === 'object' ? model.capabilities : {}
  const efforts = model?.reasoningEfforts && typeof model.reasoningEfforts === 'object' ? model.reasoningEfforts : {}
  if (inputTypes.includes('image') || model?.supports_vision === true || caps.vision === true) result.push('vision')
  if (Object.keys(efforts).length || model?.reasoning === true || caps.reasoning === true) result.push('reasoning')
  if (model?.supports_tool_calls === true || model?.tools === true || caps.tools === true) result.push('tools')
  if (model?.free === true || model?.price === 0 || model?.pricing?.prompt === 0) result.push('free')
  return result
}

function modelRows(state) {
  const rows = []
  for (const channel of Array.isArray(state?.channels) ? state.channels : []) {
    const aliases = channel.aliases && typeof channel.aliases === 'object' ? channel.aliases : {}
    for (const model of Array.isArray(channel.models) ? channel.models : []) {
      if (!model || !model.id) continue
      rows.push({
        channel,
        model,
        alias: text(aliases[model.id] || ''),
        selected: Array.isArray(channel.selected) && channel.selected.includes(model.id),
        capabilities: capabilityList(model),
      })
    }
  }
  return rows
}

function setInputValue(el, value) {
  if (document.activeElement !== el) el.value = text(value)
}

export function mount(root, api) {
  if (!root || typeof api?.run !== 'function') throw new TypeError('mount(root, api) requires api.run')
  const t = key => WORDS[api.lang?.() === 'en' ? 'en' : 'zh'][key]

  const ui = {
    tab: 'channels',
    state: api.getState?.() || { channels: [] },
    channelQuery: '',
    modelQuery: '',
    modelCap: 'all',
    channelDrafts: new Map(),
    selectedDrafts: new Map(),
    stopProbe: false,
  }
  const cleanups = []
  const channelRenderCleanups = []
  const modelRenderCleanups = []
  const listen = (el, type, fn) => {
    el.addEventListener(type, fn)
    cleanups.push(() => el.removeEventListener(type, fn))
  }
  const listenRendered = (bucket, el, type, fn) => {
    el.addEventListener(type, fn)
    bucket.push(() => el.removeEventListener(type, fn))
  }
  const clearRendered = bucket => { for (const cleanup of bucket.splice(0)) cleanup() }

  root.classList.add('wb-channels-root')
  root.textContent = ''

  const channelsView = node('section', 'view wb-channel-view')
  channelsView.dataset.tab = 'channels'
  // Keep the original Hub DOM id. The shell exposes this legacy provider
  // surface as the user-facing `channels` tab and maps its hash/navigation.
  channelsView.id = 'view-providers'
  const modelsView = node('section', 'view wb-model-view')
  modelsView.dataset.tab = 'models'
  modelsView.id = 'view-models'
  root.append(channelsView, modelsView)

  // Channel form follows the original Hub's .smart-box/.field/.filterbar
  // rhythm, but never accepts pasted config or imports a login session.
  const addBox = node('div', 'smart-box wb-channel-add')
  const addHead = node('div', 'sec-head')
  const addCopy = node('div')
  const addTitle = node('h3', '', t('addTitle'))
  const addHint = node('div', 'hint', t('addHint'))
  addCopy.append(addTitle, addHint)
  addHead.append(addCopy)
  addBox.append(addHead)

  const addForm = node('form', 'wb-channel-form')
  const addName = input('text', t('namePlaceholder'))
  addName.maxLength = 36
  const addURL = input('url', t('basePlaceholder'))
  addURL.spellcheck = false
  const addKey = input('password', t('keyPlaceholder'))
  addKey.autocomplete = 'new-password'
  addKey.spellcheck = false
  const addManual = document.createElement('textarea')
  addManual.className = 'textarea wb-manual-models'
  addManual.rows = 2
  addManual.placeholder = t('manualPlaceholder')
  addManual.spellcheck = false
  const addProtocol = document.createElement('select')
  addProtocol.className = 'select'
  for (const [value, label] of [['openai','OpenAI compatible'],['responses','OpenAI Responses'],['anthropic','Anthropic'],['gemini','Gemini']]) {
    const option = node('option', '', label); option.value = value; addProtocol.append(option)
  }
  const addPrefix = input('text', 'e.g. vendor'); addPrefix.maxLength = 24; addPrefix.pattern = '[a-z][a-z0-9_-]{0,23}'; addPrefix.title = 'Optional: 1–24 chars, lowercase letter first; then lowercase letters, digits, _ or -'; addPrefix.autocomplete = 'off'; addPrefix.spellcheck = false
  const templateSelect = document.createElement('select'); templateSelect.className = 'select'; templateSelect.setAttribute('aria-label', t('template'))
  let keyForURL = ''
  listen(addKey, 'input', () => { keyForURL = addURL.value.trim() })
  listen(addURL, 'input', () => {
    const current = addURL.value.trim()
    if (addKey.value && current !== keyForURL) { addKey.value = ''; keyForURL = '' }
  })
  const templateEmpty = node('option', '', t('template')); templateEmpty.value = ''; templateSelect.append(templateEmpty)
  for (const [id, name] of PROVIDER_TEMPLATES) { const option = node('option', '', name); option.value = id; templateSelect.append(option) }
  listen(templateSelect, 'change', () => {
    const preset = PROVIDER_TEMPLATES.find(([id]) => id === templateSelect.value)
    if (!preset) return
    const [, name, url, protocol, prefix] = preset
    // Template choice only fills the form. Never submit, sync, or copy a key.
    if (addURL.value.trim() !== url && addKey.value) { addKey.value = ''; keyForURL = '' }
    addName.value = name; addURL.value = url; addProtocol.value = protocol; addPrefix.value = prefix
  })
  addForm.append(
    field(t('name'), addName),
    field(t('baseURL'), addURL),
    field(t('protocol'), addProtocol),
    field(t('prefix'), addPrefix),
    field(t('template'), templateSelect),
    field(t('upstreamKey'), addKey),
    field(t('manual'), addManual),
  )
  const addActions = node('div', 'wb-form-actions')
  const addButton = button(t('add'), 'btn primary')
  addButton.type = 'submit'
  addActions.append(addButton)
  addForm.append(addActions)
  addBox.append(addForm)
  channelsView.append(addBox)

  // The original providers page places the route-simulation card between the
  // add form and the channel filter.  routes.js owns that card and its event
  // handlers; this slot is mounted once and only receives state updates.
  const routesSlot = node('div', 'wb-routes-slot route-sim')
  channelsView.append(routesSlot)
  const routes = mountRoutes(routesSlot, api)
  const routingSlot = node('section', 'wb-routing-admin')
  channelsView.append(routingSlot)
  const routing = mountRouting(routingSlot, api)

  const channelToolbar = node('div', 'filterbar wb-channel-toolbar')
  const channelSearch = input('search', t('channelSearch'))
  channelSearch.classList.add('search')
  channelSearch.setAttribute('aria-label', t('filterChannels'))
  const channelCount = node('span', 'muted num wb-channel-count')
  channelCount.setAttribute('role', 'status')
  channelToolbar.append(channelSearch, channelCount)
  const channelGrid = node('div', 'prov-grid wb-channel-grid')
  channelsView.append(channelToolbar, channelGrid)

  // Models view deliberately keeps the original directory's filterbar/table
  // shape so the shell can style it with the same Hub tokens.
  const modelToolbar = node('div', 'filterbar wb-model-toolbar')
  const modelSearch = input('search', t('modelSearch'))
  modelSearch.classList.add('search')
  modelSearch.setAttribute('aria-label', t('searchModels'))
  const capSeg = node('div', 'seg wb-model-cap-seg')
  const caps = [['all', 'all'], ['free', 'free'], ['reasoning', 'reasoning'], ['tools', 'tools'], ['vision', 'vision']]
  const capButtons = new Map()
  for (const [key, labelKey] of caps) {
    const b = button(t(labelKey), key === 'all' ? 'active' : '')
    b.dataset.cap = key
    capButtons.set(key, b)
    capSeg.append(b)
    listen(b, 'click', () => {
      ui.modelCap = key
      for (const [name, item] of capButtons) item.classList.toggle('active', name === key)
      renderModels()
    })
  }
  const modelCount = node('span', 'muted num wb-model-count', '—')
  modelCount.setAttribute('role', 'status')
  const refreshModels = button(t('refreshCatalog'), 'btn sm')
  modelToolbar.append(modelSearch, capSeg, modelCount, refreshModels)
  const modelTableWrap = node('div', 'table-scroll wb-model-table')
  const modelTable = document.createElement('table')
  const modelHead = document.createElement('thead')
  const headRow = document.createElement('tr')
  const headerCells = WORDS.zh.modelHeaders.map(label => {
    const cell = node('th', '', label)
    headRow.append(cell)
    return cell
  })
  modelHead.append(headRow)
  const modelsBody = document.createElement('tbody')
  modelTable.append(modelHead, modelsBody)
  modelTableWrap.append(modelTable)
  modelsView.append(modelToolbar, modelTableWrap)

  listen(channelSearch, 'input', () => {
    ui.channelQuery = channelSearch.value
    renderChannels()
  })
  listen(modelSearch, 'input', () => {
    ui.modelQuery = modelSearch.value
    renderModels()
  })
  // The shell toggles api.lang() in its global language button without
  // publishing a state update. Refresh this module after that handler runs so
  // every rendered action label, capability badge, and filter is localized.
  listen(document, 'click', event => {
    if (!event.target?.closest?.('#btnLang')) return
    queueMicrotask(() => update(ui.state))
  })
  listen(addForm, 'submit', async (event) => {
    event.preventDefault()
    const name = addName.value.trim()
    const baseURL = addURL.value.trim()
    const apiKey = addKey.value.trim()
    const manual = addManual.value.trim()
    if (!name || !baseURL || !apiKey) {
      api.toast?.(t('requiredAdd'), true)
      return
    }
    addButton.disabled = true
    try {
      const result = await api.run('add', { name, baseURL, apiKey, prefix: addPrefix.value.trim(), protocol: addProtocol.value, ...(manual ? { manual } : {}) })
      if (result?.ok) {
        // Never leave an authorized key in the DOM after the write completes.
        addName.value = ''
        addURL.value = ''
        addKey.value = ''
        keyForURL = ''
        addManual.value = ''
        addPrefix.value = ''
        addProtocol.value = 'openai'
        templateSelect.value = ''
        api.toast?.(t('added'))
      }
      if (result?.state) update(result.state)
    } finally {
      addButton.disabled = false
    }
  })
  listen(refreshModels, 'click', async () => {
    refreshModels.disabled = true
    try {
      const channels = Array.isArray(ui.state?.channels) ? ui.state.channels : []
      if (!channels.length) {
        api.toast?.(t('nothingToSync'), true)
        return
      }
      // The gateway sync action is scoped to one channel. Run the same
      // operation the original per-channel controls use, rather than sending
      // an unscoped request that the controller would reject.
      for (const channel of channels) {
        const result = await api.run('sync', { id: channel.id })
        if (result?.state) update(result.state)
      }
    } finally {
      refreshModels.disabled = false
    }
  })

  function channelDraft(id) {
    let draft = ui.channelDrafts.get(id)
    if (!draft) {
      draft = { name: undefined, rotate: '', aliases: new Map() }
      ui.channelDrafts.set(id, draft)
    }
    return draft
  }

  function selectedFor(channel) {
    const draft = ui.selectedDrafts.get(channel.id)
    return draft ? [...draft] : (Array.isArray(channel.selected) ? [...channel.selected] : [])
  }

  function aliasFor(channel, modelId) {
    const draft = channelDraft(channel.id).aliases
    if (draft.has(modelId)) return draft.get(modelId)
    const aliases = channel.aliases && typeof channel.aliases === 'object' ? channel.aliases : {}
    return text(aliases[modelId] || '')
  }

  function renderLanguage() {
    addTitle.textContent = t('addTitle')
    addHint.textContent = t('addHint')
    const fieldLabels = addForm.querySelectorAll('.wb-field-label')
    ;['name', 'baseURL', 'protocol', 'prefix', 'template', 'upstreamKey', 'manual'].forEach((key, index) => {
      if (fieldLabels[index]) fieldLabels[index].textContent = t(key)
    })
    addName.placeholder = t('namePlaceholder')
    addURL.placeholder = t('basePlaceholder')
    addKey.placeholder = t('keyPlaceholder')
    addManual.placeholder = t('manualPlaceholder')
    addButton.textContent = t('add')
    channelSearch.placeholder = t('channelSearch')
    channelSearch.setAttribute('aria-label', t('filterChannels'))
    modelSearch.placeholder = t('modelSearch')
    modelSearch.setAttribute('aria-label', t('searchModels'))
    caps.forEach(([key, labelKey]) => {
      const capButton = capButtons.get(key)
      if (capButton) capButton.textContent = t(labelKey)
    })
    headerCells.forEach((cell, index) => { cell.textContent = t('modelHeaders')[index] })
    refreshModels.textContent = t('refreshCatalog')
  }

  function modelFilterMatch(row, query) {
    const q = query.trim().toLowerCase()
    if (ui.modelCap !== 'all' && !row.capabilities.includes(ui.modelCap)) return false
    if (!q) return true
    const haystack = [row.channel.name, row.channel.baseURL, row.model.id, row.alias, ...row.capabilities].join(' ').toLowerCase()
    return haystack.includes(q)
  }

  function renderChannels() {
    clearRendered(channelRenderCleanups)
    const channels = Array.isArray(ui.state?.channels) ? ui.state.channels : []
    const q = ui.channelQuery.trim().toLowerCase()
    const filtered = channels.filter(channel => {
      if (!q) return true
      const models = Array.isArray(channel.models) ? channel.models : []
      return [channel.name, channel.baseURL, ...models.map(model => model?.id)].join(' ').toLowerCase().includes(q)
    })
    channelCount.textContent = t('channelCount')(filtered.length, channels.length)
    channelGrid.textContent = ''
    if (!filtered.length) {
      const empty = node('div', 'panel panel-pad empty', channels.length ? t('noChannelMatch') : t('noChannels'))
      channelGrid.append(empty)
      return
    }
    for (const channel of filtered) {
      const card = node('article', `prov-card wb-channel-card${channel.enabled ? '' : ' off'}`)
      const draft = channelDraft(channel.id)
      const head = node('div', 'wb-channel-head')
      const nameInput = input('text', t('channelName'))
      nameInput.maxLength = 36
      setInputValue(nameInput, draft.name ?? channel.name)
      const nameGroup = node('div', 'wb-channel-name')
      nameGroup.append(nameInput, node('span', 'wb-channel-url mono', channel.baseURL))
      const badge = node('span', `badge ${channel.enabled ? 'ok' : 'warn'}`, channel.enabled ? t('enabled') : t('disabled'))
      head.append(nameGroup, badge)
      card.append(head)
      listenRendered(channelRenderCleanups, nameInput, 'input', () => { draft.name = nameInput.value })

      const summary = node('div', 'wb-channel-summary')
      summary.append(
        node('span', 'badge accent', t('modelsCount')(Array.isArray(channel.models) ? channel.models.length : 0)),
        node('span', 'muted', channel.synced ? t('synced')(new Date(channel.synced).toLocaleString(api.lang?.() === 'en' ? 'en-US' : 'zh-CN')) : t('notSynced')),
      )
      card.append(summary)

      const actions = node('div', 'wb-channel-actions')
      const rename = button(t('rename'))
      const sync = button(t('sync'))
      const toggle = button(channel.enabled ? t('disable') : t('enable'), channel.enabled ? 'btn sm' : 'btn sm on')
      const remove = button(t('remove'), 'btn sm danger')
      actions.append(rename, sync, toggle, remove)
      card.append(actions)
      listenRendered(channelRenderCleanups, rename, 'click', async () => {
        const name = nameInput.value.trim()
        if (!name) { api.toast?.(t('emptyName'), true); return }
        rename.disabled = true
        try {
          const result = await api.run('rename', { id: channel.id, name })
          if (result?.ok) draft.name = undefined
          if (result?.state) update(result.state)
        } finally { rename.disabled = false }
      })
      listenRendered(channelRenderCleanups, sync, 'click', async () => {
        sync.disabled = true
        try {
          const result = await api.run('sync', { id: channel.id })
          if (result?.state) update(result.state)
        } finally { sync.disabled = false }
      })
      listenRendered(channelRenderCleanups, toggle, 'click', async () => {
        toggle.disabled = true
        try {
          const result = await api.run('toggle', { id: channel.id, enabled: !channel.enabled })
          if (result?.state) update(result.state)
        } finally { toggle.disabled = false }
      })
      listenRendered(channelRenderCleanups, remove, 'click', async () => {
        const message = t('deleteConfirm')(channel.name)
        if (typeof globalThis.confirm === 'function' && !globalThis.confirm(message)) return
        remove.disabled = true
        try {
          const result = await api.run('remove', { id: channel.id, confirm: true })
          if (result?.ok) {
            ui.channelDrafts.delete(channel.id)
            ui.selectedDrafts.delete(channel.id)
          }
          if (result?.state) update(result.state)
        } finally { remove.disabled = false }
      })

      const rotateBox = node('div', 'wb-rotate-row')
      const rotateKey = input('password', t('rotatePlaceholder'))
      rotateKey.autocomplete = 'new-password'
      setInputValue(rotateKey, draft.rotate)
      const rotate = button(t('rotate'), 'btn sm')
      rotateBox.append(rotateKey, rotate)
      card.append(rotateBox)
      listenRendered(channelRenderCleanups, rotateKey, 'input', () => { draft.rotate = rotateKey.value })
      listenRendered(channelRenderCleanups, rotate, 'click', async () => {
        const apiKey = rotateKey.value.trim()
        if (!apiKey) { api.toast?.(t('enterNewKey'), true); return }
        rotate.disabled = true
        try {
          const result = await api.run('rotate', { id: channel.id, apiKey })
          if (result?.state) update(result.state)
        } finally {
          // Keep the password only in memory while the user is editing. Clear
          // it after any rotation attempt, and never put it in state/storage.
          draft.rotate = ''
          rotateKey.value = ''
          rotate.disabled = false
          update(ui.state)
        }
      })

      const models = Array.isArray(channel.models) ? channel.models : []
      const routingBox = node('div', 'wb-channel-routing')
      routingBox.append(node('strong', '', t('routing')))
      const routePrefix = input('text', t('prefix')); routePrefix.maxLength = 24; routePrefix.pattern = '[a-z][a-z0-9_-]{0,23}'; routePrefix.title = addPrefix.title; routePrefix.value = channel.prefix || ''; routePrefix.autocomplete = 'off'
      const routeProtocol = document.createElement('select'); routeProtocol.className = 'select'
      for (const [value, label] of [['openai','OpenAI compatible'],['responses','OpenAI Responses'],['anthropic','Anthropic'],['gemini','Gemini']]) { const option = node('option', '', label); option.value = value; routeProtocol.append(option) }
      routeProtocol.value = channel.protocol || 'openai'
      const fallbackSelect = document.createElement('select'); fallbackSelect.className = 'select'; fallbackSelect.setAttribute('aria-label', t('fallback'))
      const noFallback = node('option', '', t('noFallback')); noFallback.value = ''; fallbackSelect.append(noFallback)
      for (const other of channels) if (other.id !== channel.id && other.enabled) { const option = node('option', '', other.name || other.id); option.value = other.id; fallbackSelect.append(option) }
      fallbackSelect.value = [...fallbackSelect.options].some(option => option.value === channel.fallbackId) ? channel.fallbackId : ''
      const mediaLabel = node('label', 'wb-media-option')
      const hasScopedKey = Array.isArray(ui.state?.keys) && ui.state.keys.some(key => key?.enabled && Array.isArray(key.models) && key.models.length > 0)
      const mediaCheck = document.createElement('input'); mediaCheck.type = 'checkbox'; mediaCheck.checked = channel.media === true; mediaCheck.disabled = !hasScopedKey || routeProtocol.value !== 'openai'
      mediaLabel.append(mediaCheck, node('span', '', t('media')))
      const saveRouting = button(t('saveRouting'), 'btn sm')
      routingBox.append(routePrefix, routeProtocol, fallbackSelect, mediaLabel, saveRouting)
      const updateMediaEligibility = () => { mediaCheck.disabled = !hasScopedKey || routeProtocol.value !== 'openai'; if (mediaCheck.disabled) mediaCheck.checked = false }
      listenRendered(channelRenderCleanups, routeProtocol, 'change', updateMediaEligibility)
      if (!hasScopedKey) mediaLabel.title = api.lang?.() === 'en' ? 'Requires at least one enabled model-scoped key.' : '需要至少一个启用且限定模型范围的 Key。'
      card.append(routingBox)
      listenRendered(channelRenderCleanups, saveRouting, 'click', async () => {
        const fallbackId = fallbackSelect.value
        const media = mediaCheck.checked
        if (fallbackId && !globalThis.confirm?.(t('fallbackConfirm'))) { fallbackSelect.value = channel.fallbackId || ''; return }
        if (media && routeProtocol.value !== 'openai' && !globalThis.confirm?.(t('mediaConfirm'))) { mediaCheck.checked = false; return }
        saveRouting.disabled = true
        try { const result = await api.run('routing', { id: channel.id, prefix: routePrefix.value.trim(), protocol: routeProtocol.value, fallbackId, media, confirm: true }); if (result?.state) update(result.state) }
        finally { saveRouting.disabled = false }
      })
      const probeActions = node('div', 'wb-channel-actions wb-probe-actions')
      const probeCatalog = button(t('probeCatalog'), 'btn sm')
      const probeSelected = button(t('probeSelected'), 'btn sm')
      const stopProbe = button(t('probeStop'), 'btn sm danger'); stopProbe.hidden = true
      probeActions.append(probeCatalog, probeSelected, stopProbe); card.append(probeActions)
      listenRendered(channelRenderCleanups, stopProbe, 'click', () => { ui.stopProbe = true })
      const runProbe = async model => {
        if (!globalThis.confirm?.(t('probeConfirm'))) return
        try { const result = await api.run('probe', { id: channel.id, ...(model ? { model } : {}), confirm: true }); if (result?.state) update(result.state); const p = result?.probe; api.toast?.(p ? `${p.ok ? '✓' : '×'} ${p.kind || ''} ${p.status || ''} ${p.ms || 0}ms ${p.code || ''}` : t('probeDone'), !p?.ok) }
        catch { api.toast?.(t('probeDone'), true) }
      }
      listenRendered(channelRenderCleanups, probeCatalog, 'click', () => runProbe())
      listenRendered(channelRenderCleanups, probeSelected, 'click', async () => {
        const ids = selectedFor(channel).slice(); if (!ids.length) return
        if (!globalThis.confirm?.(t('probeConfirm'))) return
        ui.stopProbe = false; stopProbe.hidden = false; probeSelected.disabled = true
        let latestState
        try { for (const id of ids) { if (ui.stopProbe) break; try { const result = await api.run('probe', { id: channel.id, model: id, confirm: true }); if (result?.state) latestState = result.state; const p = result?.probe; api.toast?.(`${id}: ${p?.ok ? '✓' : '×'} ${p?.status || ''} ${p?.ms || 0}ms ${p?.code || ''}`, !p?.ok) } catch { api.toast?.(`${id}: failed`, true) } } }
        finally { stopProbe.hidden = true; probeSelected.disabled = false; if (latestState) update(latestState) }
      })
      const selected = new Set(selectedFor(channel))
      const modelBox = node('div', 'wb-channel-models')
      const modelHead = node('div', 'wb-subhead')
      const modelTitle = node('strong', '', t('modelAliases'))
      const selectCount = node('span', 'muted', t('selectedCount')(selected.size))
      modelHead.append(modelTitle, selectCount)
      modelBox.append(modelHead)
      const modelList = node('div', 'prov-models wb-channel-model-list')
      for (const model of models) {
        if (!model?.id) continue
        const row = node('div', 'wb-channel-model-row')
        const checkLabel = node('label', 'wb-model-check')
        const checkbox = document.createElement('input')
        checkbox.type = 'checkbox'
        checkbox.checked = selected.has(model.id)
        const idText = node('span', 'mono wb-model-id', model.id)
        checkLabel.append(checkbox, idText)
        const aliasInput = input('text', t('aliasPlaceholder'))
        aliasInput.classList.add('wb-alias-input')
        setInputValue(aliasInput, aliasFor(channel, model.id))
        const aliasSave = button(t('saveAlias'), 'btn sm')
        const probeOne = button(t('probeModel'), 'btn sm')
        probeOne.disabled = !Array.isArray(channel.selected) || !channel.selected.includes(model.id)
        row.append(checkLabel, aliasInput, aliasSave, probeOne)
        modelList.append(row)
        listenRendered(channelRenderCleanups, checkbox, 'change', () => {
          const next = new Set(selectedFor(channel))
          if (checkbox.checked) next.add(model.id)
          else next.delete(model.id)
          ui.selectedDrafts.set(channel.id, next)
          selectCount.textContent = t('selectedCount')(next.size)
        })
        listenRendered(channelRenderCleanups, aliasInput, 'input', () => { channelDraft(channel.id).aliases.set(model.id, aliasInput.value) })
        listenRendered(channelRenderCleanups, aliasSave, 'click', async () => {
          const alias = aliasInput.value.trim()
          aliasSave.disabled = true
          try {
            const result = await api.run('alias', { id: channel.id, model: model.id, alias })
            if (result?.ok) channelDraft(channel.id).aliases.delete(model.id)
            if (result?.state) update(result.state)
          } finally { aliasSave.disabled = false }
        })
        listenRendered(channelRenderCleanups, probeOne, 'click', () => runProbe(model.id))
      }
      if (!models.length) modelList.append(node('span', 'muted', t('noModels')))
      modelBox.append(modelList)
      const selectButton = button(t('saveSelection'), 'btn sm primary')
      modelBox.append(selectButton)
      listenRendered(channelRenderCleanups, selectButton, 'click', async () => {
        const selectedIds = [...selectedFor(channel)]
        selectButton.disabled = true
        try {
          const result = await api.run('select', { id: channel.id, selected: selectedIds })
          if (result?.ok) ui.selectedDrafts.delete(channel.id)
          if (result?.state) update(result.state)
        } finally { selectButton.disabled = false }
      })
      card.append(modelBox)
      channelGrid.append(card)
    }
  }

  function renderModels() {
    clearRendered(modelRenderCleanups)
    const all = modelRows(ui.state)
    const filtered = all.filter(row => modelFilterMatch(row, ui.modelQuery))
    modelCount.textContent = t('modelCount')(filtered.length, all.length)
    modelsBody.textContent = ''
    if (!filtered.length) {
      const row = document.createElement('tr')
      const cell = node('td', 'empty', all.length ? t('noModelMatch') : t('noModelCatalog'))
      cell.colSpan = 7
      row.append(cell)
      modelsBody.append(row)
      return
    }
    for (const item of filtered) {
      const row = document.createElement('tr')
      const channelCell = node('td')
      channelCell.append(node('strong', '', item.channel.name), node('div', 'muted mono', item.channel.baseURL))
      const idCell = node('td')
      const publishedId = `${item.channel.prefix || item.channel.id}/${item.model.id}`
      const copy = button(publishedId, 'wb-copy-model mono')
      copy.title = t('copyModel')
      if (!item.channel.enabled || !item.selected) copy.disabled = true
      if (!item.channel.enabled || !item.selected) copy.title = t('unpublished')
      const alias = item.alias ? node('div', 'badge think wb-model-alias', `${t('aliasPrefix')}${item.alias}`) : null
      idCell.append(copy)
      if (alias) idCell.append(alias)
      listenRendered(modelRenderCleanups, copy, 'click', async () => {
        try {
          const writeText = globalThis.navigator?.clipboard?.writeText
          if (typeof writeText !== 'function') throw new Error('clipboard unavailable')
          await writeText.call(globalThis.navigator.clipboard, publishedId)
          api.toast?.(t('copied'))
        } catch { api.toast?.(t('copyFail'), true) }
      })
      const multiplier = node('td', 'muted', t('noCapability'))
      const capsCell = node('td', 'wb-capability-cell')
      if (!item.capabilities.length) capsCell.append(node('span', 'muted', t('noCapability')))
      else for (const cap of item.capabilities) capsCell.append(node('span', `badge ${cap === 'free' ? 'ok' : cap === 'reasoning' ? 'think' : 'accent'}`, t(({ free: 'capFree', reasoning: 'capReasoning', tools: 'capTools', vision: 'capVision' })[cap])))
      const context = item.model.contextWindow || item.model.context_window || item.model.max_input_tokens || t('contextUnknown')
      const output = item.model.maxTokens || item.model.max_output_tokens || item.model.max_completion_tokens || t('outputUnknown')
      const sizeCell = node('td', 'mono', `${context} / ${output}`)
      const efforts = item.model.reasoningEfforts && typeof item.model.reasoningEfforts === 'object' ? Object.keys(item.model.reasoningEfforts) : []
      const effortCell = node('td', efforts.length ? 'mono' : 'muted', efforts.length ? efforts.join(', ') : '—')
      const statusCell = node('td')
      const status = item.channel.enabled && item.selected
        ? node('span', 'badge ok', t('modelEnabled'))
        : node('span', 'badge warn', item.channel.enabled ? t('notSelected') : t('channelOff'))
      const manage = button(t('manage'), 'btn sm')
      statusCell.append(status, manage)
      listenRendered(modelRenderCleanups, manage, 'click', () => api.go?.('channels'))
      row.append(channelCell, idCell, multiplier, capsCell, sizeCell, effortCell, statusCell)
      modelsBody.append(row)
    }
  }

  function update(next) {
    if (next && typeof next === 'object') ui.state = next
    // Search values are intentionally retained; only result lists are rebuilt.
    if (channelSearch.value !== ui.channelQuery && document.activeElement !== channelSearch) channelSearch.value = ui.channelQuery
    if (modelSearch.value !== ui.modelQuery && document.activeElement !== modelSearch) modelSearch.value = ui.modelQuery
    renderLanguage()
    show(ui.tab)
    routes.update?.(ui.state)
    routing.update?.(ui.state)
    renderChannels()
    renderModels()
  }

  function show(tab) {
    ui.tab = tab === 'models' ? 'models' : 'channels'
    const showChannels = ui.tab === 'channels'
    const showModels = ui.tab === 'models'
    channelsView.hidden = !showChannels
    modelsView.hidden = !showModels
    // Hub base.css gives every `.view` display:none until `.active`; hidden
    // alone is not enough to show these nested views inside #channelsRoot.
    channelsView.classList.toggle('active', showChannels)
    modelsView.classList.toggle('active', showModels)
  }

  update(ui.state)
  show(ui.tab)
  return {
    update,
    show,
    destroy() {
      for (const cleanup of cleanups.splice(0)) cleanup()
      clearRendered(channelRenderCleanups)
      clearRendered(modelRenderCleanups)
      routes.destroy?.()
      routing.destroy?.()
      root.textContent = ''
    },
  }
}
