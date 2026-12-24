const WORDS = {
  zh: { title: '路由组与故障策略', note: '仅管理已授权渠道；预览不发送上游请求。', create: '新建路由组', name: '组名称', strategy: '调度策略', primary: '主路由', round_robin: '轮询', least_busy: '最少活动', weighted: '加权', priority: '优先级', weight: '权重', sticky: '粘性路由', ttl: '粘性 TTL（秒）', retries: '最大重试次数', retryStatuses: '可重试 HTTP 状态', cooldown: '普通故障冷却（秒）', cooldownHint: '普通成员失败使用此冷却；达到阈值后由熔断冷却接管。', threshold: '熔断失败阈值', circuitCooldown: '熔断触发后冷却（秒）', concurrency: '成员并发上限（0=全局限制）', initialBackoff: '初始退避（毫秒）', maxBackoff: '最大退避（毫秒）', retryHint: '流式请求仅限首字节前重试；网络错误须运行时标记可重试，HTTP 按上方勾选。全部 4xx（含 401/402/403/404/429）、无效错误及输出后错误不重试。Retry-After 是最低等待；无效或超出预算则不再尝试。', members: '模型与成员参数（权重/优先级参与组内调度）', groupSelectorNote: '当前网关调用指定路由组；组级权重/优先级暂不参与组间选择。', save: '保存路由组', remove: '删除', toggle: '启用/停用', preview: '本地候选预览', none: '暂无路由组', noModels: '请先在渠道管理中选择已授权模型。', confirm: '删除此路由组？', reset: '恢复本组', resetConfirm: '仅清除此组的非 429 故障、游标和粘性状态，不影响活动请求或上游 Retry-After。继续？', retryConfirm: '重试可能在上游重放请求内容并产生额外费用。确认启用？', health: '健康状态只显示当前组的运行时数据；未知状态不会推断为健康。', healthy: '健康', degraded: '降级', down: '离线', cooldownState: '冷却中', circuitOpen: '熔断', unknown: '未知', copied: '已复制', copy: '复制', modelIds: '可调用模型', saved: '路由组已保存', invalid: '请检查名称、权重和重试设置。' },
  en: { title: 'Routing groups & failure policy', note: 'Manage authorized channels only; preview sends no upstream request.', create: 'New routing group', name: 'Group name', strategy: 'Scheduling', primary: 'Primary', round_robin: 'Round robin', least_busy: 'Least busy', weighted: 'Weighted', priority: 'Priority', weight: 'Weight', sticky: 'Sticky routing', ttl: 'Sticky TTL (seconds)', retries: 'Maximum retries', retryStatuses: 'Retryable HTTP status', cooldown: 'Ordinary failure cooldown (seconds)', cooldownHint: 'Used for ordinary member failures; the circuit cooldown applies after its threshold opens.', threshold: 'Circuit failure threshold', circuitCooldown: 'Cooldown after circuit opens (seconds)', concurrency: 'Member concurrency limit (0=global cap)', initialBackoff: 'Initial backoff (ms)', maxBackoff: 'Maximum backoff (ms)', retryHint: 'Streaming requests retry only before the first byte; network errors require runtime retryable marking, and HTTP statuses follow the boxes above. All 4xx (including 401/402/403/404/429), invalid errors, and post-output failures do not retry. Retry-After is a minimum wait; invalid or over-budget values stop retries.', members: 'Models & member settings (weight/priority affect selection within this group)', groupSelectorNote: 'The gateway call names a route group; group-level weight/priority do not select between groups.', save: 'Save routing group', remove: 'Delete', toggle: 'Enable/disable', preview: 'Local candidate preview', none: 'No routing groups', noModels: 'Select authorized models in Channels first.', confirm: 'Delete this routing group?', reset: 'Recover this group', resetConfirm: 'This clears only this group’s non-429 failures, cursors, and sticky state; active requests and upstream Retry-After are not changed. Continue?', retryConfirm: 'Retries may replay request content upstream and incur additional charges. Enable?', health: 'Health shows runtime data for this group only; unknown is never inferred healthy.', healthy: 'Healthy', degraded: 'Degraded', down: 'Down', cooldownState: 'Cooling down', circuitOpen: 'Circuit open', unknown: 'Unknown', copied: 'Copied', copy: 'Copy', modelIds: 'Callable models', saved: 'Routing group saved', invalid: 'Check the name, weights, and retry settings.' },
}
const el = (tag, cls = '', value = null) => { const n = document.createElement(tag); if (cls) n.className = cls; if (value != null) n.textContent = String(value); return n }
const button = (label, cls = 'btn sm') => { const n = el('button', cls, label); n.type = 'button'; return n }
const clamp = (v, min, max) => Math.max(min, Math.min(max, Number(v) || 0))

