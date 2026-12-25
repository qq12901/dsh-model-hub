const STORAGE_KEY = 'workbuddy-hub-mobile.route-contract-models.v3'
const MAX_CONTRACTS = 20
const CAPABILITIES = new Set(['reasoning', 'tools', 'vision'])

const WORDS = {
  zh: {
    title: '路由契约实验室', local: '纯本地预演 · 不发送网络请求',
    key: '模拟客户端 Key', noKey: '不指定 Key（只检查渠道与模型选择）',
    model: '客户端模型 ID', modelHint: '输入已发布的完整模型 ID；可使用渠道模型或已配置别名。',
    modelPlaceholder: '例如 vendor/model 或 vendor/friendly-name',
    capability: '必需能力', any: '无能力约束', reasoning: '深度推理', tools: '工具调用', vision: '视觉输入',
    save: '保存模型契约', runAll: '巡检已保存契约', quick: '当前可选模型：',
    resultHint: '输入模型 ID 后，将按当前本机渠道、模型选择、别名及所选 Key 范围进行本地演算。',
    contracts: '已保存模型契约', empty: '暂无保存契约。保存内容仅为模型 ID，不包含 Key 或密钥。',
    pass: '本地条件通过', fail: '本地条件不通过', unknown: '能力未标注',
    canonical: '归一到上游模型', alias: '别名改写', channel: '渠道',
    disabledChannel: '渠道已停用', unknownModel: '模型或别名不存在', unselected: '模型未被渠道选中',
    unknownKey: '所选 Key 不存在', disabledKey: '所选 Key 已停用', scope: 'Key 模型范围未授权此模型',
    capNo: '目标模型未标示所需能力', capUnknown: '本机目录未标示所需能力，无法验证',
    noKeyScope: '该 Key 未设置模型范围（本地视为不限于指定模型）',
    scopeOK: 'Key 模型范围包含归一后的模型 ID',
    health: '此预演不探测上游健康或实际可用性。',
    fallback: '备用：', fallbackNote: '已配置备用渠道（仅相同已选模型遇到 502–504 时可能使用）；本预演不模拟上游错误或实际切换。',
    remove: '移除', removed: '已移除本地契约', saved: '已保存模型 ID 契约',
    inspected: n => `本地巡检完成：${n} 条契约（不发请求）`,
    choose: '先输入或选择模型 ID。',
  },
  en: {
    title: 'Route contract lab', local: 'Local preview · no network requests',
    key: 'Simulated client key', noKey: 'No key selected (check channel and model selection only)',
    model: 'Client model ID', modelHint: 'Enter a published full model ID, including its channel prefix or alias.',
    modelPlaceholder: 'e.g. vendor/model or vendor/friendly-name',
    capability: 'Required capability', any: 'No capability requirement', reasoning: 'Reasoning', tools: 'Tool calls', vision: 'Vision',
    save: 'Save model contract', runAll: 'Inspect saved contracts', quick: 'Currently selectable models:',
    resultHint: 'Enter a model ID to simulate local channel, selection, alias, and selected-key scope rules.',
    contracts: 'Saved model contracts', empty: 'No saved contracts. Only model IDs are stored; no keys or secrets.',
    pass: 'Local checks pass', fail: 'Local checks fail', unknown: 'Capability unknown',
    canonical: 'Canonical upstream model', alias: 'Alias rewrite', channel: 'Channel',
    disabledChannel: 'Channel is disabled', unknownModel: 'Model or alias not found', unselected: 'Model is not selected',
    unknownKey: 'Selected key not found', disabledKey: 'Selected key is disabled', scope: 'Key model scope does not allow this model',
    capNo: 'Target model does not advertise the required capability', capUnknown: 'Capability is not in the local catalog',
    noKeyScope: 'Key has no model restriction (not limited to specific models locally)',
    scopeOK: 'Key scope includes the canonical model ID',
    health: 'This preview does not probe upstream health or actual availability.',
    fallback: 'Fallback:', fallbackNote: 'A fallback may be used only for the same selected model on 502–504; this preview does not simulate upstream errors or an actual switch.',
    remove: 'Remove', removed: 'Local contract removed', saved: 'Model ID contract saved',
    inspected: n => `Local inspection complete: ${n} contracts (no requests)`,
    choose: 'Enter or choose a model ID first.',
  },
}

