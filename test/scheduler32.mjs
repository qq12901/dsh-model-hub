import test from 'node:test'
import assert from 'node:assert/strict'
import { createScheduler } from '../scheduler.js'

const members = (count, extra={}) => Array.from({length:count},(_,i)=>({id:`c${i}/raw`,canonicalId:`c${i}/raw`,modelId:'raw',channelId:`c${i}`,enabled:true,weight:1,priority:count-i,...extra}))
const group = (models, extra={}) => ({id:'g',enabled:true,mode:'primary',models,failure:{maxRetries:2,cooldownMs:100},circuit:{failureThreshold:2,cooldownMs:100},...extra})
const req = (g, candidates, extra={}) => ({group:g,model:'raw',candidates,...extra})

test('transient retries use only authorized candidate budget and safe opt-in', async () => {
  const g=group(members(3),{failure:{maxRetries:2,cooldownMs:0}}), candidates=members(3), seen=[]; const s=createScheduler({random:()=>0})
  const value=await s.execute(req(g,candidates),async c=>{seen.push(c.id); if(seen.length<3) throw Object.assign(Error('upstream'),{status:503}); return 'ok'}, {idempotent:true,maxAttempts:3})
  assert.equal(value,'ok'); assert.deepEqual(seen,['c0/raw','c1/raw','c2/raw'])
  let calls=0
  await assert.rejects(s.execute(req(g,candidates),async()=>{calls++;throw Object.assign(Error('local'),{status:502,retryable:false})},{idempotent:true,maxAttempts:3}))
  assert.equal(calls,1)
})

test('auth and rate-limit failures never retry; Retry-After is retained as cooldown', async()=>{
  const ms=members(2), g=group(ms,{failure:{maxRetries:2,cooldownMs:0}}), s=createScheduler({config:{groups:[g]}}), candidates=ms
  for(const status of [401,402,403,429]) { let n=0; await assert.rejects(s.execute(req(g,candidates),async()=>{n++;throw Object.assign(Error('no'),{status,retryAfter:status===429?'2':undefined})},{idempotent:true,maxAttempts:2})); assert.equal(n,1) }
  assert.equal(s.snapshot().channels.find(x=>x.id==='c0/raw').health.state,'cooldown')
})

test('selection modes rotate, honor priority/weight and sticky expiration',async()=>{
  const ms=members(2), cs=ms, g=group(ms,{mode:'round_robin'}), s=createScheduler()
  const got=[]; for(let i=0;i<4;i++) got.push(await s.execute(req(g,cs),c=>c.id))
  assert.deepEqual(got,['c0/raw','c1/raw','c0/raw','c1/raw'])
  g.mode='priority'; assert.equal(await s.execute(req(g,cs),c=>c.id),'c0/raw')
  let clock=10; g.mode='round_robin'; g.sticky={enabled:true,ttlMs:5}; const ss=createScheduler({now:()=>clock})
  assert.equal(await ss.execute(req(g,cs,{sessionKey:'anon-hash'}),c=>c.id),'c0/raw')
  assert.equal(await ss.execute(req(g,cs,{sessionKey:'anon-hash'}),c=>c.id),'c0/raw')
  clock=20; assert.equal(await ss.execute(req(g,cs,{sessionKey:'anon-hash'}),c=>c.id),'c1/raw')
})

test('candidate failures are isolated; reset clears; passive snapshot uses live config',async()=>{
  const ms=members(2),g=group(ms),s=createScheduler({config:{groups:[g]}})
  await assert.rejects(s.execute(req(g,ms),async c=>{if(c.id==='c0/raw')throw Object.assign(Error(),{status:503});return 'ok'},{maxAttempts:1}))
  const snap=s.snapshot(); assert.equal(snap.channels.find(x=>x.id==='c0/raw').health.consecutiveFailures,1); assert.equal(snap.channels.find(x=>x.id==='c1/raw').health.consecutiveFailures,0)
  g.models.push({id:'c2/raw',canonicalId:'c2/raw',modelId:'raw',channelId:'c2',enabled:true}); assert.equal(s.snapshot().channels.length,3)
  s.reset(); assert.equal(s.snapshot().channels[0].health.consecutiveFailures,0)
})