export function buildGroupPayload(draft = {}, values = {}, candidates = []) {
  const available = new Map(candidates.map(row => [row.id, row]))
  const source = Array.isArray(values.models) ? values.models : []
  const members = source.filter(member => member.enabled === true && available.has(member.id)).map(member => {
    const channelId = available.get(member.id).channelId
    return { id: member.id, channelId, enabled: true, weight: clamp(member.weight ?? 1, 1, 100000), priority: clamp(member.priority ?? 0, 0, 100000), concurrencyLimit: clamp(member.concurrencyLimit ?? 0, 0, 4) }
  })
  const initialBackoffMs = clamp(values.initialBackoffMs ?? draft.failure?.initialBackoffMs ?? 0, 0, 30000)
  const maxBackoffMs = Math.max(initialBackoffMs, clamp(values.maxBackoffMs ?? draft.failure?.maxBackoffMs ?? initialBackoffMs, initialBackoffMs, 30000))
  const payload = {
    ...(typeof draft.id === 'string' && draft.id ? { id: draft.id } : {}),
    name: String(values.name ?? draft.name ?? '').trim().slice(0, 36),
    enabled: draft.enabled !== false,
    mode: values.mode || draft.mode || 'primary',
    priority: clamp(values.priority ?? draft.priority ?? 0, 0, 100000),
    weight: clamp(values.weight ?? draft.weight ?? 1, 1, 100000),
    sticky: { enabled: values.stickyEnabled ?? draft.sticky?.enabled ?? false, ttlMs: clamp(values.ttlMs ?? draft.sticky?.ttlMs ?? 0, 0, 86400000) },
    models: members,
    failure: { maxRetries: clamp(values.maxRetries ?? draft.failure?.maxRetries ?? 0, 0, 3), cooldownMs: clamp(values.cooldownMs ?? draft.failure?.cooldownMs ?? 0, 0, 3600000), initialBackoffMs, maxBackoffMs,
      ...(Array.isArray(values.retryStatuses) ? { retryStatuses: [...new Set(values.retryStatuses.filter(code => [502, 503, 504].includes(code)))].sort() } : Array.isArray(draft.failure?.retryStatuses) ? { retryStatuses: [...new Set(draft.failure.retryStatuses.filter(code => [502, 503, 504].includes(code)))].sort() } : {}) },
    circuit: { failureThreshold: clamp(values.failureThreshold ?? draft.circuit?.failureThreshold ?? 5, 1, 100), cooldownMs: clamp(values.circuitCooldownMs ?? draft.circuit?.cooldownMs ?? 60000, 0, 3600000) },
  }
  const budget = values.budget ?? draft.budget
  if (budget && (Number(budget.maxRequests) > 0 || Number(budget.maxTokens) > 0)) payload.budget = {
    ...(Number(budget.maxRequests) > 0 ? { maxRequests: Number(budget.maxRequests) } : {}),
    ...(Number(budget.maxTokens) > 0 ? { maxTokens: Number(budget.maxTokens) } : {}),
  }
  return payload
}

export function publishedRouteGroupModels(state = {}) {
  const rows = []; const seen = new Set()
  const channels = Array.isArray(state?.channels) ? state.channels : []
  for (const group of Array.isArray(state?.routeGroups) ? state.routeGroups : []) {
    if (group?.enabled !== true || typeof group.id !== 'string' || !group.id) continue
    for (const member of Array.isArray(group.models) ? group.models : []) {
      if (member?.enabled !== true || typeof member.channelId !== 'string') continue
      const channel = channels.find(item => item?.id === member.channelId && item.enabled === true)
      if (!channel || !Array.isArray(channel.selected)) continue
      const modelId = typeof member.modelId === 'string' && member.modelId ? member.modelId : (typeof member.id === 'string' && member.id.startsWith(`${member.channelId}/`) ? member.id.slice(member.channelId.length + 1) : '')
      if (!modelId || !channel.selected.includes(modelId)) continue
      const id = `${group.id}/${modelId}`
      if (!seen.has(id)) { seen.add(id); rows.push({ id, channel: group.name || group.id, model: id, target: member.id }) }
    }
  }
  return rows
}