const asText = value => value == null ? '' : String(value)
const element = (tag, className = '', value = null) => {
  const node = document.createElement(tag)
  if (className) node.className = className
  if (value != null) node.textContent = asText(value)
  return node
}
const actionButton = (label, className = 'btn sm') => {
  const node = element('button', className, label)
  node.type = 'button'
  return node
}

function entriesOfAliases(channel) {
  const aliases = channel?.aliases
  if (!aliases || typeof aliases !== 'object' || Array.isArray(aliases)) return []
  return Object.entries(aliases).filter(([modelId, alias]) => typeof modelId === 'string' && typeof alias === 'string')
}

export function resolveLocalModel(channels, requested, aliasesEnabled = true) {
  if (typeof requested !== 'string' || !requested || requested.length > 192) {
    return { ok: false, reason: 'unknownModel' }
  }
  const channel = channels.find(row => typeof row?.id === 'string' && (requested.startsWith(`${row.id}/`) ||
    (typeof row.prefix === 'string' && row.prefix && requested.startsWith(`${row.prefix}/`))))
  if (!channel) return { ok: false, reason: 'unknownModel' }
  if (!channel.enabled) return { ok: false, reason: 'disabledChannel', channel }

  const routePrefix = requested.startsWith(`${channel.id}/`) ? channel.id : (channel.prefix || channel.id)
  const suffix = requested.slice(routePrefix.length + 1)
  const models = Array.isArray(channel.models) ? channel.models : []
  let model = models.find(row => row?.id === suffix)
  let alias = false
  if (!model) {
    const source = aliasesEnabled ? entriesOfAliases(channel).find(([, value]) => value === suffix)?.[0] : undefined
    if (source) {
      model = models.find(row => row?.id === source)
      alias = Boolean(model)
    }
  }
  if (!model) return { ok: false, reason: 'unknownModel', channel }
  const selected = Array.isArray(channel.selected) && channel.selected.includes(model.id)
  if (!selected) return { ok: false, reason: 'unselected', channel, model, alias }
  return {
    ok: true, channel, model, alias,
    // API key scopes are stored against the immutable internal channel ID even
    // when callers use a shorter configured prefix.
    canonicalId: `${channel.id}/${model.id}`,
    requestedId: requested,
  }
}

export function keyAllowsResolvedModel(key, resolved) {
  if (!key || !resolved?.ok || key.enabled !== true) return false
  if (key.channels !== undefined && (!Array.isArray(key.channels) || !key.channels.includes(resolved.channel?.id))) return false
  if (resolved.groupId && (!Array.isArray(key.groups) || !key.groups.includes(resolved.groupId))) return false
  if (key.modelScopeSet === true && (!Array.isArray(key.models) || !key.models.includes(resolved.canonicalId))) return false
  if (Array.isArray(key.models) && key.models.length && !key.models.includes(resolved.canonicalId)) return false
  return true
}