test('cancelled caller is not failure and never calls invoke after early abort',async()=>{
  const ms=members(1),g=group(ms),s=createScheduler(),ac=new AbortController(); ac.abort(Error('cancel'))
  let calls=0; await assert.rejects(s.execute(req(g,ms),()=>{calls++;return 1},{signal:ac.signal,idempotent:true})); assert.equal(calls,0)
  assert.equal(s.snapshot().channels.length,0)
})

test('in-flight streams hold concurrency slot until iterator closes',async()=>{
  const ms=members(1,{concurrencyLimit:1}),g=group(ms),s=createScheduler(),started=[]
  async function* body(){started.push('start');await new Promise(r=>setTimeout(r,30));yield 'x'}
  const stream=await s.execute(req(g,ms),()=>body(),{})
  await assert.rejects(s.execute(req(g,ms),()=>1,{}),e=>e.code==='circuit-open')
  for await(const _ of stream){}; assert.deepEqual(started,['start'])
})

test('only one half-open probe is admitted after cooldown',async()=>{
  let clock=0, calls=0, finish
  const ms=members(1),g=group(ms,{circuit:{failureThreshold:1,cooldownMs:10}}),s=createScheduler({now:()=>clock,config:{groups:[g]}})
  await assert.rejects(s.execute(req(g,ms),async()=>{throw Object.assign(Error('down'),{status:503})},{maxAttempts:1}))
  clock=11
  const probe=s.execute(req(g,ms),()=>{calls++;return new Promise(r=>{finish=r})},{maxAttempts:1})
  await new Promise(r=>setTimeout(r,0))
  await assert.rejects(s.execute(req(g,ms),()=>{calls++;return 1},{maxAttempts:1}),e=>e.code==='circuit-open')
  assert.equal(calls,1); finish('healthy'); assert.equal(await probe,'healthy')
})

test('503 Retry-After is a minimum; request cap bounds exponential backoff only',async()=>{
  const ms=members(2),g=group(ms,{failure:{maxRetries:1,initialBackoffMs:1,maxBackoffMs:100}}),s=createScheduler({random:()=>0})
  let calls=0, at=Date.now()
  const out=await s.execute(req(g,ms),async()=>{if(++calls===1) throw Object.assign(Error('busy'),{status:503,retryAfter:'0.02'});return Date.now()-at},{idempotent:true,maxAttempts:2,maxRetryDelayMs:5})
  assert.ok(out>=15,`elapsed ${out}ms`); assert.equal(calls,2)
})

test('group reset is isolated, retains Retry-After and preserves in-flight counts',async()=>{
  let clock=10, finish
  const a=group(members(1),{id:'A'}), b=group(members(1),{id:'B',failure:{maxRetries:2,cooldownMs:0}}), s=createScheduler({now:()=>clock,config:{groups:[a,b]}})
  await assert.rejects(s.execute(req(a,members(1)),async()=>{throw Object.assign(Error('rate'),{status:429,retryAfter:'5'})},{maxAttempts:1}))
  await assert.rejects(s.execute(req(b,members(1)),async()=>{throw Object.assign(Error('bad'),{status:503})},{maxAttempts:1}))
  const pending=s.execute(req(b,members(1)),()=>new Promise(r=>{finish=r}),{maxAttempts:1})
  await new Promise(r=>setTimeout(r,0)); s.reset('B')
  const snap=s.snapshot(); assert.equal(snap.channels.find(x=>x.group==='A').health.state,'cooldown')
  assert.equal(snap.channels.find(x=>x.group==='B').health.consecutiveFailures,0)
  assert.equal(snap.channels.find(x=>x.group==='B').inFlight,1)
  finish('ok'); await pending
  s.reset('A'); assert.equal(s.snapshot().channels.find(x=>x.group==='A').health.state,'cooldown')
})

test('cooling failed members are skipped on later retries',async()=>{
  const ms=members(3),g=group(ms,{circuit:{failureThreshold:1,cooldownMs:30000}}),s=createScheduler(),seen=[]
  const value=await s.execute(req(g,ms),async c=>{seen.push(c.id); if(c.id!=='c2/raw') throw Object.assign(Error('offline'),{status:503}); return 'ok'}, {idempotent:true,maxAttempts:3})
  assert.equal(value,'ok'); assert.deepEqual(seen,['c0/raw','c1/raw','c2/raw'])
})
