import test from 'node:test'
import assert from 'node:assert/strict'
import { createScheduler } from '../scheduler.js'

const member={id:'c123456789abc/raw',canonicalId:'c123456789abc/raw',modelId:'raw',channelId:'c123456789abc',enabled:true,weight:1,priority:1,concurrencyLimit:0}
const member2={...member,id:'c123456789abd/raw',canonicalId:'c123456789abd/raw',channelId:'c123456789abd'}
const group=(failure={},circuit={})=>({id:'g-test',enabled:true,mode:'primary',models:[member,member2],failure:{maxRetries:1,cooldownMs:10,...failure},circuit:{failureThreshold:4,cooldownMs:100,...circuit}})
const request=g=>({group:g,model:'raw',candidates:g.models})
const upstream=status=>Object.assign(new Error(`upstream-${status}`),{status,retryable:true,outcome:'upstream-http'})

test('retryStatuses defaults, restricts and empty list disables HTTP retries',async()=>{
  for(const [statuses,status,shouldRetry] of [[undefined,503,true],[[503],503,true],[[502],503,false],[[],503,false]]){
    const g=group(statuses===undefined?{}:{retryStatuses:statuses}),s=createScheduler(),calls=[]
    await assert.rejects(s.execute(request(g),async (_c,{attempt})=>{calls.push(attempt);throw upstream(status)},{idempotent:true,maxAttempts:2}))
    assert.equal(calls.length,shouldRetry?2:1)
  }
})

test('local adapter errors and unapproved statuses never retry',async()=>{
  for(const error of [Object.assign(Error('local'),{status:503,retryable:false}),upstream(500),upstream(404),upstream(429)]){
    const s=createScheduler(),g=group();let calls=0
    await assert.rejects(s.execute(request(g),async()=>{calls++;throw error},{idempotent:true,maxAttempts:2}))
    assert.equal(calls,1,`called for ${error.message}`)
  }
})

test('ordinary cooldown and threshold circuit cooldown are distinct',async()=>{
  let clock=0; const g=group({cooldownMs:10},{failureThreshold:2,cooldownMs:100}),s=createScheduler({now:()=>clock,config:{groups:[g]}})
  await assert.rejects(s.execute(request(g),async()=>{throw upstream(503)},{maxAttempts:1}));clock=11
  await assert.rejects(s.execute(request(g),async()=>{throw upstream(503)},{maxAttempts:1}))
  let h=s.snapshot().channels[0].health
  assert.equal(h.cooldownUntil,111); clock=112
  const out=await s.execute(request(g),async()=>'ok',{maxAttempts:1}); assert.equal(out,'ok')
  assert.equal(s.snapshot().channels[0].health.state,'healthy')
})

test('Retry-After beyond total budget or malformed value never schedules an early retry',async()=>{
  for(const retryAfter of ['301','not-a-date']){
    const g=group({maxBackoffMs:25}),s=createScheduler();let calls=0
    const t=Date.now()
    await assert.rejects(s.execute(request(g),async()=>{calls++;throw Object.assign(upstream(503),{retryAfter})},{idempotent:true,maxAttempts:2}))
    assert.equal(calls,1); assert.ok(Date.now()-t<1000)
  }
})

test('Retry-After is an uncapped lower bound when within total retry budget',async()=>{
  const g=group({initialBackoffMs:2,maxBackoffMs:100}),s=createScheduler(),t=Date.now();let calls=0
  const result=await s.execute(request(g),async()=>{if(++calls===1)throw Object.assign(upstream(503),{retryAfter:'0.02'});return true},{idempotent:true,maxAttempts:2})
  assert.equal(result,true);assert.equal(calls,2);assert.ok(Date.now()-t>=18)
})

test('existing sticky entry refresh does not evict another key at capacity',async()=>{
  let clock=0; const g=group();g.mode='round_robin';g.sticky={enabled:true,ttlMs:100}
  const ms=g.models,s=createScheduler({now:()=>clock,maxStickyKeys:2})
  const req=(sessionKey)=>({group:g,model:'raw',sessionKey,candidates:ms})
  await s.execute(req('one'),async c=>c.id);await s.execute(req('two'),async c=>c.id)
  for(let i=0;i<5;i++) await s.execute(req('one'),async c=>c.id)
  const before=await s.execute(req('two'),async c=>c.id);assert.equal(before,ms[1].id)
})

test('half-open abort releases probe and never clears retained Retry-After',async()=>{
  let clock=0,finish;const g=group(),s=createScheduler({now:()=>clock,config:{groups:[g]}})
  await assert.rejects(s.execute(request(g),async()=>{throw Object.assign(upstream(429),{retryAfter:'1'})},{maxAttempts:1}))
  s.reset(g.id); assert.equal(s.snapshot().channels[0].health.state,'cooldown')
  clock=1001; const ac=new AbortController()
  const p=s.execute(request(g),()=>new Promise(r=>{finish=r}),{signal:ac.signal,maxAttempts:1});await new Promise(r=>setTimeout(r,0));ac.abort(Error('caller cancelled'));await assert.rejects(p)
  const p2=s.execute(request(g),()=> 'ok',{maxAttempts:1});assert.equal(await p2,'ok');finish?.('late')
})
