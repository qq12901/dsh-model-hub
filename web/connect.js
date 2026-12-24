const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[ch]))

export const CLIENTS = Object.freeze([
  { id: 'python-openai', label: 'Python · OpenAI SDK', kind: 'python' },
  { id: 'curl', label: 'curl', kind: 'curl' },
  { id: 'node-openai', label: 'Node.js · OpenAI SDK', kind: 'node' },
  { id: 'codex-cli', label: 'Codex CLI', kind: 'codex' },
  { id: 'claude-code', label: 'Claude Code · Experimental', kind: 'claude' },
])

export function normalizeConfig(input = {}) {
  const requested = String(input.baseURL || 'http://127.0.0.1:8789/v1').replace(/\/+$/, '')
  let baseURL = 'http://127.0.0.1:8789/v1'
  try {
    const parsed = new URL(requested)
    if ((parsed.protocol === 'http:' || parsed.protocol === 'https:') && ['127.0.0.1', 'localhost', '[::1]'].includes(parsed.hostname)) baseURL = requested
  } catch {}
  const model = String(input.model || '<selected-model>').trim() || '<selected-model>'
  return { baseURL, model, keyPlaceholder: '<your gateway API key>' }
}

export function snippet(client, input) {
  const { baseURL, model, keyPlaceholder } = normalizeConfig(input)
  const safeBase = JSON.stringify(baseURL); const safeModel = JSON.stringify(model); const safeKey = JSON.stringify(keyPlaceholder)
  const shell = value => `'${String(value).replaceAll("'", "'\\''")}'`
  if (client === 'curl') {
    const payload = JSON.stringify({ model, messages: [{ role: 'user', content: 'Hello' }] })
    return `curl ${shell(baseURL + '/chat/completions')} -H ${shell('Content-Type: application/json')} -H ${shell('Authorization: Bearer ' + keyPlaceholder)} -d ${shell(payload)}`
  }
  if (client === 'codex-cli') return `# Static environment template; set your enabled model in Codex CLI if needed.\nexport OPENAI_BASE_URL=${shell(baseURL)}\nexport OPENAI_API_KEY=${shell(keyPlaceholder)}\n# Replace the placeholder locally, then start Codex CLI: codex`
  if (client === 'claude-code') {
    const channelRoot = baseURL.replace(/\/v1$/, '')
    return `# Experimental: enable Messages and an enabled Anthropic-compatible channel first.\n# Compatibility depends on the Claude Code integration; this template does not test it.\nexport ANTHROPIC_BASE_URL=${shell(channelRoot)}\nexport ANTHROPIC_API_KEY=${shell(keyPlaceholder)}\n# Replace the placeholder locally, then start Claude Code: claude`
  }
  if (client === 'node-openai') return `import OpenAI from 'openai'\nconst client = new OpenAI({ baseURL: ${safeBase}, apiKey: ${safeKey} })\nconst response = await client.chat.completions.create({ model: ${safeModel}, messages: [{ role: 'user', content: 'Hello' }] })\nconsole.log(response.choices[0].message.content)`
  return `from openai import OpenAI\nclient = OpenAI(base_url=${safeBase}, api_key=${safeKey})\nresponse = client.chat.completions.create(model=${safeModel}, messages=[{"role":"user","content":"Hello"}])\nprint(response.choices[0].message.content)`
}

/** Pure local estimate; no network call and no provider pricing claim. */
export function estimateCost(input = {}) {
  const prompt = Math.max(0, Number(input.promptTokens) || 0)
  const completion = Math.max(0, Number(input.completionTokens) || 0)
  const requests = Math.max(1, Number(input.requests) || 1)
  const promptRate = Math.max(0, Number(input.promptRate) || 0)
  const completionRate = Math.max(0, Number(input.completionRate) || 0)
  return { requests, promptTokens: prompt * requests, completionTokens: completion * requests, estimated: ((prompt * promptRate + completion * completionRate) / 1_000_000) * requests, currency: String(input.currency || 'USD'), source: 'local-input-only' }
}

