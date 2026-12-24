import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { test } from 'node:test'
import { fetchInference } from '../protocols.js'
import { Gateway, digest } from '../gateway.js'

async function fixture(handler) {
  const server = createServer(handler); server.listen(0, '127.0.0.1'); await once(server, 'listening')
  return { baseURL: `http://127.0.0.1:${server.address().port}/v1`, close: async () => { const done=once(server,'close'); server.close(); server.closeAllConnections(); await done } }
}
async function body(req) { let text=''; for await (const part of req) text += part; return JSON.parse(text) }

test('Responses compact is passed natively and not remapped or implicitly stream-retried', async t => {
  let captured
  const f = await fixture(async (req, res) => { captured = [req.url, await body(req)]; res.setHeader('content-type','application/json'); res.end(JSON.stringify({ id:'compact-x', object:'response.compaction', output:[] })) })
  t.after(() => f.close())
  const response = await fetchInference({ channel:{baseURL:f.baseURL,protocol:'responses'}, key:'k', path:'/v1/responses/compact', body:{model:'m',input:'Keep me',stream:false} })
  assert.equal(response.status,200); assert.deepEqual(captured,['/v1/responses/compact',{model:'m',input:'Keep me',stream:false}])
  assert.deepEqual(await response.json(),{id:'compact-x',object:'response.compaction',output:[]})
  assert.equal((await fetchInference({channel:{baseURL:f.baseURL,protocol:'anthropic'},key:'k',path:'/v1/responses/compact',body:{model:'m',input:'x'}})).status,501)
})

test('Anthropic count_tokens is native and Responses count_tokens is rejected', async t => {
  let captured
  const f = await fixture(async (req, res) => { captured = [req.url, req.headers['x-api-key'], await body(req)]; res.setHeader('content-type','application/json'); res.end(JSON.stringify({input_tokens:17})) })
  t.after(() => f.close())
  const response = await fetchInference({ channel:{baseURL:f.baseURL,protocol:'anthropic'}, key:'anthropic-local-key', path:'/v1/messages/count_tokens', body:{model:'m',messages:[{role:'user',content:'hi'}]} })
  assert.equal(response.status,200); assert.deepEqual(captured,['/v1/messages/count_tokens','anthropic-local-key',{model:'m',messages:[{role:'user',content:'hi'}]}])
  assert.deepEqual(await response.json(),{input_tokens:17})
  assert.equal((await fetchInference({channel:{baseURL:f.baseURL,protocol:'responses'},key:'k',path:'/v1/messages/count_tokens',body:{model:'m',messages:[{role:'user',content:'hi'}]}})).status,501)
})

test('native compact/count_tokens reject streaming and malformed payloads', async () => {
  assert.equal((await fetchInference({channel:{baseURL:'http://127.0.0.1:1/v1',protocol:'responses'},key:'k',path:'/v1/responses/compact',body:{model:'m',input:'x',stream:true}})).status,400)
  assert.equal((await fetchInference({channel:{baseURL:'http://127.0.0.1:1/v1',protocol:'anthropic'},key:'k',path:'/v1/messages/count_tokens',body:{model:'m',messages:'bad'}})).status,400)
})

test('native auxiliary route validation precedes credential lookup and is never fallback/replayed', async t => {
  let keyReads = 0
  const secret = 'native-gateway-secret', c = 'c444444444444'
  const owner = { state: { clientHash: '', channels: [{ id:c, enabled:true, name:'native', protocol:'responses', baseURL:'http://127.0.0.1:1/v1', models:[{id:'m',input:['text'],contextWindow:4096,maxTokens:1024}], selected:['m'], fallbackId:'c555555555555' },
    { id:'c555555555555', enabled:true, name:'backup', protocol:'responses', baseURL:'http://127.0.0.1:1/v1', models:[{id:'m',input:['text'],contextWindow:4096,maxTokens:1024}], selected:['m'] }], keys:[{id:'k4444444444444444',enabled:true,hash:digest(secret),models:[]}], groups:[] },
    models:()=>[], key:async()=>{keyReads++;return 'upstream'}, metrics:{record(){}} }
  const gateway = new Gateway(owner); await gateway.open(0); t.after(()=>gateway.close())
  const base=`http://127.0.0.1:${gateway.port}`
  const post = (path, body) => fetch(base+path,{method:'POST',headers:{authorization:`Bearer ${secret}`,'content-type':'application/json'},body:JSON.stringify(body)})
  assert.equal((await post('/v1/responses/compact',{model:`${c}/m`,input:'x',stream:true})).status,400)
  assert.equal((await post('/v1/responses/compact',{model:`${c}/m`,stream:false})).status,400)
  assert.equal(keyReads,0)
})

