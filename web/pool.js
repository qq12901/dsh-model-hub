/*
 * Account-pool adaptation for authorized static API channels.
 * This panel intentionally does not represent third-party user accounts or OAuth sessions.
 */

const copy = {
  zh: {
    accounts: '账号池', title: '已授权 API 渠道', intro: '此列表展示你在「渠道」页主动授权的静态 API 渠道，不是第三方服务商账号，也不读取登录会话。',
    add: '管理 API 渠道', search: '搜索渠道名称、地址或模型', all: '全部', active: '已启用', attention: '需关注', disabled: '已停用',
    selected: n => `已选 ${n} 个`, count: (n,total) => `${n} / ${total} 个渠道`, selectAll: '选择当前结果', enable: '批量启用', disable: '批量停用', sync: '同步目录',
    channel: '渠道', models: '模型', status: '状态', health: '探测状态', catalog: '目录同步', actions: '操作', open: '管理', syncOne: '同步', enabled: '已启用', paused: '已停用', attentionLabel: '需关注：未选可用模型',
    noChannels: '还没有已授权 API 渠道。请使用“管理 API 渠道”添加你自己的 API Key。', noMatch: '没有符合筛选条件的渠道。',
    noHealth: '此面板不会主动探测上游健康状态。启用状态和目录时间仅反映本地配置/同步记录，不代表上游服务当前可用。',
    tasks: '自动签到', taskTitle: '自动任务与签到', unavailable: '未接入自动签到',
    taskNote: '任务说明：本版本未实现第三方账号登录、每日签到、奖励任务或外部中转签到；不会读取或导入 Cookie、会话或账号数据，也不会执行签到。',
    historyTitle: '任务记录', noHistory: '没有接入的自动任务，因此暂无任务执行记录。',
    syncing: '正在逐个同步所选渠道…', toggling: '正在逐个更新所选渠道…', done: '操作已完成。', failed: '部分操作未完成，请查看提示后重试。',
    updated: at => at ? `目录记录：${new Date(at).toLocaleString()}` : '目录尚未同步',
  },
  en: {
    accounts: 'Account pool', title: 'Authorized API channels', intro: 'This list shows static API channels you explicitly authorized on the Channels page. These are not third-party user accounts and no login sessions are read.',
    add: 'Manage API channels', search: 'Search channel, URL, or model', all: 'All', active: 'Enabled', attention: 'Needs attention', disabled: 'Disabled',
    selected: n => `${n} selected`, count: (n,total) => `${n} / ${total} channels`, selectAll: 'Select visible results', enable: 'Enable selected', disable: 'Disable selected', sync: 'Sync catalogs',
    channel: 'Channel', models: 'Models', status: 'Status', health: 'Probe status', catalog: 'Catalog sync', actions: 'Actions', open: 'Manage', syncOne: 'Sync', enabled: 'Enabled', paused: 'Disabled', attentionLabel: 'Needs attention: no selected models',
    noChannels: 'No authorized API channels yet. Add your own API key with “Manage API channels”.', noMatch: 'No channels match these filters.',
    noHealth: 'This panel does not probe upstream health. Enabled state and catalog timestamps describe local settings/sync history only, not current upstream availability.',
    tasks: 'Auto check-in', taskTitle: 'Scheduled tasks and check-in', unavailable: 'Automatic check-in is not implemented',
    taskNote: 'This version does not implement third-party account login, daily check-ins, reward tasks, or external relay check-ins. It does not read or import cookies, sessions, or account data and will not perform check-ins.',
    historyTitle: 'Task history', noHistory: 'No automatic tasks are connected, so there is no execution history.',
    syncing: 'Syncing selected catalogs one at a time…', toggling: 'Updating selected channels one at a time…', done: 'Operation completed.', failed: 'Some operations did not complete. Review the notice and retry.',
    updated: at => at ? `Catalog record: ${new Date(at).toLocaleString()}` : 'Catalog not synced',
  },
}

