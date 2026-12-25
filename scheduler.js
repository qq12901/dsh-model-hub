// Routing state is local to this scheduler instance and keyed by authorized candidate.
import { createHash } from 'node:crypto'
const abortError = signal => signal?.reason ?? new DOMException('Aborted', 'AbortError')
const statusOf = e => Number(e?.status ?? e?.statusCode ?? e?.response?.status) || 0
const candidateId = (c, fallback) => String(c?.id ?? c?.key ?? `${c?.channelId ?? c?.channel ?? fallback}\0${c?.modelId ?? c?.model ?? fallback}`)
const canonicalId = (c, fallback) => String(c?.canonicalId ?? c?.id ?? c?.key ?? fallback)
const initialBackoffDefault = g => Math.max(0,Math.min(30000,Number(g?.failure?.initialBackoffMs ?? 250)))
const configuredRetryMax = g => Math.max(initialBackoffDefault(g),Math.min(30000,Number(g?.failure?.maxBackoffMs ?? 30000)))
export function createScheduler({ config = {}, now = Date.now, random = Math.random, onEvent, maxStickyKeys = 1024 } = {}) {
  const circuits = new Map(), inflight = new Map(), cursors = new Map(), sticky = new Map(), lastAssigned = new Map()
  const emit = (type, data) => { try { onEvent?.({ type, at: now(), ...data }) } catch {} }
  const recordSuccess = (item,start) => {
    const prior=circuits.get(item.id)
    if (!(prior?.errorClass==='http-429' && (prior.openUntil??0)>now())) circuits.set(item.id,{healthy:true,failures:0,checkedAt:now(),latencyMs:now()-start,errorClass:null})
    emit('success', { candidate: item.memberId, latencyMs: now()-start })
  }
  const groups = () => Array.isArray(config.groups) ? config.groups : []
  const lookupGroup = x => typeof x === 'object' && x ? x : groups().find(g => g.id === x)
  function candidatesFor(req, group) {
    let cs = Array.isArray(req.candidates) ? req.candidates.slice() : []
    const allowed = new Set((group?.models ?? []).filter(m => m.enabled !== false).map(m => String(m.id)))
    if (allowed.size) cs = cs.filter(c => allowed.has(canonicalId(c, c.modelId ?? c.model)))
    if (!cs.length && !Array.isArray(req.candidates)) cs = [{ group: group?.id ?? req.group, model: req.model, modelId: req.model, channelId: req.channelId }]
    const unique = new Map()
    for (const c of cs) unique.set(candidateId(c, req.model), c)
    const scope=String(group?.id ?? req.group)
    return [...unique.entries()].map(([memberId, c]) => ({ id: `${scope}\0${memberId}`, memberId, c }))
  }
  function available(x,group){
    const c=circuits.get(x.id), model=group?.models?.find(m=>m.id===canonicalId(x.c,x.c.modelId??x.c.model))
    const raw=Number(x.c.concurrencyLimit ?? model?.concurrencyLimit ?? 4), limit=raw===0?4:Math.max(1,Math.min(4,raw||4))
    return (c?.openUntil??0)<=now() && !c?.halfOpen && (inflight.get(x.id)??0)<limit
  }
  function choose(req, group, cs) {
    const mode = group?.strategy ?? group?.mode ?? 'primary'
    const availableCandidates = cs.filter(x=>available(x,group))
    if (!availableCandidates.length) throw Object.assign(new Error('all-candidates-unavailable'), { code: 'circuit-open' })
    const key = String(group?.id ?? req.group)
    const stickyKey=group?.sticky?.enabled && req.sessionKey ? `${key}\0${createHash('sha256').update(String(req.sessionKey)).digest('hex')}` : null
    let picked
    if (stickyKey) {
      const old = sticky.get(stickyKey)
      const match = availableCandidates.find(x => x.id === old?.id && now() < old.expires)
      if (match) picked = match
    }
    if (!picked && mode === 'least_busy') picked = [...availableCandidates].sort((a,b) => (inflight.get(a.id)??0)-(inflight.get(b.id)??0) || (lastAssigned.get(a.id)??-Infinity)-(lastAssigned.get(b.id)??-Infinity))[0]
    else if (!picked && mode === 'round_robin') {
      const pos = cursors.get(key) ?? 0; picked = availableCandidates[pos % availableCandidates.length]; cursors.set(key, pos + 1)
    } else if (!picked && mode === 'weighted') {
      const total = availableCandidates.reduce((n,x) => n + Math.max(0, Number(x.c.weight ?? group?.weight ?? 1)), 0)
      let r = Math.max(0, Math.min(.999999999, random())) * total
      picked = availableCandidates.find(x => (r -= Math.max(0, Number(x.c.weight ?? group?.weight ?? 1))) < 0) ?? availableCandidates[0]
    } else if (!picked && mode === 'priority') picked = [...availableCandidates].sort((a,b) => Number(b.c.priority ?? 0)-Number(a.c.priority ?? 0) || a.id.localeCompare(b.id))[0]
    if (!picked) picked = availableCandidates[0]
    if (stickyKey && maxStickyKeys>0) {
      for(const [k,v] of sticky) if(v.expires<=now()) sticky.delete(k)
      if(!sticky.has(stickyKey)) while(sticky.size>=maxStickyKeys) sticky.delete(sticky.keys().next().value)
      sticky.set(stickyKey,{id:picked.id,expires:now()+Math.max(0,Number(group.sticky.ttlMs)||0)})
    }
    lastAssigned.set(picked.id,now()); return picked
  }
  function snapshot() {
    const out = []
    for (const g of groups()) for (const m of g.models ?? []) {
      const id = `${g.id}\0${candidateId(m,m.id)}`, c = circuits.get(id), cool = (c?.openUntil ?? 0) > now()
      out.push({ id: m.id, channelId: m.channelId, group: g.id, health: { state: cool ? 'cooldown' : c?.halfOpen ? 'circuit-open' : c?.healthy ? 'healthy' : c?.failures ? 'degraded' : 'unknown', checkedAt: c?.checkedAt ?? null, latencyMs: c?.latencyMs ?? null, errorClass: c?.errorClass ?? null, consecutiveFailures: c?.failures ?? 0, cooldownUntil: cool ? c.openUntil : null, source: 'passive' }, inFlight: inflight.get(id) ?? 0 })
    }
    const healthSummary = out.reduce((a,x) => { a[x.health.state] = (a[x.health.state] ?? 0) + 1; return a }, {})
    return { channels: out, healthSummary }
  }
  function reset(groupId) {
    const scope=groupId==null?null:String(groupId)
    for(const [id,c] of circuits) if((scope==null || id.startsWith(`${scope}\0`)) && c.errorClass!=='http-429') circuits.delete(id)
    for(const id of cursors.keys()) if(scope==null || id===scope) cursors.delete(id)
    for(const id of lastAssigned.keys()) if(scope==null || id.startsWith(`${scope}\0`)) lastAssigned.delete(id)
    for(const key of sticky.keys()) if(scope==null || key.startsWith(`${scope}\0`)) sticky.delete(key)
  }
  function retryAfterMs(value) {
    if(value==null || value==='') return {present:false,valid:true,ms:0}
    const s=String(value).trim()
    if(/^[0-9]+(?:\.[0-9]+)?$/.test(s)) return {present:true,valid:true,ms:Number(s)*1000}
    const at=Date.parse(s)
    return Number.isFinite(at) ? {present:true,valid:true,ms:Math.max(0,at-now())} : {present:true,valid:false,ms:0}
  }
  async function waitFor(ms,signal) {
    const end=now()+ms
    while(now()<end) {
      if(signal?.aborted) throw abortError(signal)
      const slice=Math.min(0x7fffffff,Math.max(1,end-now()))
      await new Promise((resolve,reject)=>{ let t; const stop=()=>{clearTimeout(t);signal?.removeEventListener('abort',stop);reject(abortError(signal))}; t=setTimeout(()=>{signal?.removeEventListener('abort',stop);resolve()},slice); signal?.addEventListener('abort',stop,{once:true}) })
    }
  }
  async function execute(req, invoke, opts = {}) {
    const g = lookupGroup(req.group)
    if (g?.enabled === false) throw Object.assign(new Error('group-disabled'), { code: 'group-disabled' })
    if (Array.isArray(req.candidates) && req.candidates.length === 0) throw Object.assign(new Error('no-authorized-candidate'), { code: 'no-authorized-candidate' })
    const cs = candidatesFor(req, g)
    if (!cs.length) throw Object.assign(new Error('no-authorized-candidate'), { code: 'no-authorized-candidate' })
    const selected = choose(req, g, cs), candidates = [selected, ...cs.filter(x => x.id !== selected.id && available(x,g))]
    const maxAttempts = Math.max(1, Math.min(candidates.length, Number(opts.maxAttempts ?? ((Number(g?.failure?.maxRetries) || 0) + 1))))
    const retryable = opts.idempotent === true && (opts.streaming !== true || opts.retryBeforeOutput === true)
    const signal = opts.signal
    const attempted=new Set(); let lastError
    for (let attempt = 1; ; attempt++) {
      if (signal?.aborted) throw abortError(signal)
      const item = attempt===1 ? selected : candidates.find(x=>!attempted.has(x.id) && available(x,g))
      if (!item) throw lastError ?? Object.assign(new Error('all-candidates-unavailable'), { code:'circuit-open' })
      attempted.add(item.id)
      const c = circuits.get(item.id)
      if (c?.openUntil && c.openUntil <= now()) c.halfOpen = true
      inflight.set(item.id, (inflight.get(item.id) ?? 0) + 1)
      const ctl = new AbortController(), start = now(); let timeout, onAbort, released=false
      const release = () => { if(released)return;released=true;clearTimeout(timeout); if (onAbort) signal?.removeEventListener('abort', onAbort); const n=(inflight.get(item.id)??1)-1; n ? inflight.set(item.id,n) : inflight.delete(item.id) }
      const streamFailure = error => { const old=circuits.get(item.id)??{failures:0}; old.failures++;old.halfOpen=false;old.checkedAt=now();old.latencyMs=now()-start;old.errorClass=error?.code==='timeout'?'timeout':'network';circuits.set(item.id,old);emit('failure',{candidate:item.memberId,errorClass:old.errorClass,attempt,outputStarted:true}) }
      try {
        if (signal) { onAbort = () => ctl.abort(abortError(signal)); signal.addEventListener('abort', onAbort, { once: true }) }
        if (opts.timeoutMs > 0) timeout = setTimeout(() => ctl.abort(Object.assign(new Error('timeout'), { code: 'timeout' })), opts.timeoutMs)
        opts.onAttempt?.({ attempt, candidate: item.c })
        if (signal?.aborted) throw abortError(signal)
        const work = Promise.resolve().then(() => { if (ctl.signal.aborted) throw ctl.signal.reason; return invoke(item.c, { signal: ctl.signal, attempt }) })
        let result
        if (opts.timeoutMs > 0 || signal) {
          result = await Promise.race([work, new Promise((_, reject) => ctl.signal.addEventListener('abort', () => reject(ctl.signal.reason ?? new Error('aborted')), { once: true }))])
        } else result = await work
        if (result && typeof result[Symbol.asyncIterator] === 'function') {
          const source=result
          return (async function*(){ let completed=false; try { for await (const chunk of source) yield chunk; completed=true } catch(error){streamFailure(error);throw error} finally { if(completed)recordSuccess(item,start); release() } })()
        }
        if (result?.body && typeof result.body.getReader === 'function' && typeof Response === 'function') {
          const reader=result.body.getReader()
          const body=new ReadableStream({ async pull(controller) { try { const {done,value}=await reader.read(); if(done){controller.close();recordSuccess(item,start);release()} else controller.enqueue(value) } catch(e){streamFailure(e);controller.error(e);release()} }, async cancel(reason) { const state=circuits.get(item.id);if(state)state.halfOpen=false;try { await reader.cancel(reason) } finally { release() } } })
          return new Response(body,{status:result.status,statusText:result.statusText,headers:result.headers})
        }
        recordSuccess(item,start); release(); return result
      } catch (error) {
        lastError=error
        release()
        if (signal?.aborted) { const state=circuits.get(item.id); if(state)state.halfOpen=false; throw abortError(signal) }
        const status = statusOf(error), auth = [401,402,403,429].includes(status)
        const retryAfter = error?.retryAfter ?? error?.headers?.get?.('retry-after') ?? error?.headers?.['retry-after']
        const retryAfterInfo=error?.retryAfterInvalid ? { present:true, valid:false, ms:0 } : retryAfterMs(retryAfter), delay=retryAfterInfo.ms
        const configuredStatuses=opts.retryStatuses ?? g?.failure?.retryStatuses ?? [502,503,504]
        const transient = error?.retryable !== false && !auth && (status ? configuredStatuses.includes(status) : ['ECONNRESET','ECONNREFUSED','ETIMEDOUT','timeout'].includes(error?.code))
        const current = circuits.get(item.id) ?? { failures: 0 }; current.failures++; current.checkedAt=now(); current.latencyMs=now()-start
        current.errorClass = auth ? `http-${status}` : status >= 500 ? 'upstream-5xx' : error?.code === 'timeout' ? 'timeout' : status ? `http-${status}` : 'network'
        const threshold = Math.max(1, Number(g?.circuit?.failureThreshold) || Infinity)
        const ordinaryCool=Math.max(0,Number(g?.failure?.cooldownMs)||0), circuitCool=Math.max(0,Number(g?.circuit?.cooldownMs)||0)
        const cool=current.failures>=threshold?circuitCool:ordinaryCool
        if (retryAfterInfo.valid && retryAfterInfo.present) { current.openUntil=now()+delay; current.errorClass=`http-${status || 'retry-after'}` }
        else if (cool) current.openUntil=now()+cool
        current.halfOpen=false; circuits.set(item.id,current); emit('failure',{candidate:item.id,errorClass:current.errorClass,cooldownUntil:current.openUntil??null,attempt})
        const delayBudget=Math.min(300000,opts.remainingMs==null?300000:Math.max(0,Number(opts.remainingMs)))
        if (!(retryable && transient && retryAfterInfo.valid && (!retryAfterInfo.present || delay<=delayBudget) && attempt < maxAttempts)) throw error
        const initial=initialBackoffDefault(g)
        const configuredMax=configuredRetryMax(g)
        const cap=opts.maxRetryDelayMs==null?configuredMax:Math.max(0,Math.min(configuredMax,Number(opts.maxRetryDelayMs)))
        const base=Math.min(cap,initial*2**(attempt-1)), jitter=.75+Math.max(0,Math.min(1,random()))*.5
        const wait=retryAfterInfo.present?delay:Math.min(cap,base*jitter)
        opts.onBackoff?.({ attempt, candidate: item.c, delayMs: wait, errorClass: current.errorClass })
        emit('backoff',{candidate:item.memberId,attempt,delayMs:wait,errorClass:current.errorClass})
        await waitFor(wait,signal)
      }
    }
  }
  return { execute, snapshot, reset }
}