test('native compact upstream 503 is not sent to a fallback or replayed', async t => {
  const hits=[]
  const primary=await fixture((_req,res)=>{hits.push('primary');res.statusCode=503;res.end('offline')})
  const fallback=await fixture((_req,res)=>{hits.push('fallback');res.setHeader('content-type','application/json');res.end(JSON.stringify({id:'wrong-replay'}))})
  const secret='no-replay-native-secret', c='c666666666666', backup='c777777777777'
  const owner={state:{clientHash:'',channels:[
    {id:c,enabled:true,name:'primary',protocol:'responses',baseURL:primary.baseURL,fallbackId:backup,models:[{id:'m',input:['text'],contextWindow:4096,maxTokens:1024}],selected:['m']},
    {id:backup,enabled:true,name:'backup',protocol:'responses',baseURL:fallback.baseURL,models:[{id:'m',input:['text'],contextWindow:4096,maxTokens:1024}],selected:['m']},
  ],groups:[],keys:[{id:'k6666666666666666',enabled:true,hash:digest(secret),models:[]}]},models:()=>[],key:async channel=>channel.id===c?'primary-key':'fallback-key',metrics:{record(){}}}
  const gateway=new Gateway(owner); await gateway.open(0); t.after(async()=>{await gateway.close();await primary.close();await fallback.close()})
  const response=await fetch(`http://127.0.0.1:${gateway.port}/v1/responses/compact`,{method:'POST',headers:{authorization:`Bearer ${secret}`,'content-type':'application/json'},body:JSON.stringify({model:`${c}/m`,input:'x'})})
  assert.equal(response.status,503); assert.deepEqual(hits,['primary'])
})

test('legacy channel fallback 503 to 200 uses each channel credential; disabled target preserves primary error', async t => {
  const hits=[]
  const primary=await fixture((req,res)=>{hits.push(['primary',req.headers.authorization]);res.statusCode=503;res.end('primary down')})
  const backup=await fixture((req,res)=>{hits.push(['backup',req.headers.authorization]);res.setHeader('content-type','application/json');res.end(JSON.stringify({id:'ok',model:'m',choices:[{message:{role:'assistant',content:'ok'},finish_reason:'stop'}]}))})
  const secret='legacy-fallback-secret', c='c888888888888', b='c999999999999'
  const mkOwner=enabled=>({state:{clientHash:'',channels:[
    {id:c,enabled:true,name:'primary',protocol:'openai',baseURL:primary.baseURL,fallbackId:b,models:[{id:'m',input:['text'],contextWindow:4096,maxTokens:1024}],selected:['m']},
    {id:b,enabled,name:'backup',protocol:'openai',baseURL:backup.baseURL,models:[{id:'m',input:['text'],contextWindow:4096,maxTokens:1024}],selected:['m']},
  ],keys:[{id:'k8888888888888888',enabled:true,hash:digest(secret),models:[]}]},models:()=>[],key:async channel=>channel.id===c?'primary-secret':'backup-secret',metrics:{record(){}}})
  const owner=mkOwner(true), gateway=new Gateway(owner); await gateway.open(0)
  t.after(async()=>{await gateway.close();await primary.close();await backup.close()})
  const url=`http://127.0.0.1:${gateway.port}/v1/chat/completions`, init={method:'POST',headers:{authorization:`Bearer ${secret}`,'content-type':'application/json'},body:JSON.stringify({model:`${c}/m`,messages:[{role:'user',content:'hi'}]})}
  const response=await fetch(url,init); assert.equal(response.status,200); assert.equal((await response.json()).choices[0].message.content,'ok')
  assert.deepEqual(hits,[['primary','Bearer primary-secret'],['backup','Bearer backup-secret']])

  const noTarget=mkOwner(false); noTarget.state.channels[0].fallbackId='c000000000000'
  const second=new Gateway(noTarget); await second.open(0); t.after(()=>second.close())
  const preserved=await fetch(`http://127.0.0.1:${second.port}/v1/chat/completions`,init)
  assert.equal(preserved.status,503)
})

test('empty group retryStatuses disables upstream status retries', async t => {
  const hits=[]
  const primary=await fixture((_req,res)=>{hits.push('primary');res.statusCode=503;res.end('unavailable')})
  const backup=await fixture((_req,res)=>{hits.push('backup');res.setHeader('content-type','application/json');res.end(JSON.stringify({id:'ok',choices:[{message:{content:'should not run'}}]}))})
  const secret='retry-subset-secret', a='caaaaaaaaaaaa', b='cbbbbbbbbbbbb', g='g123456789abc'
  const owner={state:{clientHash:'',channels:[
    {id:a,enabled:true,name:'A',protocol:'openai',baseURL:primary.baseURL,models:[{id:'m',input:['text'],contextWindow:4096,maxTokens:1024}],selected:['m']},
    {id:b,enabled:true,name:'B',protocol:'openai',baseURL:backup.baseURL,models:[{id:'m',input:['text'],contextWindow:4096,maxTokens:1024}],selected:['m']},
  ],groups:[{id:g,enabled:true,mode:'primary',models:[{id:`${a}/m`,channelId:a,enabled:true},{id:`${b}/m`,channelId:b,enabled:true}],failure:{maxRetries:1,retryStatuses:[]}}],keys:[{id:'kbbbbbbbbbbbbbbbb',enabled:true,hash:digest(secret),models:[`${a}/m`,`${b}/m`],groups:[g]}]},models:()=>[],key:async()=> 'hop-secret',metrics:{record(){}}}
  const gateway=new Gateway(owner); await gateway.open(0); t.after(async()=>{await gateway.close();await primary.close();await backup.close()})
  const response=await fetch(`http://127.0.0.1:${gateway.port}/v1/chat/completions`,{method:'POST',headers:{authorization:`Bearer ${secret}`,'content-type':'application/json'},body:JSON.stringify({model:`${g}/m`,messages:[{role:'user',content:'hi'}]})})
  assert.equal(response.status,503); assert.deepEqual(hits,['primary'])
})
