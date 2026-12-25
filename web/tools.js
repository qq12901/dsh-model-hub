import { publishedRouteGroupModels } from './routing.js'

const LABELS = {
  zh: { play:'流式对话测试台', logs:'请求记录', close:'关闭', model:'模型', modelA:'模型 A', modelB:'模型 B', single:'单模型对话', arena:'双模型 PK 对比', blind:'盲测模式（投票后揭榜）', json:'自动 JSON 校验', export:'导出战绩', voteA:'A 胜', voteB:'B 胜', tie:'平局', badVote:'均不合格', vote:'投票', playCost:'点击“发送测试”或按 Enter 发送；Shift+Enter 换行；可能产生费用。', arenaCost:'点击“发送测试”或按 Enter 发送；Shift+Enter 换行；双路并行可能产生双倍费用。', noModels:'暂无可测试模型，请先启用渠道并选中模型。', prompt:'输入测试内容，回车发送；Shift+Enter 换行', send:'发送测试', stop:'停止生成', clear:'清空', empty:'选好模型后发送消息即可实时流式测试；支持多轮上下文与随时打断。', noLogs:'暂无请求记录。新渠道尚未产生请求时，这里保持空白。', time:'时间', channel:'渠道', tokens:'Token', duration:'耗时', ok:'成功', fail:'失败', unknown:'未知', noPrompt:'请输入测试内容。', noModel:'请选择已启用且已选中的模型。', contextLimit:'上下文已达上限，请清空对话后重试。', modelChanged:'模型已更换，旧对话已清空。', http:'网关请求失败', failed:'请求失败，请检查渠道状态后重试。', stopped:'已停止生成', jsonValid:'JSON 有效', jsonInvalid:'JSON 无效', chooseVote:'请投票后查看模型映射。', noExport:'暂无可导出的盲测结果。', custom:'或输入已发布的完整模型 ID / 别名', filter:'筛选日志…', pause:'暂停刷新', resume:'恢复刷新', copy:'复制', latency:'首字延迟', total:'总耗时' },
  en: { play:'Streaming Playground', logs:'Recent requests', close:'Close', model:'Model', modelA:'Model A', modelB:'Model B', single:'Single-model chat', arena:'Two-model comparison', blind:'Blind mode (reveal after vote)', json:'Validate JSON', export:'Export results', voteA:'A wins', voteB:'B wins', tie:'Tie', badVote:'Neither acceptable', vote:'Vote', playCost:'Click Send test or press Enter to send; Shift+Enter inserts a new line; charges may apply.', arenaCost:'Click Send test or press Enter to send; Shift+Enter inserts a new line; parallel requests may incur double charges.', noModels:'No testable models. Enable a channel and select its models first.', prompt:'Type a test message. Enter to send; Shift+Enter for a new line', send:'Send test', stop:'Stop generation', clear:'Clear', empty:'Choose a model and send a message to test streaming. Multi-turn context and cancellation are supported.', noLogs:'No recent requests. This view stays empty until a channel has served a request.', time:'Time', channel:'Channel', tokens:'Tokens', duration:'Duration', ok:'Success', fail:'Failed', unknown:'Unknown', noPrompt:'Enter a test message.', noModel:'Choose enabled, selected models.', contextLimit:'Context limit reached. Clear this conversation and try again.', modelChanged:'Model changed; the previous conversation was cleared.', http:'Gateway request failed', failed:'Request failed. Check the channel and try again.', stopped:'Generation stopped', jsonValid:'Valid JSON', jsonInvalid:'Invalid JSON', chooseVote:'Vote to reveal the model mapping.', noExport:'No blind-test results to export.', custom:'Or enter published full model ID / alias', filter:'Filter events…', pause:'Pause refresh', resume:'Resume refresh', latency:'First text', total:'Total time' },
}
const QUICK = [
  ['你好，请用一句话回复当前模型连通正常。', '测连通'],
  ['用 15 行以内的 Python 写一个快速排序函数，并附简短注释。', '写 Python 快排'],
  ['用三句话通俗解释什么是反向代理网关。', '三句话科普'],
]
const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = String(text); return n }
const btn = (text, cls = 'btn sm') => { const n = el('button', cls, text); n.type = 'button'; return n }
const recent = state => Array.isArray(state?.recent) ? state.recent.slice(0, 40) : []
const fmtDate = value => { if (value == null || value === '') return '—'; const d = new Date(typeof value === 'number' ? value : String(value)); return Number.isNaN(d.getTime()) ? String(value) : d.toLocaleString() }
const sseText = value => typeof value === 'string' ? value : Array.isArray(value) ? value.map(p => typeof p === 'string' ? p : p?.type === 'text' && typeof p.text === 'string' ? p.text : '').join('') : ''
export const isSSEErrorEvent = event => Boolean(event?.error || event?.outcome === 'failed' || event?.type === 'error')