export function mount(root, api = {}) {
  if (!root) throw new TypeError('mount(root) requires a root')
  const lang = () => api.lang?.() === 'en'
  const cfg = normalizeConfig(api.getConfig?.() || {})
  root.replaceChildren()
  root.className = 'wb-connect'
  const heading = document.createElement('h3'); heading.textContent = lang() ? 'Quick client setup' : '客户端快速接入'
  const note = document.createElement('p'); note.className = 'hint'; note.textContent = lang() ? 'Static templates only. No key is stored or written to a client.' : '仅生成静态模板，不保存密钥，也不会写入客户端配置。'
  const model = document.createElement('code'); model.textContent = `${cfg.baseURL} · ${cfg.model}`
  const cost = document.createElement('p'); cost.className = 'hint'; cost.textContent = lang() ? 'Local estimate only: enter rates per 1M tokens; missing rates are unknown, not free.' : '仅本地估算：费率按每百万 token 输入；缺失费率表示未知，不代表免费。'
  const select = document.createElement('select'); CLIENTS.forEach(item => { const option = document.createElement('option'); option.value = item.id; option.textContent = item.id === 'claude-code' ? (lang() ? 'Claude Code · Experimental' : 'Claude Code · 实验性') : item.label; select.append(option) })
  const pre = document.createElement('pre'); pre.textContent = snippet(select.value, cfg)
  const clientHint = document.createElement('p'); clientHint.className = 'hint'; clientHint.textContent = lang() ? 'Templates only: copying does not save credentials or send a request.' : '仅为静态模板：复制不会保存凭据或发送请求。'
  const experimentalHint = document.createElement('p'); experimentalHint.className = 'hint'; experimentalHint.hidden = true
  const updateClientHint = () => { experimentalHint.hidden = select.value !== 'claude-code'; experimentalHint.textContent = lang() ? 'Experimental: enable the Messages setting and an enabled Anthropic-compatible channel. Compatibility depends on the client integration.' : '实验性：需启用 Messages 设置及已启用的 Anthropic 兼容渠道；兼容性取决于客户端集成。' }
  const copy = document.createElement('button'); copy.type = 'button'; copy.className='btn'; copy.textContent = lang() ? 'Copy template' : '复制模板'; copy.addEventListener('click', async () => { try { await navigator.clipboard.writeText(pre.textContent); copy.textContent=lang()?'Copied':'已复制'; setTimeout(()=>copy.textContent=lang()?'Copy template':'复制模板',1600) } catch { copy.textContent=lang()?'Copy unavailable':'无法复制，请长按选择'; setTimeout(()=>copy.textContent=lang()?'Copy template':'复制模板',2200) } })
  const modelSelect = document.createElement('select'); modelSelect.setAttribute('aria-label', lang() ? 'Model' : '模型')
  const models = Array.isArray(api.getModels?.()) ? api.getModels() : []
  ;(models.length ? models : [cfg.model]).forEach(item => { const option = document.createElement('option'); option.value = typeof item === 'string' ? item : item.id; option.textContent = option.value; modelSelect.append(option) })
  modelSelect.value = cfg.model; modelSelect.addEventListener('change', () => { cfg.model = modelSelect.value; model.textContent = `${cfg.baseURL} · ${cfg.model}`; pre.textContent = snippet(select.value, cfg) })
  const estimate = document.createElement('div'); estimate.className = 'wb-connect-estimate'
  const names = lang() ? ['Prompt tokens / request','Completion tokens / request','Requests','Input rate / 1M tokens','Output rate / 1M tokens'] : ['每次输入 token','每次输出 token','请求次数','输入费率 / 百万 token','输出费率 / 百万 token']
  const fieldWraps=[]
  const fieldNodes = ['promptTokens', 'completionTokens', 'requests', 'promptRate', 'completionRate'].map((name,index) => { const wrap=document.createElement('label');wrap.className='wb-connect-field';const label=document.createElement('span');label.textContent=names[index];const input=document.createElement('input');input.type='number';input.min='0';input.step='any';input.placeholder=names[index];input.setAttribute('aria-label',names[index]);wrap.append(label,input);fieldWraps.push(wrap);return input })
  const updateEstimate=()=>{const entries=['promptTokens','completionTokens','requests','promptRate','completionRate'];const values=Object.fromEntries(entries.map((key,i)=>[key,fieldNodes[i].value===''?0:Number(fieldNodes[i].value)]));const value=estimateCost(values);estimate.textContent=values.promptRate||values.completionRate?`${value.currency} ${value.estimated.toFixed(6)} · ${lang()?'local estimate':'本地估算'}`:(lang()?'Rate missing; cost unknown':'费率缺失；成本未知')}
  fieldNodes.forEach(input=>input.addEventListener('input',updateEstimate)); updateEstimate()
  select.addEventListener('change', () => { pre.textContent = snippet(select.value, cfg); updateClientHint() })
  updateClientHint()
  root.append(heading, note, model, modelSelect, cost, ...fieldWraps, select, clientHint, experimentalHint, pre, copy, estimate)
  function refreshModels(nextModels=api.getModels?.()||[]) { const previous=modelSelect.value||cfg.model;modelSelect.replaceChildren();const rows=Array.isArray(nextModels)?nextModels:[]; (rows.length?rows:[cfg.model]).forEach(item=>{const option=document.createElement('option');option.value=typeof item==='string'?item:item?.id||item?.model||'';option.textContent=option.value;if(option.value)modelSelect.append(option)});modelSelect.value=[...modelSelect.options].some(o=>o.value===previous)?previous:(modelSelect.options[0]?.value||cfg.model);cfg.model=modelSelect.value }
  refreshModels()
  return { update(next = {}) { Object.assign(cfg, normalizeConfig(next));refreshModels(next.models||api.getModels?.()||[]);model.textContent = `${cfg.baseURL} · ${cfg.model}`; pre.textContent = snippet(select.value, cfg) }, destroy() { root.replaceChildren() } }
}

export { esc }