export function resolveRouteGroupPreview(channels, routeGroups, requestedId) {
  if (typeof requestedId !== 'string' || !/^g[a-f0-9]{12}\//.test(requestedId)) return null
  const groupId = requestedId.slice(0, 13)
  // The separator is at index 13; everything after it is the raw model ID,
  // which may itself contain any number of slashes.
  const suffix = requestedId.slice(14)
  if (!suffix) return null
  const group = (Array.isArray(routeGroups) ? routeGroups : []).find(item => item?.id === groupId && item.enabled === true)
  const member = group?.models?.find(item => item?.enabled === true && item.id?.slice(item.id.indexOf('/') + 1) === suffix)
  const channel = (Array.isArray(channels) ? channels : []).find(item => item?.id === member?.channelId && item.enabled === true)
  const model = channel?.models?.find(item => item?.id === suffix && channel.selected?.includes(suffix))
  return group && member && channel && model
    ? { ok: true, channel, model, alias: false, canonicalId: `${channel.id}/${suffix}`, requestedId, groupId }
    : null
}

function capability(model, required) {
  if (!required) return 'ok'
  const caps = model?.capabilities && typeof model.capabilities === 'object' ? model.capabilities : {}
  if (required === 'vision') {
    if (model?.supports_vision === true || model?.supportsImages === true || caps.vision === true || model?.input?.includes?.('image')) return 'ok'
    if (model?.supports_vision === false || model?.supportsImages === false || caps.vision === false) return 'no'
    return 'unknown'
  }
  if (required === 'reasoning') {
    const efforts = model?.reasoningEfforts
    if (efforts && typeof efforts === 'object' && Object.keys(efforts).length) return 'ok'
    if (model?.reasoning === true || caps.reasoning === true) return 'ok'
    if (model?.reasoning === false || caps.reasoning === false) return 'no'
    return 'unknown'
  }
  if (required === 'tools') {
    if (model?.supports_tool_calls === true || model?.tools === true || caps.tools === true) return 'ok'
    if (model?.supports_tool_calls === false || model?.tools === false || caps.tools === false) return 'no'
    return 'unknown'
  }
  return 'unknown'
}

function savedModels() {
  try {
    const value = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]')
    if (!Array.isArray(value)) return []
    return [...new Set(value.filter(item => typeof item === 'string' && item.length > 0 && item.length <= 192))].slice(0, MAX_CONTRACTS)
  } catch { return [] }
}

