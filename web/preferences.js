export const DEFAULT_PREFERENCES = Object.freeze({ maxBodyBytes: 16 * 1024 * 1024, bodyMemoryBudgetBytes: 0, firstByteTimeoutMs: 30_000, aliasesEnabled: true, messagesEnabled: true, timeZone: 'UTC', retentionDays: 0 })
export function validatePreferences(input = {}) {
  const value = { ...DEFAULT_PREFERENCES, ...input, maxBodyBytes: Number(input.maxBodyBytes), firstByteTimeoutMs: Number(input.firstByteTimeoutMs), bodyMemoryBudgetBytes: Number(input.bodyMemoryBudgetBytes ?? DEFAULT_PREFERENCES.bodyMemoryBudgetBytes), retentionDays: Number(input.retentionDays ?? DEFAULT_PREFERENCES.retentionDays) }
  if (!Number.isSafeInteger(value.maxBodyBytes) || value.maxBodyBytes < 1048576 || value.maxBodyBytes > 16777216) throw new RangeError('maxBodyBytes must be 1–16 MiB')
  if (!Number.isSafeInteger(value.firstByteTimeoutMs) || value.firstByteTimeoutMs < 1000 || value.firstByteTimeoutMs > 120000) throw new RangeError('firstByteTimeoutMs must be 1–120 seconds')
  if (typeof value.aliasesEnabled !== 'boolean' || typeof value.messagesEnabled !== 'boolean') throw new TypeError('protocol toggles must be boolean')
  if (!Number.isSafeInteger(value.bodyMemoryBudgetBytes) || (value.bodyMemoryBudgetBytes !== 0 && (value.bodyMemoryBudgetBytes < value.maxBodyBytes || value.bodyMemoryBudgetBytes > 64 * 1024 * 1024))) throw new RangeError('bodyMemoryBudgetBytes must be 0 or maxBodyBytes–64 MiB')
  if (!Number.isSafeInteger(value.retentionDays) || value.retentionDays < 0 || value.retentionDays > 365) throw new RangeError('retentionDays must be 0–365')
  try { new Intl.DateTimeFormat('en', { timeZone: value.timeZone }).format(0) } catch { throw new RangeError('timeZone must be a valid IANA time zone') }
  return value
}

export function mount(root, api = {}) {
  if (!root || typeof api.run !== 'function') throw new TypeError('mount(root, api) requires api.run')
  const isEn = () => api.lang?.() === 'en'
  root.replaceChildren(); root.classList.add('wb-preferences')
  const title=document.createElement('h3'), note=document.createElement('p'); note.className='hint'
  const form=document.createElement('form'); form.className='wb-preferences-form'
  const field=(key,labelText,min,max)=>{const label=document.createElement('label'),text=document.createElement('span'),input=document.createElement('input');text.className='wb-pref-label';text.textContent=labelText;input.type='number';input.min=String(min);input.max=String(max);input.step='1';label.append(text,input);return {label,input}}
  const body=field('body','',1,16), memory=field('memory','',0,64), first=field('first','',1,120), retention=field('retention','',0,365), zone=field('zone','',1,64); zone.input.type='text'
  const check=(key)=>{const label=document.createElement('label'),input=document.createElement('input'),text=document.createElement('span');text.className='wb-pref-label';input.type='checkbox';label.append(input,text);return {label,input,text}}
  const aliases=check('aliases'),messages=check('messages')
  const save=document.createElement('button');save.type='submit';save.className='btn primary'
  const status=document.createElement('span');status.setAttribute('role','status')
  form.append(body.label,memory.label,first.label,retention.label,zone.label,aliases.label,messages.label,save,status);root.append(title,note,form)
  const render=(state=api.getState?.())=>{
    const en=isEn(),p={...DEFAULT_PREFERENCES,...state?.preferences}
    title.textContent=en?'Advanced gateway settings':'网关高级设置'
    note.textContent=en?'Local gateway request limits and protocol availability. Save applies changes; unavailable options are not implied.':'本机网关请求限制与协议可用性。保存后应用；没有实现的选项不会被暗示为可用。'
    body.label.querySelector('.wb-pref-label').textContent=en?'Maximum request body (MiB)':'最大请求体（MiB）'
    memory.label.querySelector('.wb-pref-label').textContent=en?'Body memory budget (MiB; 0 disables)':'请求体内存预算（MiB；0 为禁用）'
    first.label.querySelector('.wb-pref-label').textContent=en?'First-byte timeout after streaming response headers (seconds)':'流式响应头返回后的首字节超时（秒）'
    retention.label.querySelector('.wb-pref-label').textContent=en?'Metrics retention (days; 0 uses count cap only)':'统计保留天数（0 仅按数量限制）'
    zone.label.querySelector('.wb-pref-label').textContent=en?'Statistics time zone (IANA)':'统计时区（IANA）'
    aliases.text.textContent=en?'Allow channel model aliases':'允许渠道模型别名'
    messages.text.textContent=en?'Enable Anthropic Messages endpoint':'启用 Anthropic Messages 接口'
    save.textContent=en?'Save settings':'保存设置'
    if (!form.dataset.dirty) { body.input.value=String(p.maxBodyBytes/1048576);memory.input.value=String((p.bodyMemoryBudgetBytes||0)/1048576);first.input.value=String(p.firstByteTimeoutMs/1000);retention.input.value=String(p.retentionDays||0);zone.input.value=p.timeZone||'UTC';aliases.input.checked=p.aliasesEnabled;messages.input.checked=p.messagesEnabled }
  }
  form.addEventListener('input',()=>{form.dataset.dirty='true'})
  form.addEventListener('submit',async event=>{
    event.preventDefault();const en=isEn();let preferences
    try{preferences=validatePreferences({maxBodyBytes:Number(body.input.value)*1048576,bodyMemoryBudgetBytes:Number(memory.input.value)*1048576,firstByteTimeoutMs:Number(first.input.value)*1000,retentionDays:Number(retention.input.value),timeZone:zone.input.value.trim(),aliasesEnabled:aliases.input.checked,messagesEnabled:messages.input.checked})}
    catch{status.textContent=en?'Check values: body 1–16 MiB; timeout 1–120 seconds.':'请检查数值：请求体 1–16 MiB；超时 1–120 秒。';return}
    save.disabled=true
    try{const result=await api.run('preferences',{preferences});status.textContent=result?.ok?(en?'Settings saved':'设置已保存'):(en?'Save failed':'保存失败');if(result?.ok){delete form.dataset.dirty;if(result.state)render(result.state)}}catch{status.textContent=en?'Save failed':'保存失败'}finally{save.disabled=false}
  })
  render()
  return {update:render,destroy(){root.replaceChildren();root.classList.remove('wb-preferences')}}
}