export function mount(root, api) {
  if (!root || typeof api?.run !== 'function') throw new TypeError('mount(root, api) requires api.run')
  const ui = { state: api.getState?.() || {}, draft: null, dirty: false, id: '' }
  const t = key => WORDS[api.lang?.() === 'en' ? 'en' : 'zh'][key]
  const head = el('div', 'wb-route-admin-head')
  const intro = el('div'); intro.append(el('h3', '', t('title')), el('p', 'hint', t('note')))
  const add = button(t('create'), 'btn primary'); head.append(intro, add)
  const list = el('div', 'wb-route-admin-list'); const form = el('form', 'wb-route-admin-form'); form.hidden = true
  const health = el('p', 'hint wb-route-health', t('health')); health.setAttribute('role', 'status')
  root.replaceChildren(head, list, form, health)
  const groups = () => Array.isArray(ui.state?.routeGroups) ? ui.state.routeGroups : []
  const groupHealth = group => {
    const rows = (ui.state?.scheduler?.channels || []).filter(row => row.group === group.id)
    const states = rows.map(row => row.health?.state || 'unknown')
    const order = ['down', 'circuit-open', 'cooldown', 'degraded', 'healthy', 'unknown']
    return order.find(state => states.includes(state)) || 'unknown'
  }
  const field = (label, control) => { const wrap = el('label', 'field wb-route-field'); wrap.append(el('span', 'wb-field-label', label), control); return wrap }
  const input = (type, value, min, max) => { const n = document.createElement('input'); n.className = 'input'; n.type = type; n.value = value ?? ''; if (min != null) n.min = String(min); if (max != null) n.max = String(max); return n }
  const select = options => { const n = document.createElement('select'); n.className = 'select'; for (const [v, label] of options) { const o = el('option', '', label); o.value = v; n.append(o) }; return n }
  const models = () => { const rows = []; for (const c of ui.state?.channels || []) if (c?.enabled && Array.isArray(c.selected)) for (const id of c.selected) if ((c.models || []).some(m => m?.id === id)) rows.push({ id: `${c.id}/${id}`, channelId: c.id }); return rows }
  function renderList() {
    list.replaceChildren()
    if (!groups().length) { list.append(el('div', 'empty', t('none'))); return }
    for (const g of groups()) {
      const row = el('article', 'wb-route-admin-row'); const info = el('div', 'wb-route-admin-info')
      const healthState = groupHealth(g)
      const healthLabels = { healthy: t('healthy'), degraded: t('degraded'), down: t('down'), cooldown: t('cooldownState'), 'circuit-open': t('circuitOpen'), unknown: t('unknown') }
      info.append(el('strong', 'wb-route-name', g.name || g.id), el('span', 'muted mono', `${g.mode || 'primary'} · ${g.enabled ? 'on' : 'off'}`), el('span', `badge ${healthState === 'healthy' ? 'ok' : healthState === 'degraded' || healthState === 'cooldown' ? 'warn' : healthState === 'down' || healthState === 'circuit-open' ? 'bad' : ''}`, healthLabels[healthState] || t('unknown')))
      const callable = publishedRouteGroupModels(ui.state).filter(item => item.id.startsWith(`${g.id}/`)).map(item => item.id)
      if (callable.length) {
        info.append(el('span', 'muted', t('modelIds')))
        const modelRows = el('div', 'wb-route-callable-list')
        for (const id of callable) {
          const item = el('div', 'wb-route-callable')
          item.append(el('code', 'mono wb-route-name', id))
          const copy = button(t('copy'))
          copy.addEventListener('click', async () => { try { await navigator.clipboard.writeText(id); api.toast?.(t('copied')) } catch { api.toast?.(id) } })
          item.append(copy); modelRows.append(item)
        }
        info.append(modelRows)
      }
      const actions = el('div', 'wb-route-admin-actions')
      const edit = button(api.lang?.() === 'en' ? 'Edit' : '编辑'); edit.addEventListener('click', () => open(g))
      const toggle = button(t('toggle')); toggle.addEventListener('click', async () => { toggle.disabled = true; try { const r = await api.run('group-toggle', { id: g.id, enabled: !g.enabled }); if (r?.state) update(r.state) } finally { toggle.disabled = false } })
      const reset = button(t('reset')); reset.addEventListener('click', async () => { if (!globalThis.confirm?.(t('resetConfirm'))) return; reset.disabled = true; try { const r = await api.run('group-reset', { id: g.id }); if (r?.state) update(r.state) } finally { reset.disabled = false } })
      const remove = button(t('remove'), 'btn sm danger'); remove.addEventListener('click', async () => { if (!globalThis.confirm?.(t('confirm'))) return; remove.disabled = true; try { const r = await api.run('group-remove', { id: g.id, confirm: true }); if (r?.state) update(r.state) } finally { remove.disabled = false } })
      actions.append(edit, toggle, reset, remove); row.append(info, actions); list.append(row)
    }
  }
  function open(group) { ui.id = group?.id || ''; ui.draft = group ? structuredClone(group) : { name: '', enabled: true, mode: 'primary', priority: 0, weight: 1, sticky: { enabled: false, ttlMs: 300000 }, models: [], failure: { maxRetries: 0, cooldownMs: 0, initialBackoffMs: 0, maxBackoffMs: 0 }, circuit: { failureThreshold: 5, cooldownMs: 60000 } }; ui.dirty = false; renderForm() }
  function renderForm() {
    form.replaceChildren(); form.hidden = !ui.draft; if (!ui.draft) return
    const d = ui.draft; const name = input('text', d.name || ''); name.maxLength = 36; name.required = true
    const strategy = select(['primary', 'round_robin', 'least_busy', 'weighted', 'priority'].map(v => [v, t(v)])); strategy.value = ['primary', 'round_robin', 'least_busy', 'weighted', 'priority'].includes(d.mode) ? d.mode : 'primary'
    const priority = input('number', d.priority ?? 0, 0, 100000); const weight = input('number', d.weight ?? 1, 1, 100000)
    const sticky = document.createElement('input'); sticky.type = 'checkbox'; sticky.checked = d.sticky?.enabled === true
    const ttl = input('number', Math.round((d.sticky?.ttlMs ?? 300000) / 1000), 0, 86400)
    const retries = input('number', d.failure?.maxRetries ?? 0, 0, 3); const cooldown = input('number', Math.round((d.failure?.cooldownMs || 0) / 1000), 0, 3600)
    const retryStatuses = Array.isArray(d.failure?.retryStatuses) ? d.failure.retryStatuses : [502, 503, 504]
    const retryStatusBox = el('fieldset', 'wb-route-retry-statuses'); retryStatusBox.append(el('legend', '', t('retryStatuses')))
    const retryStatusInputs = [502, 503, 504].map(code => { const label = el('label', 'wb-route-check'); const check = document.createElement('input'); check.type = 'checkbox'; check.value = String(code); check.checked = retryStatuses.includes(code); label.append(check, el('span', '', String(code))); check.addEventListener('change', () => { ui.dirty = true }); retryStatusBox.append(label); return check })
    const initialBackoff = input('number', d.failure?.initialBackoffMs ?? 0, 0, 30000); const maxBackoff = input('number', d.failure?.maxBackoffMs ?? d.failure?.initialBackoffMs ?? 0, 0, 30000)
    const c = d.circuit || d.failure?.circuit || {}; const threshold = input('number', c.failureThreshold ?? 5, 1, 100); const circuitCooldown = input('number', Math.round((c.cooldownMs ?? 60000) / 1000), 0, 3600)
    const selected = new Map((Array.isArray(d.models) ? d.models : []).map(m => [m.id, m])); const modelBox = el('fieldset', 'wb-route-models'); modelBox.append(el('legend', '', t('models')))
    if (!models().length) modelBox.append(el('p', 'muted', t('noModels')))
    for (const m of models()) {
      const old = selected.get(m.id) || { id: m.id, channelId: m.channelId, enabled: false, weight: 1, priority: 0 }
      const check = document.createElement('input'); check.type = 'checkbox'; check.checked = Boolean(old.enabled)
      const label = el('label', 'wb-route-model-label'); label.append(check, el('span', 'mono wb-route-name', m.id))
      const mw = input('number', old.weight ?? 1, 1, 100000); mw.setAttribute('aria-label', t('weight'))
      const mp = input('number', old.priority ?? 0, 0, 100000); mp.setAttribute('aria-label', t('priority'))
      const concurrency = input('number', old.concurrencyLimit ?? 0, 0, 4); concurrency.setAttribute('aria-label', t('concurrency'))
      const change = () => { selected.set(m.id, { id: m.id, channelId: m.channelId, enabled: check.checked, weight: clamp(mw.value, 1, 100000), priority: clamp(mp.value, 0, 100000), concurrencyLimit: clamp(concurrency.value, 0, 4) }); ui.dirty = true }
      check.addEventListener('change', change); mw.addEventListener('input', change); mp.addEventListener('input', change); concurrency.addEventListener('input', change)
      const numberFields = el('div', 'wb-route-member-numbers')
      numberFields.append(field(t('weight'), mw), field(t('priority'), mp), field(t('concurrency'), concurrency))
      const row = el('div', 'wb-route-model-row'); row.append(label, numberFields); modelBox.append(row)
    }
    const stickyLabel = el('label', 'wb-route-check'); stickyLabel.append(sticky, el('span', '', t('sticky')))
    const actions = el('div', 'wb-route-admin-actions'); const preview = button(t('preview'))
    preview.addEventListener('click', () => { const enabled = [...selected.values()].filter(m => m.enabled); health.textContent = enabled.length ? `${strategy.value} · ${enabled.map(m => `${d.id ? `${d.id}/${String(m.id).split('/').slice(1).join('/')}` : m.id} (p${m.priority ?? 0}, w${m.weight ?? 1})`).join(' → ')} · ${t('health')}` : t('noModels') })
    const cancel = button(api.lang?.() === 'en' ? 'Cancel' : '取消'); cancel.addEventListener('click', () => { ui.draft = null; ui.dirty = false; renderForm() })
    const save = button(t('save'), 'btn primary'); save.type = 'submit'; actions.append(preview, cancel, save)
    const retryNote = el('p', 'hint wb-route-health', t('retryHint'))
    const cooldownNote = el('p', 'hint wb-route-health', t('cooldownHint'))
    form.append(field(t('name'), name), field(t('strategy'), strategy), el('p', 'hint wb-route-health', t('groupSelectorNote')), stickyLabel, field(t('ttl'), ttl), field(t('retries'), retries), retryStatusBox, field(t('cooldown'), cooldown), cooldownNote, field(t('initialBackoff'), initialBackoff), field(t('maxBackoff'), maxBackoff), retryNote, field(t('threshold'), threshold), field(t('circuitCooldown'), circuitCooldown), modelBox, actions)
    for (const control of [name, strategy, priority, weight, sticky, ttl, retries, cooldown, initialBackoff, maxBackoff, threshold, circuitCooldown]) control.addEventListener('input', () => { ui.dirty = true })
    form.onsubmit = async event => { event.preventDefault(); if (!name.value.trim() || Number(weight.value) < 1) return api.toast?.(t('invalid'), true)
      const maxRetries = clamp(retries.value, 0, 3)
      if (maxRetries > 0 && Number(d.failure?.maxRetries || 0) === 0 && !globalThis.confirm?.(t('retryConfirm'))) return
      const next = buildGroupPayload(d, { name: name.value, mode: strategy.value, priority: priority.value, weight: weight.value, stickyEnabled: sticky.checked, ttlMs: clamp(ttl.value, 0, 86400) * 1000, maxRetries, retryStatuses: retryStatusInputs.map(check => Number(check.value)).filter((_, index) => retryStatusInputs[index].checked), cooldownMs: clamp(cooldown.value, 0, 3600) * 1000, initialBackoffMs: initialBackoff.value, maxBackoffMs: maxBackoff.value, failureThreshold: threshold.value, circuitCooldownMs: clamp(circuitCooldown.value, 0, 3600) * 1000, models: [...selected.values()], budget: d.budget }, models())
      save.disabled = true; try { const r = await api.run('group-save', { group: next }); if (r?.ok && r?.state) { ui.draft = null; ui.dirty = false; update(r.state); api.toast?.(t('saved')) } } finally { save.disabled = false }
    }
  }
  function update(next) { if (next && typeof next === 'object') ui.state = next; renderList(); if (ui.draft && !ui.dirty) { ui.draft = groups().find(g => g.id === ui.id) || ui.draft; renderForm() } }
  add.addEventListener('click', () => open(null)); update(ui.state)
  return { update, destroy() { root.replaceChildren() } }
}