export function mountRoutes(root, api) {
  if (!root || typeof api?.getState !== 'function') throw new TypeError('mountRoutes(root, api) requires api.getState')

  const cleanups = []
  const listen = (target, type, handler) => {
    target.addEventListener(type, handler)
    cleanups.push(() => target.removeEventListener(type, handler))
  }
  const t = key => {
    const words = WORDS[api.lang?.() === 'en' ? 'en' : 'zh']
    return typeof words[key] === 'function' ? words[key] : words[key]
  }
  let state = api.getState() || { channels: [], keys: [] }
  let contracts = savedModels()
  let destroyed = false

  root.replaceChildren()
  const heading = element('div', 'route-sim-row')
  const title = element('strong', '', t('title'))
  const safety = element('span', 'badge accent', t('local'))
  heading.append(title, safety)

  const controls = element('div', 'route-sim-row')
  const keySelect = document.createElement('select')
  keySelect.className = 'select'
  keySelect.setAttribute('aria-label', t('key'))
  const modelInput = document.createElement('input')
  modelInput.className = 'input mono'
  modelInput.type = 'search'
  modelInput.maxLength = 192
  modelInput.autocomplete = 'off'
  modelInput.spellcheck = false
  modelInput.setAttribute('aria-label', t('model'))
  modelInput.placeholder = t('modelPlaceholder')
  modelInput.style.flex = '1 1 230px'
  const capabilitySelect = document.createElement('select')
  capabilitySelect.className = 'select'
  capabilitySelect.setAttribute('aria-label', t('capability'))
  const capabilityOptions = [
    ['', t('any')], ['reasoning', t('reasoning')], ['tools', t('tools')], ['vision', t('vision')],
  ]
  for (const [value, label] of capabilityOptions) {
    const option = element('option', '', label)
    option.value = value
    capabilitySelect.append(option)
  }
  const saveButton = actionButton(t('save'))
  const inspectButton = actionButton(t('runAll'))
  controls.append(keySelect, modelInput, capabilitySelect, saveButton, inspectButton)

  const hint = element('p', 'hint', t('modelHint'))
  const quick = element('div', 'pg-starters')
  const quickLabel = element('span', 'muted', t('quick'))
  quick.append(quickLabel)
  const output = element('div', 'route-sim-out', t('resultHint'))
  const healthNote = element('p', 'hint', t('health'))
  const contractsHead = element('strong', '', t('contracts'))
  const contractList = element('div', 'contract-list')
  root.append(heading, controls, hint, quick, output, healthNote, contractsHead, contractList)

  function keyRows() {
    return Array.isArray(state?.keys) ? state.keys.filter(row => row && typeof row.id === 'string') : []
  }

  function renderKeys() {
    const previous = keySelect.value
    keySelect.replaceChildren()
    const none = element('option', '', t('noKey'))
    none.value = ''
    keySelect.append(none)
    for (const key of keyRows()) {
      // The view may include safe key metadata, but never access or render hash/token fields.
      const option = element('option', '', `${asText(key.name || key.id)}${key.enabled ? '' : ' · disabled'}`)
      option.value = key.id
      keySelect.append(option)
    }
    keySelect.value = keyRows().some(row => row.id === previous) ? previous : ''
  }

  function selectableIds() {
    const values = []
    const aliasesEnabled = state?.preferences?.aliasesEnabled !== false
    const channels = Array.isArray(state?.channels) ? state.channels : []
    for (const channel of channels) {
      if (!channel?.enabled || !Array.isArray(channel.models) || !Array.isArray(channel.selected)) continue
      for (const model of channel.models) {
        if (!model?.id || !channel.selected.includes(model.id)) continue
        const canonical = `${channel.prefix || channel.id}/${model.id}`
        values.push(canonical)
        if (aliasesEnabled) for (const [source, alias] of entriesOfAliases(channel)) {
          if (source === model.id && alias) values.push(`${channel.prefix || channel.id}/${alias}`)
        }
      }
    }
    for (const group of Array.isArray(state?.routeGroups) ? state.routeGroups : []) {
      if (group?.enabled !== true) continue
      for (const member of Array.isArray(group.models) ? group.models : []) {
        if (member?.enabled === true && channels.some(channel => channel?.id === member.channelId && channel.enabled === true && channel.selected?.includes(member.id?.slice(member.channelId.length + 1))))
          values.push(`${group.id}/${member.id.slice(member.id.indexOf('/') + 1)}`)
      }
    }
    return [...new Set(values)].slice(0, 12)
  }

  function evaluate(rawModel = modelInput.value, keyId = keySelect.value, cap = capabilitySelect.value) {
    const modelId = typeof rawModel === 'string' ? rawModel.trim() : ''
    if (!modelId) return { ok: false, waiting: true, lines: [t('choose')] }
    const aliasesEnabled = state?.preferences?.aliasesEnabled !== false
    let resolved = resolveLocalModel(Array.isArray(state?.channels) ? state.channels : [], modelId, aliasesEnabled)
    if (!resolved.ok && /^g[a-f0-9]{12}\//.test(modelId)) {
      resolved = resolveRouteGroupPreview(state?.channels, state?.routeGroups, modelId) || resolved
    }
    const lines = []
    let ok = resolved.ok
    if (!resolved.ok) {
      lines.push(t(resolved.reason))
      if (resolved.channel) lines.push(`${t('channel')}: ${asText(resolved.channel.name || resolved.channel.id)}`)
      return { ok: false, lines, resolved }
    }

    lines.push(`${t('channel')}: ${asText(resolved.channel.name || resolved.channel.id)}`)
    if (resolved.channel.fallbackId) {
      const fallback = (Array.isArray(state?.channels) ? state.channels : []).find(row => row?.id === resolved.channel.fallbackId)
      if (fallback) lines.push(`${t('fallback')} ${asText(fallback.name || fallback.id)} · ${t('fallbackNote')}`)
    }
    if (resolved.alias) lines.push(`${t('alias')}: ${resolved.requestedId} → ${resolved.canonicalId}`)
    else lines.push(`${t('canonical')}: ${resolved.canonicalId}`)

    if (keyId) {
      const key = keyRows().find(row => row.id === keyId)
      if (!key) { ok = false; lines.push(t('unknownKey')) }
      else if (!key.enabled) { ok = false; lines.push(t('disabledKey')) }
      else if (!keyAllowsResolvedModel(key, resolved)) { ok = false; lines.push(t('scope')) }
      else if (key.modelScopeSet !== true && (!Array.isArray(key.models) || !key.models.length)) lines.push(t('noKeyScope'))
      else lines.push(t('scopeOK'))
    }

    let capResult = 'ok'
    if (cap && CAPABILITIES.has(cap)) {
      capResult = capability(resolved.model, cap)
      if (capResult === 'no') { ok = false; lines.push(t('capNo')) }
      else if (capResult === 'unknown') lines.push(t('capUnknown'))
    }
    return { ok, lines, resolved, capResult }
  }

  function renderOutput(result = evaluate()) {
    output.replaceChildren()
    if (result.waiting) {
      output.append(element('span', 'muted', t('resultHint')))
      return
    }
    const uncertain = result.ok && result.capResult === 'unknown'
    output.append(element('span', `badge ${result.ok ? uncertain ? 'warn' : 'ok' : 'bad'}`,
      result.ok ? uncertain ? t('unknown') : t('pass') : t('fail')))
    const details = element('div', 'wb-route-result-details')
    for (const line of result.lines) details.append(element('div', '', line))
    output.append(details)
  }

  function renderQuick() {
    for (const child of [...quick.children].slice(1)) child.remove()
    const ids = selectableIds()
    if (!ids.length) {
      quick.append(element('span', 'muted', api.lang?.() === 'en' ? 'No enabled selected models' : '暂无启用且已选模型'))
      return
    }
    for (const id of ids) {
      const chip = actionButton(id, 'pg-chip mono')
      chip.dataset.model = id
      quick.append(chip)
    }
  }

  function persistContracts() {
    contracts = [...new Set(contracts.filter(value => typeof value === 'string' && value.length > 0))].slice(0, MAX_CONTRACTS)
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(contracts)) } catch {}
  }

  function renderContracts() {
    contractList.replaceChildren()
    if (!contracts.length) {
      contractList.hidden = true
      contractList.append(element('div', 'empty', t('empty')))
      return
    }
    contractList.hidden = false
    for (const modelId of contracts) {
      const result = evaluate(modelId, keySelect.value, capabilitySelect.value)
      const row = element('div', 'contract-row')
      const detail = element('div', 'wb-contract-summary')
      detail.append(
        element('span', `badge ${result.ok ? result.capResult === 'unknown' ? 'warn' : 'ok' : 'bad'}`,
          result.ok ? result.capResult === 'unknown' ? t('unknown') : 'PASS' : 'FAIL'),
        element('b', 'mono', modelId),
      )
      const rowActions = element('div', 'route-sim-row')
      const load = actionButton(api.lang?.() === 'en' ? 'Load' : '载入')
      load.dataset.routeAction = 'load'
      load.dataset.model = modelId
      const remove = actionButton(t('remove'), 'btn sm danger')
      remove.dataset.routeAction = 'remove'
      remove.dataset.model = modelId
      rowActions.append(load, remove)
      row.append(detail, rowActions)
      contractList.append(row)
    }
  }

  function rerender() {
    if (destroyed) return
    renderKeys()
    renderQuick()
    renderOutput()
    renderContracts()
  }

  listen(modelInput, 'input', () => renderOutput())
  listen(keySelect, 'change', () => { renderOutput(); renderContracts() })
  listen(capabilitySelect, 'change', () => { renderOutput(); renderContracts() })
  listen(quick, 'click', event => {
    const chip = event.target.closest?.('button[data-model]')
    if (!chip || !quick.contains(chip)) return
    modelInput.value = chip.dataset.model || ''
    renderOutput()
  })
  listen(contractList, 'click', event => {
    const button = event.target.closest?.('button[data-route-action]')
    if (!button || !contractList.contains(button)) return
    const modelId = button.dataset.model || ''
    if (button.dataset.routeAction === 'load') {
      modelInput.value = modelId
      renderOutput()
      return
    }
    if (button.dataset.routeAction === 'remove') {
      contracts = contracts.filter(value => value !== modelId)
      persistContracts()
      renderContracts()
      api.toast?.(t('removed'))
    }
  })
  listen(saveButton, 'click', () => {
    const modelId = modelInput.value.trim()
    if (!modelId) { api.toast?.(t('choose'), true); return }
    // Deliberately persist model IDs only: no key ID/name, token, alias map, or capability.
    contracts = [modelId, ...contracts.filter(value => value !== modelId)].slice(0, MAX_CONTRACTS)
    persistContracts()
    renderContracts()
    api.toast?.(t('saved'))
  })
  listen(inspectButton, 'click', () => {
    renderContracts()
    api.toast?.(t('inspected')(contracts.length))
  })

  rerender()
  return {
    update(next) {
      if (next && typeof next === 'object') state = next
      rerender()
    },
    destroy() {
      if (destroyed) return
      destroyed = true
      for (const cleanup of cleanups.splice(0)) cleanup()
      root.replaceChildren()
    },
  }
}
