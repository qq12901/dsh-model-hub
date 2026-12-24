import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { BodyBudget } from '../memory.js'
import { Gateway } from '../gateway.js'

const model={id:'sample',input:['text'],contextWindow:4096,maxTokens:512}

test('acquires and releases bytes exactly once; disabled budgets are no-op', async()=>{
  const b=new BodyBudget(), release=await b.acquire(6,10)
  assert.equal(b.usedBytes,6);release();release();assert.equal(b.usedBytes,0)
  const noop=await b.acquire(100,0);noop();assert.equal(b.usedBytes,0)
})

test('rejects invalid or individually over-budget requests with busy 503',async()=>{
  const b=new BodyBudget()
  for(const [bytes,budget] of [[11,10],[-1,10],[1,NaN],[1.2,10]]) await assert.rejects(b.acquire(bytes,budget),e=>e.status===503&&e.code==='busy')
})

test('waiters are FIFO even if a later small request would fit',async()=>{
  const b=new BodyBudget(), release=await b.acquire(8,10), order=[]
  const first=b.acquire(5,10).then(r=>{order.push('first');return r})
  const second=b.acquire(2,10).then(r=>{order.push('second');return r})
  release();const r1=await first;const r2=await second
  assert.deepEqual(order,['first','second']);r2()
})

test('queued abort removes waiter without leaking reservation or blocking FIFO',async()=>{
  const b=new BodyBudget(), release=await b.acquire(10,10), ac=new AbortController()
  const cancelled=b.acquire(4,10,ac.signal,5000);const survivor=b.acquire(3,10)
  ac.abort(new Error('cancelled'));await assert.rejects(cancelled,/cancelled/)
  release();const free=await survivor;assert.equal(b.usedBytes,3);free();assert.equal(b.usedBytes,0)
})

test('queue timeout and full waiter bound fail busy without retaining entries',async()=>{
  const b=new BodyBudget({maxQueued:1}),release=await b.acquire(10,10)
  const expired=b.acquire(2,10,undefined,15);await assert.rejects(expired,e=>e.code==='busy'&&e.status===503)
  const one=b.acquire(2,10,undefined,5000);await assert.rejects(b.acquire(1,10,undefined,5000),e=>e.code==='busy'&&e.status===503)
  release();const free=await one;free();assert.equal(b.queue.length,0);assert.equal(b.usedBytes,0)
})

test('larger budget requests remain FIFO and release lets all eligible waiters proceed',async()=>{
  const b=new BodyBudget(),release=await b.acquire(10,20),a=b.acquire(5,20),c=b.acquire(5,20)
  release();const [ra,rc]=await Promise.all([a,c]);assert.equal(b.usedBytes,10);ra();rc();assert.equal(b.usedBytes,0)
})

test('caller parse failure can release lease in finally and next request proceeds',async()=>{
  const b=new BodyBudget()
  try { const release=await b.acquire(8,8); try { JSON.parse('{bad json') } finally { release() } } catch {}
  assert.equal(b.usedBytes,0)
  const release=await b.acquire(8,8);release();assert.equal(b.usedBytes,0)
})

test('gateway releases budget after decode and after parse failure while upstream is still blocked',async t=>{
  let seenResolve, finishResolve
  const seen=new Promise(resolve=>{seenResolve=resolve}), finish=new Promise(resolve=>{finishResolve=resolve})
  const upstream=createServer(async (_req,res)=>{seenResolve();await finish;res.setHeader('content-type','application/json');res.end(JSON.stringify({id:'x',model:'sample',choices:[{message:{role:'assistant',content:'ok'},finish_reason:'stop'}]}))})
  upstream.listen(0,'127.0.0.1');await once(upstream,'listening')
  t.after(async()=>{finishResolve();await new Promise(resolve=>upstream.close(resolve));upstream.closeAllConnections?.()})
  const channelId='c123456789abc'
  const owner={state:{clientHash:'',preferences:{maxBodyBytes:1_048_576,bodyMemoryBudgetBytes:1_048_576},channels:[{id:channelId,name:'mock',enabled:true,baseURL:`http://127.0.0.1:${upstream.address().port}/v1`,protocol:'openai',models:[model],selected:[model.id]}],keys:[]},key:async()=>'mock-upstream-key',models:()=>[],metrics:{record(){},event(){}}}
  const gateway=new Gateway(owner);await gateway.open(0);t.after(()=>gateway.close())
  const request=(payload,raw=false)=>fetch(`http://127.0.0.1:${gateway.port}/v1/chat/completions`,{method:'POST',headers:{authorization:`Bearer ${gateway.token}`,'content-type':'application/json','content-length':String(Buffer.byteLength(payload))},body:payload})
  const malformed=await request('{bad json',true);assert.notEqual(malformed.status,200);assert.equal(gateway.bodyBudget.usedBytes,0)
  const good=JSON.stringify({model:`${channelId}/sample`,messages:[{role:'user',content:'hello'}]})
  const pending=request(good)
  await Promise.race([seen,new Promise((_,reject)=>setTimeout(()=>reject(new Error('mock upstream was not reached')),1000))])
  assert.equal(gateway.bodyBudget.usedBytes,0,'decoded body lease should be released before upstream inference completes')
  finishResolve();assert.equal((await pending).status,200)
})