const text = value => value == null ? '' : String(value)
const element = (tag, className, value) => {
  const node = document.createElement(tag)
  if (className) node.className = className
  if (value != null) node.textContent = text(value)
  return node
}

export function mount(root, api) {
  if (!root || typeof api?.run !== 'function') throw new TypeError('mount(root, api) requires api.run')
  const state = {
    tab: 'accounts',
    filter: '',
    status: '',
    picked: new Set(),
    snapshot: api.getState?.() || { channels: [] },
    busy: false,
  }
  const cleanups = []
  const listen = (node, type, fn) => {
    node.addEventListener(type, fn)
    cleanups.push(() => node.removeEventListener(type, fn))
  }
  const clearListeners = () => { for (const cleanup of cleanups.splice(0)) cleanup() }

  root.classList.add('wb-pool-root')
  root.textContent = ''
  const accountsView = element('section', 'view wb-pool-view')
  accountsView.id = 'view-accounts'
  accountsView.dataset.tab = 'accounts'
  const tasksView = element('section', 'view wb-pool-tasks')
  tasksView.id = 'view-tasks'
  tasksView.dataset.tab = 'tasks'
  root.append(accountsView, tasksView)

  const t = () => copy[api.lang?.() === 'en' ? 'en' : 'zh']
  const channelRows = () => Array.isArray(state.snapshot?.channels) ? state.snapshot.channels : []
  const selectedCount = () => state.picked.size
  const eligible = channel => Array.isArray(channel.models) && channel.models.some(model =>
    model && Array.isArray(channel.selected) && channel.selected.includes(model.id))
  const statusOf = channel => !channel.enabled ? 'disabled' : eligible(channel) ? 'active' : 'attention'
  const healthOf = channel => {
    const value = channel?.health
    if (!value || typeof value !== 'object' || !value.state) return { state: 'unknown', label: api.lang?.() === 'en' ? 'Not probed' : '未探测' }
    const state = String(value.state)
    const labels = api.lang?.() === 'en'
      ? { healthy: 'Healthy', degraded: 'Degraded', down: 'Down', cooldown: 'Cooling down', 'circuit-open': 'Circuit open', unknown: 'Not probed' }
      : { healthy: '健康', degraded: '降级', down: '不可用', cooldown: '冷却中', 'circuit-open': '熔断开启', unknown: '未探测' }
    return { state, label: labels[state] || labels.unknown, checkedAt: value.checkedAt, source: value.source }
  }
  const matches = channel => {
    if (state.status && statusOf(channel) !== state.status) return false
    const q = state.filter.trim().toLocaleLowerCase()
    if (!q) return true
    const models = Array.isArray(channel.models) ? channel.models.map(model => model?.id) : []
    return [channel.name, channel.baseURL, ...models].filter(Boolean).join(' ').toLocaleLowerCase().includes(q)
  }

  async function run(action, fields = {}) {
    try {
      const result = await api.run(action, fields)
      if (result?.state) update(result.state)
      return result || { ok: false, code: 'invalid' }
    } catch (error) {
      api.toast?.(error instanceof Error ? error.message : t().failed, true)
      return { ok: false, code: 'invalid' }
    }
  }

  async function runBatch(action, enabled) {
    if (state.busy || !state.picked.size) return
    const ids = [...state.picked]
    state.busy = true
    render()
    api.toast?.(action === 'sync' ? t().syncing : t().toggling)
    let failed = false
    for (const id of ids) {
      const result = await run(action, action === 'sync' ? { id } : { id, enabled })
      if (!result?.ok) failed = true
    }
    state.busy = false
    state.picked.clear()
    render()
    api.toast?.(failed ? t().failed : t().done, failed)
  }

  function renderAccounts() {
    const labels = t()
    accountsView.textContent = ''
    const heading = element('div', 'sec-head wb-pool-heading')
    const intro = element('div')
    intro.append(element('h3', '', labels.title), element('div', 'hint', labels.intro))
    const add = element('button', 'btn primary', labels.add)
    add.type = 'button'
    listen(add, 'click', () => api.go?.('channels'))
    heading.append(intro, add)
    accountsView.append(heading)

    const filterbar = element('div', 'filterbar wb-pool-filterbar')
    const search = element('input', 'input search')
    search.id = 'acctSearch'
    search.type = 'search'
    search.placeholder = labels.search
    search.value = state.filter
    search.setAttribute('aria-label', labels.search)
    listen(search, 'input', () => { state.filter = search.value; render() })
    const segments = element('div', 'seg wb-pool-status-seg')
    segments.id = 'acctStatusSeg'
    const allChannels = channelRows()
    const statusCounts = { '': allChannels.length, active: 0, attention: 0, disabled: 0 }
    for (const channel of allChannels) statusCounts[statusOf(channel)]++
    const statusOptions = [['',labels.all,'cntStAll'],['active',labels.active,'cntStOk'],['attention',labels.attention,'cntStWarn'],['disabled',labels.disabled,'cntStOff']]
    for (const [key, label, id] of statusOptions) {
      const b = element('button', key === state.status ? 'active' : '')
      b.type = 'button'
      b.append(document.createTextNode(label + ' '), element('span', 'num muted', statusCounts[key]))
      b.id = id
      b.setAttribute('aria-pressed', String(key === state.status))
      listen(b, 'click', () => { state.status = key; render() })
      segments.append(b)
    }
    const picked = element('span', 'badge accent', labels.selected(selectedCount()))
    picked.id = 'acctPickedBadge'
    filterbar.append(search, segments, picked)
    accountsView.append(filterbar)

    const toolbar = element('div', 'toolbar wb-pool-toolbar')
    const all = element('button', 'btn', labels.selectAll)
    all.type = 'button'
    listen(all, 'click', () => {
      for (const channel of channelRows().filter(matches)) state.picked.add(channel.id)
      render()
    })
    const enable = element('button', 'btn', labels.enable)
    enable.type = 'button'; enable.disabled = state.busy || !selectedCount()
    listen(enable, 'click', () => runBatch('toggle', true))
    const disable = element('button', 'btn', labels.disable)
    disable.type = 'button'; disable.disabled = state.busy || !selectedCount()
    listen(disable, 'click', () => runBatch('toggle', false))
    const sync = element('button', 'btn', labels.sync)
    sync.type = 'button'; sync.disabled = state.busy || !selectedCount()
    listen(sync, 'click', () => runBatch('sync'))
    toolbar.append(all, enable, disable, sync)
    accountsView.append(toolbar)

    const tableWrap = element('div', 'table-scroll wb-pool-table')
    const table = element('table')
    const head = element('thead')
    const headRow = element('tr')
     for (const label of ['',labels.channel,labels.models,labels.status,labels.health,labels.catalog,labels.actions]) headRow.append(element('th', '', label))
    head.append(headRow)
    const body = element('tbody')
    const visible = allChannels.filter(matches)
    const count = element('div', 'muted wb-pool-count', labels.count(visible.length, allChannels.length))
    count.id = 'acctCount'
    const headerSelect = document.createElement('input')
    headerSelect.type = 'checkbox'
    headerSelect.id = 'chkAllAccts'
    headerSelect.setAttribute('aria-label', labels.selectAll)
    const pickedVisible = visible.filter(channel => state.picked.has(channel.id)).length
    headerSelect.checked = visible.length > 0 && pickedVisible === visible.length
    headerSelect.indeterminate = pickedVisible > 0 && pickedVisible < visible.length
    listen(headerSelect, 'change', () => {
      for (const channel of visible) {
        if (headerSelect.checked) state.picked.add(channel.id)
        else state.picked.delete(channel.id)
      }
      render()
    })
    headRow.firstChild?.remove()
    const checkHead = element('th')
    checkHead.append(headerSelect)
    headRow.prepend(checkHead)
    body.id = 'acctsBody'
    if (!visible.length) {
      const row = element('tr')
      const cell = element('td', 'empty', allChannels.length ? labels.noMatch : labels.noChannels)
       cell.colSpan = 7
      row.append(cell); body.append(row)
    }
    for (const channel of visible) {
      const row = element('tr')
      const checkbox = document.createElement('input')
      checkbox.type = 'checkbox'
      checkbox.checked = state.picked.has(channel.id)
      checkbox.setAttribute('aria-label', `${labels.selectAll}: ${text(channel.name)}`)
      listen(checkbox, 'change', () => {
        if (checkbox.checked) state.picked.add(channel.id)
        else state.picked.delete(channel.id)
        render()
      })
      const pickCell = element('td'); pickCell.append(checkbox)
      const channelCell = element('td')
      channelCell.append(element('strong', '', channel.name), element('div', 'muted mono wb-pool-url', channel.baseURL))
      const models = Array.isArray(channel.models) ? channel.models : []
      const chosen = Array.isArray(channel.selected) ? channel.selected.length : 0
      const modelCell = element('td', 'num', `${chosen} / ${models.length}`)
      const keyStatus = statusOf(channel)
      const statusLabel = keyStatus === 'disabled' ? labels.paused : keyStatus === 'active' ? labels.enabled : labels.attentionLabel
       const statusCell = element('td')
       statusCell.append(element('span', `badge ${keyStatus === 'active' ? 'ok' : keyStatus === 'attention' ? 'warn' : ''}`, statusLabel))
       const health = healthOf(channel)
       const healthCell = element('td')
       const healthClass = ['healthy'].includes(health.state) ? 'ok' : ['degraded','down','cooldown','circuit-open'].includes(health.state) ? 'warn' : ''
       healthCell.append(element('span', `badge ${healthClass}`, health.label))
       if (health.checkedAt) healthCell.append(element('div', 'muted', new Date(health.checkedAt).toLocaleString()))
       const catalogCell = element('td', 'muted', labels.updated(channel.synced))
      const actions = element('td', 'wb-pool-actions')
      const manage = element('button', 'btn sm', labels.open)
      manage.type = 'button'; listen(manage, 'click', () => api.go?.('channels'))
      const syncOne = element('button', 'btn sm', labels.syncOne)
      syncOne.type = 'button'; syncOne.disabled = state.busy
      listen(syncOne, 'click', async () => { syncOne.disabled = true; try { await run('sync', { id: channel.id }) } finally { syncOne.disabled = false } })
      actions.append(manage, syncOne)
       row.append(pickCell, channelCell, modelCell, statusCell, healthCell, catalogCell, actions)
      body.append(row)
    }
    table.append(head, body)
    tableWrap.append(table)
    accountsView.append(count, tableWrap, element('p', 'hint wb-pool-health-note', labels.noHealth))
  }

  function renderTasks() {
    const labels = t()
    tasksView.textContent = ''
    const heading = element('div', 'sec-head')
    heading.append(element('h3', '', labels.taskTitle), element('span', 'badge warn', labels.unavailable))
    tasksView.append(heading, element('p', 'hint wb-pool-task-note', labels.taskNote))
    const history = element('section', 'panel panel-pad wb-pool-history')
    history.append(element('h3', '', labels.historyTitle), element('p', 'empty', labels.noHistory))
    tasksView.append(history)
  }

  function render() {
    clearListeners()
    renderAccounts()
    renderTasks()
    show(state.tab)
  }

  function update(next) {
    if (next && typeof next === 'object') state.snapshot = next
    const ids = new Set(channelRows().map(channel => channel.id))
    state.picked = new Set([...state.picked].filter(id => ids.has(id)))
    render()
  }

  function show(tab) {
    state.tab = tab === 'tasks' ? 'tasks' : 'accounts'
    accountsView.hidden = state.tab !== 'accounts'
    tasksView.hidden = state.tab !== 'tasks'
    accountsView.classList.toggle('active', state.tab === 'accounts')
    tasksView.classList.toggle('active', state.tab === 'tasks')
  }

  render()
  return { update, show, destroy() { clearListeners(); root.textContent = '' } }
}