export function choices(state) {
  const result = []; const seen = new Set()
  const aliasesEnabled = state?.preferences?.aliasesEnabled !== false
  for (const channel of Array.isArray(state?.channels) ? state.channels : []) {
    if (typeof channel?.id !== 'string' || !channel.id || channel.enabled !== true || !Array.isArray(channel.selected)) continue
    const selected = new Set(channel.selected)
      for (const model of Array.isArray(channel.models) ? channel.models : []) {
       const original = typeof model === 'string' ? model : model?.id || model?.model || model?.name
      if (typeof original !== 'string' || !original || !selected.has(original)) continue
      const id = `${channel.id}/${original}`
      if (!seen.has(id)) { seen.add(id); result.push({ id, target: id, label: `${channel.name || channel.id} / ${original}` }) }
      const prefix = typeof channel.prefix === 'string' ? channel.prefix.trim() : ''
      if (prefix && prefix !== channel.id) {
        const publicId = `${prefix}/${original}`
        if (!seen.has(publicId)) { seen.add(publicId); result.push({ id: publicId, target: id, label: `${channel.name || channel.id} / ${publicId}` }) }
      }
      const alias = aliasesEnabled ? channel.aliases?.[original] : undefined
      if (typeof alias === 'string' && alias.trim()) {
        const aliasId = `${channel.id}/${alias.trim()}`
        if (!seen.has(aliasId)) { seen.add(aliasId); result.push({ id: aliasId, target: id, label: `${channel.name || channel.id} / ${alias.trim()} (${original})` }) }
        if (prefix && prefix !== channel.id) {
          const publicAliasId = `${prefix}/${alias.trim()}`
          if (!seen.has(publicAliasId)) { seen.add(publicAliasId); result.push({ id: publicAliasId, target: id, label: `${channel.name || channel.id} / ${publicAliasId} (${original})` }) }
        }
      }
    }
  }
  // Route groups publish virtual models (for example g.../raw) separately
  // from channel catalogs. Include only explicitly published entries.
  for (const row of publishedRouteGroupModels(state)) if (!seen.has(row.id)) {
    seen.add(row.id); result.push({ id: row.id, target: row.target, label: `${row.channel || row.id} / ${row.id}` })
  }
  return result
}

export function sameTarget(state, first, second) {
  const rows = choices(state)
  const a = rows.find(row => row.id === first)?.target
  const b = rows.find(row => row.id === second)?.target
  return Boolean(a && b && a === b)
}

export function resolveChoice(state, value) {
  const query = String(value ?? '').trim().toLowerCase()
  if (!query) return undefined
  return choices(state).find(row => row.id.toLowerCase() === query || row.label.toLowerCase() === query)
}

export function mount(root, api) {
  if (!root || typeof api?.play !== 'function') throw new TypeError('mount(root, api) requires api.play')
  let state = api.getState?.() || { channels: [], recent: [] }
  let messages = []; let controllers = []; let busy = false; let modelId = ''; let arenaModelA = ''; let arenaModelB = ''; let mode = 'single'; let arenaRecords = []; let destroyed = false
  const off = []
  const on = (target, type, fn) => { target.addEventListener(type, fn); off.push(() => target.removeEventListener(type, fn)) }
  const lang = () => api.lang?.() === 'en' ? 'en' : 'zh'
  const t = key => LABELS[lang()][key] || LABELS.zh[key] || key
  const makeMask = (id, width) => {
    const mask = el('div', 'modal-mask wb-tools-mask'); mask.id = id; mask.hidden = true
    const box = el('section', `modal wb-tools-modal ${width}`); box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true')
    mask.append(box); return { mask, box }
  }
  root.classList.add('wb-tools-root'); root.replaceChildren()
  const play = makeMask('wb-tools-play', 'wb-tools-play-box')
  const pHead = el('header', 'modal-hd wb-tools-head'); const pTitle = el('h3', '', t('play')); const pClose = btn('×'); pClose.setAttribute('aria-label', t('close')); pHead.append(pTitle, pClose)
  const pBody = el('div', 'modal-bd wb-tools-body')
  const modeBar = el('div', 'seg wb-tools-mode'); const singleMode = btn(t('single'), 'active'); const arenaMode = btn(t('arena'))
  modeBar.append(singleMode, arenaMode)
  const singlePane = el('div', 'wb-tools-single')
  const modelLabel = el('label', 'wb-tools-model-label', t('model')); const model = document.createElement('select'); model.className = 'select mono wb-tools-model'; modelLabel.append(model)
  const cost = el('p', 'hint wb-tools-cost', t('playCost')); const chat = el('div', 'pg-chat wb-tools-chat'); chat.setAttribute('aria-live', 'polite')
  singlePane.append(modelLabel, cost, chat)
  const arenaPane = el('div', 'wb-tools-arena'); arenaPane.hidden = true
  const arenaModels = el('div', 'wb-tools-arena-models')
  const arenaLabelA = el('label', 'wb-tools-model-label', t('modelA')); const selectA = document.createElement('select'); selectA.className = 'select mono wb-tools-model'; arenaLabelA.append(selectA)
  const arenaLabelB = el('label', 'wb-tools-model-label', t('modelB')); const selectB = document.createElement('select'); selectB.className = 'select mono wb-tools-model'; arenaLabelB.append(selectB)
  arenaModels.append(arenaLabelA, arenaLabelB)
  const arenaOptions = el('div', 'wb-tools-arena-options')
  const blind = document.createElement('input'); blind.type = 'checkbox'; const blindLabel = el('label', 'wb-tools-check', t('blind')); blindLabel.prepend(blind)
  const validateJSON = document.createElement('input'); validateJSON.type = 'checkbox'; const jsonLabel = el('label', 'wb-tools-check', t('json')); jsonLabel.prepend(validateJSON)
  arenaOptions.append(blindLabel, jsonLabel)
  const arenaCost = el('p', 'hint wb-tools-cost', t('arenaCost'))
  const arenaResults = el('div', 'wb-tools-arena-results'); arenaResults.hidden = true
  const resultA = el('article', 'wb-tools-arena-card'); const resultHeadA = el('div', 'wb-tools-arena-card-head', 'A'); const resultTextA = el('pre', 'wb-tools-arena-text')
  const resultB = el('article', 'wb-tools-arena-card'); const resultHeadB = el('div', 'wb-tools-arena-card-head', 'B'); const resultTextB = el('pre', 'wb-tools-arena-text')
  resultA.append(resultHeadA, resultTextA); resultB.append(resultHeadB, resultTextB); arenaResults.append(resultA, resultB)
  const voteBar = el('div', 'wb-tools-votes'); voteBar.hidden = true
  const voteHint = el('span', 'muted', t('chooseVote')); const voteA = btn(t('voteA'), 'btn sm'); const voteB = btn(t('voteB'), 'btn sm'); const voteTie = btn(t('tie'), 'btn sm')
  voteBar.append(voteHint, voteA, voteB, voteTie)
  const arenaActions = el('div', 'wb-tools-arena-actions'); const exportResults = btn(t('export')); exportResults.hidden = true; arenaActions.append(exportResults)
  arenaPane.append(arenaModels, arenaOptions, arenaCost, arenaResults, voteBar, arenaActions)
  const quick = el('div', 'pg-starters wb-tools-quick'); const quickLabel = el('span', 'muted', '快捷测试：'); quick.append(quickLabel)
  const quickData = [...QUICK, ['严格仅输出合法 JSON（不要 Markdown 代码块），字段包含 service、status、latency_ms_estimate（数字）、summary（中文一句话）：评估本地多账号 API 网关的高可用要点。', 'JSON 结构化评测']]
  const quickBtns = quickData.map(([prompt, label]) => { const b = btn(label, 'pg-chip'); on(b, 'click', () => { input.value = prompt; if (label.includes('JSON')) validateJSON.checked = true; input.focus() }); quick.append(b); return b })
  const composer = el('div', 'wb-tools-compose'); const input = document.createElement('textarea'); input.className = 'input wb-tools-input'; input.rows = 2; input.maxLength = 8192
  const actions = el('div', 'wb-tools-actions'); const clear = btn(t('clear')); const stop = btn(t('stop'), 'btn sm danger'); stop.hidden = true; const send = btn(t('send'), 'btn primary'); actions.append(clear, stop, send); composer.append(input, actions)
  const customModel = document.createElement('input'); customModel.className = 'input mono wb-tools-custom-model'; customModel.maxLength = 256
  singlePane.insertBefore(customModel, cost)
  pBody.append(modeBar, singlePane, arenaPane, quick, composer); play.box.append(pHead, pBody)

  const logs = makeMask('wb-tools-logs', 'wb-tools-logs-box')
  const lHead = el('header', 'modal-hd wb-tools-head'); const lTitle = el('h3', '', t('logs')); const lClose = btn('×'); lClose.setAttribute('aria-label', t('close')); lHead.append(lTitle, lClose)
  const logBody = el('div', 'modal-bd wb-tools-log-body'); const logTools = el('div', 'wb-tools-log-tools'); const logFilter = document.createElement('input'); logFilter.type = 'search'; logFilter.className = 'input'; const pauseRefresh = btn(t('pause')); logTools.append(logFilter, pauseRefresh); const logList = el('div', 'wb-tools-log-list'); logBody.append(logTools, logList); logs.box.append(lHead, logBody)
  root.append(play.mask, logs.mask)

  function renderChat() {
    chat.replaceChildren()
    if (!messages.length) { chat.append(el('div', 'muted wb-tools-empty', t('empty'))); return }
    for (const message of messages) chat.append(el('article', `pg-msg ${message.role === 'user' ? 'user' : 'bot'}`, message.content))
    chat.scrollTop = chat.scrollHeight
  }
  function switchSingleModel(next) {
    if (modelId === next) return
    const hadConversation = messages.length > 0
    modelId = next
    model.value = next
    if (hadConversation) {
      messages = []
      renderChat()
      api.toast?.(t('modelChanged'))
    }
  }
  function renderModels() {
    const rows = choices(state)
    customModel.placeholder = `${t('custom')} (${rows.length})`
    const fill = (select, old) => {
      select.replaceChildren()
      if (!rows.length) { const opt = el('option', '', t('noModels')); opt.disabled = true; opt.value = ''; select.append(opt); select.disabled = true; return '' }
      rows.forEach(row => { const opt = el('option', '', row.label); opt.value = row.id; select.append(opt) })
      const value = rows.some(row => row.id === old) ? old : rows[0].id
      select.value = value; select.disabled = false; return value
    }
    const nextModel = fill(model, modelId || model.value)
    switchSingleModel(nextModel)
    arenaModelA = fill(selectA, arenaModelA || selectA.value)
    arenaModelB = fill(selectB, arenaModelB || selectB.value || rows.find(row => row.id !== arenaModelA)?.id || arenaModelA)
    if (arenaModelA === arenaModelB) arenaModelB = rows.find(row => row.id !== arenaModelA)?.id || ''
    if (arenaModelB) selectB.value = arenaModelB
    else { selectB.value = ''; selectB.disabled = true }
    const hasPair = rows.length > 1 && arenaModelA && arenaModelB
    if (!hasPair) {
      const option = el('option', '', lang() === 'en' ? 'Add two enabled, selected models for comparison.' : '双模型对比需要两个已启用且已选中的不同模型。')
      option.disabled = true
      if (!rows.some(row => row.id === '')) selectB.prepend(option)
    }
  }
  function renderLogs() {
    logList.replaceChildren(); const rows = (Array.isArray(state?.events) ? state.events.slice(0, 200) : []).filter(row => !logFilter.value || `${row?.type || ''} ${row?.status || ''} ${row?.channelId || ''} ${row?.model || ''}`.toLowerCase().includes(logFilter.value.toLowerCase()))
    if (!rows.length) { logList.append(el('div', 'empty wb-tools-no-logs', t('noLogs'))); return }
    rows.forEach(row => {
      const item = el('article', 'wb-tools-log-row'); const head = el('div', 'wb-tools-log-head')
      const code = Number(row?.status); const ok = row?.status === 200 || row?.outcome === 'completed' || (!row?.error && code > 0 && code < 400)
      const status = ok ? t('ok') : row?.status != null || row?.error || row?.outcome === 'failed' ? `${t('fail')}${code ? ` ${code}` : ''}` : t('unknown')
      head.append(el('b', 'mono wb-tools-log-model', row?.model || '—'), el('span', `badge ${ok ? 'ok' : status === t('unknown') ? '' : 'bad'}`, status))
      const meta = el('div', 'wb-tools-log-meta'); meta.append(el('span', '', `${t('time')}: ${fmtDate(row?.at ?? row?.time ?? row?.iso)}`))
      if (row?.channelId) meta.append(el('span', '', `${t('channel')}: ${row.channelId}`))
      const tok = [row?.input, row?.output].filter(v => v != null).map(v => Number(v).toLocaleString()).join(' / ')
      if (tok) meta.append(el('span', '', `${t('tokens')}: ${tok}`))
      if (row?.ms != null) meta.append(el('span', '', `${t('duration')}: ${Number(row.ms).toLocaleString()} ms`))
      item.append(head, meta); logList.append(item)
    })
  }
  let arenaMapping = []
  let voted = false
  let lastVote = ''
  function abort() { controllers.forEach(item => item.controller.abort()) }
  function setBusy(next) {
    busy = next; send.disabled = next; stop.hidden = !next; model.disabled = next
    selectA.disabled = next || !arenaModelA; selectB.disabled = next || !arenaModelB
    singleMode.disabled = next; arenaMode.disabled = next
  }
  function setMode(next) {
    if (busy) return
    mode = next === 'arena' ? 'arena' : 'single'
    singlePane.hidden = mode !== 'single'; arenaPane.hidden = mode !== 'arena'
    singleMode.classList.toggle('active', mode === 'single'); arenaMode.classList.toggle('active', mode === 'arena')
    cost.textContent = t(mode === 'arena' ? 'arenaCost' : 'playCost')
  }
  function resetArenaResults() {
    arenaResults.hidden = true; voteBar.hidden = true; exportResults.hidden = true
    resultTextA.textContent = ''; resultTextB.textContent = ''; resultHeadA.textContent = 'A'; resultHeadB.textContent = 'B'
    delete resultTextA.dataset.jsonValid; delete resultTextB.dataset.jsonValid
    voteBar.querySelectorAll('button').forEach(item => { item.disabled = false })
    arenaMapping = []; voted = false; lastVote = ''; voteHint.textContent = t('chooseVote')
    arenaModels.hidden = false
  }
  let liveTimer = null; let liveBusy = false; let livePaused = false
  function stopLive() { if (liveTimer) clearInterval(liveTimer); liveTimer = null }
  async function refreshLive() { if (logs.mask.hidden || destroyed || livePaused || liveBusy || typeof api.refreshLive !== 'function') return; liveBusy = true; try { await api.refreshLive() } catch {} finally { liveBusy = false } }
  function startLive() { stopLive(); if (!logs.mask.hidden && !livePaused) { refreshLive(); liveTimer = setInterval(refreshLive, 5000) } }
  function close(kind) { (kind === 'play' ? play.mask : logs.mask).hidden = true; if (kind === 'play') abort(); else stopLive() }
  function show(tab) {
    if (tab === 'play') { stopLive(); logs.mask.hidden = true; play.mask.hidden = false; model.focus() }
    else if (tab === 'logs') { if (!play.mask.hidden) abort(); play.mask.hidden = true; logs.mask.hidden = false; renderLogs(); startLive(); lClose.focus() }
  }
  async function readSSE(response, assistant, signal) {
    if (!response?.ok || !response.body?.getReader) throw new Error(`${t('http')}${response?.status ? ` (${response.status})` : ''}`)
    const reader = response.body.getReader(); const decoder = new TextDecoder(); let buffer = ''; let finished = false
    const line = value => {
      if (!value.startsWith('data:')) return false
      const data = value.slice(5).trimStart(); if (data === '[DONE]') return true
      let event
      try { event = JSON.parse(data) } catch { return false }
      // Protocol adapters may return an HTTP 200 stream with a typed error
      // frame. Surface it instead of silently treating the request as done.
      if (isSSEErrorEvent(event)) {
        const detail = typeof event.error === 'string' ? event.error : event.error?.message
        throw new Error(detail || t('failed'))
      }
      try {
        if (event?.usage && typeof event.usage === 'object') assistant.usage = { prompt: Number(event.usage.prompt_tokens) || 0, completion: Number(event.usage.completion_tokens) || 0, total: Number(event.usage.total_tokens) || 0 }
        const text = sseText(event?.choices?.[0]?.delta?.content ?? event?.choices?.[0]?.message?.content)
        if (text) {
          if (assistant.firstTextMs == null && assistant.startedAt != null) assistant.firstTextMs = performance.now() - assistant.startedAt
          assistant.content += text
          const target = typeof assistant.getNode === 'function' ? assistant.getNode() : assistant.el
          if (target) target.textContent = assistant.content
          chat.scrollTop = chat.scrollHeight
        }
      } catch {}
      return false
    }
    try {
      while (!finished) {
        const part = await reader.read(); buffer += decoder.decode(part.value || new Uint8Array(), { stream: !part.done })
        const lines = buffer.split(/\r?\n/); buffer = lines.pop() || ''
        for (const item of lines) if (line(item)) { finished = true; break }
        if (part.done) finished = true
      }
      if (buffer) line(buffer)
    } finally { if (signal.aborted) await reader.cancel().catch(() => {}); reader.releaseLock() }
  }
  async function submitSingle(id, pendingUser) {
    // Guard the provider boundary even if the model was changed through the
    // free-form field rather than the select's change event.
    if (id !== modelId || messages.at(-1) !== pendingUser) {
      api.toast?.(t('modelChanged'), true)
      return
    }
    const active = { id, controller: new AbortController() }
    controllers.push(active); setBusy(true)
    let completed = false
    const assistant = { role: 'assistant', content: '', el: el('article', 'pg-msg bot') }
    chat.append(assistant.el)
    try {
      const payloadMessages = messages.map(({ role, content }) => ({ role, content }))
      const started = performance.now(); assistant.startedAt = started; assistant.firstTextMs = null
      await readSSE(await api.play({ model: id, messages: payloadMessages, stream: true }, active.controller.signal), assistant, active.controller.signal)
      completed = !active.controller.signal.aborted
      if (assistant.content) {
        const meta = el('div', 'wb-tools-result-meta', `${t('latency')}: ${assistant.firstTextMs == null ? '—' : `${Math.round(assistant.firstTextMs)} ms`} · ${t('total')}: ${Math.round(performance.now() - started)} ms · ${t('tokens')}: ${assistant.usage?.total || '—'}`)
        const copy = btn(t('copy'), 'btn sm'); on(copy, 'click', () => navigator.clipboard?.writeText(assistant.content).catch(() => {})); assistant.el.after(meta, copy)
      }
      if (completed && assistant.content) messages.push({ role: 'assistant', content: assistant.content })
    } catch {
      if (!active.controller.signal.aborted) api.toast?.(t('failed'), true)
      else api.toast?.(t('stopped'))
    } finally {
      const pendingIndex = messages.indexOf(pendingUser)
      if (pendingIndex >= 0 && (!completed || active.controller.signal.aborted || !assistant.content)) messages.splice(pendingIndex, 1)
      controllers = controllers.filter(item => item !== active)
      if (!controllers.length) { setBusy(false); renderChat() }
    }
  }
  function validateOutput(text) {
    if (!validateJSON.checked) return ''
    try { JSON.parse(text); return t('jsonValid') } catch { return t('jsonInvalid') }
  }
  async function sendArena(prompt, first, second) {
    resetArenaResults(); arenaResults.hidden = false
    let cancelled = false
    let failedPair = false
    const blindRun = blind.checked
    const pair = [{ id: first }, { id: second }]
    if (blindRun && Math.random() < 0.5) pair.reverse()
    arenaMapping = pair.map(item => item.id)
    if (!blindRun) { resultHeadA.textContent = choices(state).find(item => item.id === pair[0].id)?.label || pair[0].id; resultHeadB.textContent = choices(state).find(item => item.id === pair[1].id)?.label || pair[1].id }
    else arenaModels.hidden = true
    const targets = [resultTextA, resultTextB]
    const runOne = async (modelId, target) => {
      const active = { id: modelId, controller: new AbortController() }; controllers.push(active)
      const assistant = { content: '', el: target }
      try {
        await readSSE(await api.play({ model: modelId, messages: [{ role: 'user', content: prompt }], stream: true }, active.controller.signal), assistant, active.controller.signal)
        const validation = validateOutput(assistant.content)
        if (validation) {
          target.dataset.jsonValid = validation === t('jsonValid') ? 'true' : 'false'
          const heading = target === resultTextA ? resultHeadA : resultHeadB
          heading.append(el('span', `badge ${target.dataset.jsonValid === 'true' ? 'ok' : 'bad'}`, validation))
        }
      } catch {
        if (active.controller.signal.aborted) cancelled = true
        else { target.textContent = t('failed'); failedPair = true }
      }
      finally { controllers = controllers.filter(item => item !== active) }
    }
    setBusy(true)
    await Promise.all([runOne(pair[0].id, targets[0]), runOne(pair[1].id, targets[1])])
    setBusy(false)
    if (cancelled) { resetArenaResults(); api.toast?.(t('stopped')); return }
    if (failedPair) { voteBar.hidden = true; exportResults.hidden = true; api.toast?.(t('failed'), true); return }
    voteBar.hidden = false; exportResults.hidden = true
  }
  async function submit() {
    if (busy) return
    const prompt = input.value.trim(); if (!prompt) { api.toast?.(t('noPrompt'), true); input.focus(); return }
    const available = new Set(choices(state).map(item => item.id))
    if (mode === 'single') {
      const requestedModel = customModel.value.trim() ? resolveChoice(state, customModel.value)?.id : model.value
      if (requestedModel) switchSingleModel(requestedModel)
      modelId = requestedModel || ''
      if (requestedModel) model.value = requestedModel
      if (!modelId || !available.has(modelId)) { api.toast?.(t('noModel'), true); return }
      customModel.value = ''
      if (prompt.length > 8192 || messages.length + 2 > 64 || messages.reduce((total, message) => total + message.content.length, 0) + prompt.length > 24000) {
        api.toast?.(t('contextLimit'), true)
        return
      }
      const pendingUser = { role: 'user', content: prompt }
      messages.push(pendingUser)
      input.value = ''; renderChat()
      await submitSingle(modelId, pendingUser)
      return
    }
    arenaModelA = selectA.value; arenaModelB = selectB.value
    if (!arenaModelA || !arenaModelB || sameTarget(state, arenaModelA, arenaModelB) || !available.has(arenaModelA) || !available.has(arenaModelB)) { api.toast?.(t('noModel'), true); return }
    if (prompt.length > 8192) { api.toast?.(t('contextLimit'), true); return }
    input.value = ''
    await sendArena(prompt, arenaModelA, arenaModelB)
  }

  on(pClose, 'click', () => close('play')); on(lClose, 'click', () => close('logs'))
  on(play.mask, 'click', event => { if (event.target === play.mask) close('play') })
  on(logs.mask, 'click', event => { if (event.target === logs.mask) close('logs') })
  on(send, 'click', submit); on(stop, 'click', abort); on(clear, 'click', () => { abort(); messages = []; resetArenaResults(); renderChat(); input.focus() })
  on(model, 'change', () => switchSingleModel(model.value))
  on(selectA, 'change', () => { arenaModelA = selectA.value; renderModels() })
  on(selectB, 'change', () => { arenaModelB = selectB.value; renderModels() })
  on(singleMode, 'click', () => setMode('single'))
  on(arenaMode, 'click', () => setMode('arena'))
  const recordVote = vote => {
    if (voted || arenaMapping.length !== 2) return
    voted = true
    const rows = choices(state)
    const labelA = rows.find(item => item.id === arenaMapping[0])?.label || arenaMapping[0]
    const labelB = rows.find(item => item.id === arenaMapping[1])?.label || arenaMapping[1]
    arenaModels.hidden = false
    resultHeadA.textContent = `A · ${labelA}`; resultHeadB.textContent = `B · ${labelB}`
    for (const [head, body] of [[resultHeadA, resultTextA], [resultHeadB, resultTextB]]) {
      if (body.dataset.jsonValid) head.append(el(`span`, `badge ${body.dataset.jsonValid === 'true' ? 'ok' : 'bad'}`, t(body.dataset.jsonValid === 'true' ? 'jsonValid' : 'jsonInvalid')))
    }
    lastVote = vote; voteHint.textContent = `${t('vote')}: ${vote}`
    arenaRecords.push({ at: new Date().toISOString(), modelA: arenaMapping[0], modelB: arenaMapping[1], vote }); if (arenaRecords.length > 100) arenaRecords.shift()
    exportResults.hidden = false
    voteBar.querySelectorAll('button').forEach(item => { item.disabled = true })
  }
  on(voteA, 'click', () => recordVote('A'))
  on(voteB, 'click', () => recordVote('B'))
  const voteBad = btn(t('badVote'), 'btn sm danger'); voteBar.append(voteBad)
  on(voteBad, 'click', () => recordVote('bad'))
  on(voteTie, 'click', () => recordVote('tie'))
  on(logFilter, 'input', renderLogs)
  on(pauseRefresh, 'click', () => { livePaused = !livePaused; pauseRefresh.textContent = t(livePaused ? 'resume' : 'pause'); if (livePaused) stopLive(); else startLive() })
  on(exportResults, 'click', () => {
    if (!arenaRecords.length) { api.toast?.(t('noExport'), true); return }
    const blob = new Blob([JSON.stringify(arenaRecords, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob); const link = document.createElement('a')
    link.href = url; link.download = 'model-comparison-results.json'; link.hidden = true
    document.body.append(link); link.click(); link.remove(); window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  })
  on(input, 'keydown', event => {
    const composing = event.isComposing || event.keyCode === 229
    if (event.key === 'Enter' && !event.shiftKey && !composing) { event.preventDefault(); submit() }
  })
  on(document, 'keydown', event => { if (event.key === 'Escape' && !play.mask.hidden) close('play'); else if (event.key === 'Escape' && !logs.mask.hidden) close('logs') })
  const playTrigger = document.getElementById('btnOpenPlay'); const logsTrigger = document.getElementById('btnOpenLogs')
  if (playTrigger) on(playTrigger, 'click', () => show('play'))
  if (logsTrigger) on(logsTrigger, 'click', () => show('logs'))

  function update(next) {
    if (next && typeof next === 'object') state = next
    const available = new Set(choices(state).map(item => item.id))
    if (controllers.some(item => !available.has(item.id))) abort()
    pTitle.textContent = t('play'); lTitle.textContent = t('logs'); cost.textContent = t('playCost')
    modelLabel.firstChild.textContent = t('model'); input.placeholder = t('prompt'); send.textContent = t('send'); stop.textContent = t('stop'); clear.textContent = t('clear')
    pClose.setAttribute('aria-label', t('close')); lClose.setAttribute('aria-label', t('close'))
    quickLabel.textContent = lang() === 'en' ? 'Quick prompts:' : '快捷测试：'
    quickBtns.forEach((b, i) => { b.textContent = lang() === 'en' ? ['Connection check', 'Python quicksort', 'Explain in three lines', 'JSON structured test'][i] : quickData[i][1] })
    customModel.placeholder = t('custom'); logFilter.placeholder = t('filter'); pauseRefresh.textContent = t(livePaused ? 'resume' : 'pause')
    singleMode.textContent = t('single'); arenaMode.textContent = t('arena'); arenaLabelA.firstChild.textContent = t('modelA'); arenaLabelB.firstChild.textContent = t('modelB')
    blindLabel.lastChild.textContent = t('blind'); jsonLabel.lastChild.textContent = t('json'); arenaCost.textContent = t('arenaCost'); exportResults.textContent = t('export')
    voteA.textContent = t('voteA'); voteB.textContent = t('voteB'); voteTie.textContent = t('tie'); voteHint.textContent = voted ? `${t('vote')}: ${lastVote}` : t('chooseVote')
    setMode(mode)
    renderModels(); if (!busy) renderChat(); if (!logs.mask.hidden) renderLogs()
  }
  function destroy() {
    if (destroyed) return
    destroyed = true; stopLive(); abort(); off.splice(0).forEach(fn => fn()); messages = []; state = null
    root.replaceChildren(); root.classList.remove('wb-tools-root')
  }
  update(state)
  return { update, show, destroy }
}
