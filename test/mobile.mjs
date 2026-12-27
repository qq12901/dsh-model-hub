import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { readFileSync } from 'node:fs'
import { once } from 'node:events'
import { createServer } from 'node:http'
import * as plugin from '../index.js'
import { Gateway, digest } from '../gateway.js'
import { catalog, endpoint, readJson } from '../models.js'
import { Metrics } from '../metrics.js'

const host = createRequire(join(process.env.DSH_INSTALL_DIR, 'package.json'))
const { Context } = host('@deepseek-ai/cordis')
const { LlmRuntime, BlockAssembler } = host('@deepseek-ai/dsh-llm')
const pi = host('@deepseek-ai/dsh-llm-pi-ai')
const local = '127.0.0.1'
const secret = 'fixture-upstream-key'
const external = 'fixture-local-app-key'
const deadline = () => AbortSignal.timeout(6500)
async function listen(server) {
  server.listen(0,local)
  await once(server,'listening')
  return server.address().port
}
async function close(server) {
  if (!server.listening) return
  const done = once(server, 'close')
  server.close()
  server.closeAllConnections()
  await done
}
test('manifest, normalized addresses and extended DSH Model Hub directory', () => {
  const pkg = JSON.parse(readFileSync(new URL('../package.json',import.meta.url)))
  const semver = host('semver')
  assert.equal(pkg.version, '1.0.0')
  assert.equal(pkg.engines.node, '>=24')
  assert.equal(pkg.engines.dsh, '>=0.2.0-rc.1')
  for (const version of ['0.2.0-rc.1','0.2.1-rc.5','0.2.2-rc.5','0.3.0-rc.4']) {
    assert.equal(semver.satisfies(version, pkg.engines.dsh, { includePrerelease: true }), true, version)
  }
  for (const version of ['0.1.9','0.2.0-alpha.1']) {
    assert.equal(semver.satisfies(version, pkg.engines.dsh, { includePrerelease: true }), false, version)
  }
  const patch = host('js-yaml').load(readFileSync(new URL('../cordis.patch.yml',import.meta.url),'utf8'))
  assert.deepEqual(patch,[{insert:[{id:plugin.name,name:pkg.name}]}])
  assert.equal(endpoint('https://example.org'), 'https://example.org/v1')
  for (const url of ['http://example.org','https://a:b@example.org/v1','https://example.org/v1?x=1','http://localhost:8789/v1','https://example.org/v1/models','file:///v1']) {
    assert.throws(()=>endpoint(url,[8789]))
  }
  const sample=catalog([{id:'one',supports_vision:true,reasoning_efforts:['low','max','invalid']},{id:'one'},{id:'two',supports_tool_calls:false},{id:'three\n'}])
  assert.equal(sample.length,1)
  assert.deepEqual(sample[0].input,['text','image'])
  assert.deepEqual(sample[0].reasoningEfforts,{low:'low',max:'max'})
})

test('metrics groupBy returns one selected dimension without changing summary or recent rows', () => {
  const metrics = new Metrics()
  const day1 = Date.parse('2026-01-02T10:00:00.000Z')
  const day2 = Date.parse('2026-01-03T10:00:00.000Z')
  metrics.record({ at: day1, model: 'c111111111111/model/a', channelId: 'c111111111111', durationMs: 10, status: 200, input: 3, output: 2 })
  metrics.record({ at: day1 + 1000, model: 'c111111111111/model/a', channelId: 'c111111111111', durationMs: 20, status: 500, input: 5, output: 1 })
  metrics.record({ at: day2, model: 'c222222222222/model/b', channelId: 'c222222222222', durationMs: 30, status: 201, input: 7, output: 4 })

  const all = metrics.snapshot({}, 2)
  assert.deepEqual(Object.keys(all.groups).sort(), ['channel', 'model', 'status', 'time'])
  assert.deepEqual(all.summary, { requests: 3, failed: 1, input: 15, output: 7, tokens: 22, durationMs: 60 })
  assert.equal(all.stats.active, 2)

  const expected = {
    time: [
      { key: '2026-01-02', requests: 2, failed: 1, input: 8, output: 3, tokens: 11, durationMs: 30 },
      { key: '2026-01-03', requests: 1, failed: 0, input: 7, output: 4, tokens: 11, durationMs: 30 },
    ],
    model: [
      { key: 'c111111111111/model/a', requests: 2, failed: 1, input: 8, output: 3, tokens: 11, durationMs: 30 },
      { key: 'c222222222222/model/b', requests: 1, failed: 0, input: 7, output: 4, tokens: 11, durationMs: 30 },
    ],
    channel: [
      { key: 'c111111111111', requests: 2, failed: 1, input: 8, output: 3, tokens: 11, durationMs: 30 },
      { key: 'c222222222222', requests: 1, failed: 0, input: 7, output: 4, tokens: 11, durationMs: 30 },
    ],
    status: [
      { key: 'failed', requests: 1, failed: 1, input: 5, output: 1, tokens: 6, durationMs: 20 },
      { key: 'success', requests: 2, failed: 0, input: 10, output: 6, tokens: 16, durationMs: 40 },
    ],
  }
  for (const [dimension, rows] of Object.entries(expected)) {
    const snapshot = metrics.snapshot({ groupBy: dimension }, 2)
    assert.deepEqual(Object.keys(snapshot.groups), [dimension])
    assert.deepEqual(snapshot.groups[dimension], rows, dimension)
    assert.deepEqual(snapshot.summary, all.summary, `${dimension} grouping must not change summary totals`)
    assert.deepEqual(snapshot.recent, all.recent, `${dimension} grouping must not change the recent rows`)
  }

  const channelAlias = metrics.snapshot({ groupBy: 'channelId' })
  assert.deepEqual(Object.keys(channelAlias.groups), ['channel'])
  assert.deepEqual(channelAlias.groups.channel, expected.channel)
  const filtered = metrics.snapshot({ groupBy: 'model', channelId: 'c111111111111' })
  assert.deepEqual(Object.keys(filtered.groups), ['model'])
  assert.deepEqual(filtered.groups.model, [expected.model[0]])
  assert.deepEqual(filtered.summary, { requests: 2, failed: 1, input: 8, output: 3, tokens: 11, durationMs: 30 })
  assert.equal(metrics.snapshot({ groupBy: '' }).groups.status.length, 2, 'empty groupBy keeps all dimensions')
})

test('3.0 console static assets and module interfaces', () => {
  const html = readFileSync(new URL('../web/index.html', import.meta.url), 'utf8')
  assert.match(html, /<title[^>]*>[^<]*DSH Model Hub/i)
  const assets = [...html.matchAll(/(?:src|href)=["'](\/assets\/[^"']+)["']/g)].map(match => match[1])
  assert.ok(assets.length >= 2, 'the dashboard should declare public script and style assets')
  assert.ok(assets.some(path => /\.m?js(?:\?|$)/i.test(path)), 'dashboard script should be under /assets/')
  assert.ok(assets.some(path => /\.css(?:\?|$)/i.test(path)), 'dashboard stylesheet should be under /assets/')
  for (const path of assets) {
    assert.match(path, /^\/assets\/[A-Za-z0-9._/-]+$/)
    assert.doesNotMatch(path, /(?:^|\/)\.\.(?:\/|$)/)
    const asset = readFileSync(new URL(`../web/${path.slice('/assets/'.length)}`, import.meta.url), 'utf8')
    assert.ok(asset.length > 0, `missing dashboard asset ${path}`)
  }
  const readWeb = file => readFileSync(new URL(`../web/${file}`, import.meta.url), 'utf8')
  const imports = source => [...source.matchAll(/(?:from\s+|import\s*)["']\.\/([^"']+)["']/g)].map(match => match[1])
  const appImports = imports(readWeb('app.js'))
  const channelImports = imports(readWeb('channels.js'))
  assert.ok(appImports.includes('channels.js'))
  assert.ok(appImports.includes('pool.js'))
  assert.ok(appImports.includes('tools.js'))
  assert.ok(channelImports.includes('routes.js'))
  assert.match(readWeb('app.js'), /credentials:\s*'omit'/)
  for (const file of ['pool.js', 'tools.js', 'routes.js', 'pool.css', 'tools.css']) {
    const source = readWeb(file)
    assert.ok(source.length > 0, `missing dashboard source ${file}`)
  }

  assert.equal(typeof Gateway, 'function')
  for (const method of ['open', 'close', 'handle', 'issueLogin']) {
    assert.equal(typeof Gateway.prototype[method], 'function', `Gateway.prototype.${method}`)
  }
  assert.equal(typeof plugin.controlRoute, 'function')
  assert.equal(typeof plugin.managementTool, 'function')
  const tool = plugin.managementTool({ manage: async () => ({ ok: true, state: {} }) })
  assert.equal(tool.name, 'workbuddy_hub')
  assert.ok(tool.parameters.properties.action.enum.includes('status'))
  for (const ownerAction of ['web-login-code', 'rename', 'alias', 'key-add', 'key-toggle', 'key-remove']) {
    assert.ok(!tool.parameters.properties.action.enum.includes(ownerAction), `${ownerAction} must remain owner-only`)
  }
})

test('installed DSH + two isolated loopback HTTP fixtures + gateway', { timeout: 30000 }, async t => {
  const calls = []
  let readFail = false, active, tool, upstreamStarted, principal = { kind: 'owner' }
  let upstreamSecret = secret
  let catalogRows = [
    { id: 'vendor/alpha', context_length: 240000, max_output_tokens: 32000, reasoning_efforts: ['low', 'high'], supports_vision: true, supports_tool_calls: true, free: true },
    { id: 'beta' },
  ]
  const upstream = createServer(async (req,res)=>{
    const anth = req.url === '/v1/messages'
    if ((anth ? req.headers['x-api-key']!==upstreamSecret : req.headers.authorization!==`Bearer ${upstreamSecret}`) || req.headers.cookie) {
      return res.writeHead(401).end('must not echo ' + secret)
    }
    if (req.url==='/v1/models') {
      if (readFail) return res.writeHead(503).end(secret)
      return res.writeHead(200,{'content-type':'application/json'}).end(JSON.stringify({object:'list',data:[
        ...catalogRows, catalogRows[0],
      ]}))
    }
    const body=await readJson(req,1024*1024)
    calls.push({url:req.url,body})
    if(body.test==='wait'){upstreamStarted();return}
    if(body.test==='fail') return res.writeHead(429,{'retry-after':'8'}).end('bad: '+secret)
    if(body.test==='redirect')return res.writeHead(307,{location:'/v1/models'}).end()
    if(!body.stream)return res.writeHead(200,{'content-type':'application/json'}).end(JSON.stringify({model:body.model,usage:{input_tokens:7,output_tokens:3},choices:[{message:{content:'OK'}}]}))
    res.writeHead(200,{'content-type':'text/event-stream'})
    res.write(': heartbeat\r\n\r\n')
    const send=(choices,usage)=>res.write(`data: ${JSON.stringify({object:'chat.completion.chunk',id:'chatcmpl-x',model:body.model,created:1750000000,choices,usage})}\r\n\r\n`)
    const part=(delta,finish_reason=null)=>send([{index:0,delta,finish_reason}])
    part({role:'assistant'})
    const useTool=!body.messages.some(m=>m.role==='tool')
    if(useTool){
      part({tool_calls:[{index:0,id:'call_1',type:'function',function:{name:'echo',arguments:'{"x":'}}]})
      part({tool_calls:[{index:0,function:{arguments:'42}'}}]})
    }else{part({content:'本'});part({content:'机'})}
    part({},useTool?'tool_calls':'stop')
    send([],{prompt_tokens:21,completion_tokens:4,total_tokens:25,prompt_tokens_details:{cached_tokens:5}})
    res.end('data: [DONE]\n\n')
  })
  const baseURL=`http://${local}:${await listen(upstream)}/v1`
  t.after(()=>close(upstream))
  let legacy = false
  const admin = createServer((req,res)=>legacy ? active.handler(req,res) : active.handler(req,res,{principal}))
  const origin=`http://${local}:${await listen(admin)}`
  t.after(()=>close(admin))
  const probe = createServer()
  const port = await listen(probe)
  await close(probe)
  let root=`http://${local}:${port}`
  const vault = new Map()
  let stored = {channels:[],keys:[],auto:true,revision:0,clientHash:'',port}
  let metricsStored = null
  const context = new Context()
  t.after(()=>context.fiber.dispose())
  const backend={kv:{open:async descriptor=>descriptor.name.startsWith('workbuddy_metrics_') ? ({
    loadAll:async()=>({global:structuredClone(metricsStored)}),
    setGlobal:async state=>{assert.ok(!JSON.stringify(state).includes(secret));metricsStored=structuredClone(state)},close:async()=>{},
  }) : ({
    loadAll:async()=>({global:structuredClone(stored)}),
    setGlobal:async state=>{assert.ok(!JSON.stringify(state).includes(secret));stored=structuredClone(state)},close:async()=>{},
  })}}
  context.provide('storage',{backend:{get:()=>backend}})
  context.provide('storage.backend.json',backend)
  const webServer={register:r=>{active=r;return()=>{active=null}}}
  context.provide('webServer',webServer)
  context.provide('credentials',{
    readRecord:async id=>{
      if (id === 'llm-pi-ai/wb-mobile') return undefined // pi-ai's own optional login, not a plugin grant
      assert.match(id,/^workbuddy-hub\/c[a-f0-9]+$/)
      return vault.get(id)
    },
    modifyRecord:async(id,fn)=>{vault.set(id,await fn(vault.get(id)))},deleteRecord:async id=>vault.delete(id),
    resolve:async()=>undefined,
  })
  context.provide('tools',{register:definition=>{tool=definition;return()=>{tool=null}}})
  await context.plugin(LlmRuntime)
  await context.plugin(pi,{providers:{'old-provider':{api:'openai-completions',baseURL,models:[{id:'old'}]}}})
  legacy = !context.get('piAiProviders')
  assert.equal(plugin.inject.includes('piAiProviders'), !legacy)
  if (legacy) {
    webServer.port=admin.address().port
    const { HostConnectionService }=host('@deepseek-ai/dsh-client-connection')
    new HostConnectionService(context,[],{isAuthenticated:()=>principal?.kind==='owner',authenticateApi:()=>undefined})
  } else webServer.getOrigin=()=>origin
  const mount=async()=>{const f=context.plugin(plugin);await f;assert.ok(active);return {f}}
  const {f}=await mount()
  assert.equal(active.auth,'required')
  assert.equal(tool.name,'workbuddy_hub')
  const agent=async args=>JSON.parse(await tool.execute(args,{signal:deadline()}))
  const panel=async(action,fields={},source=origin,as={kind:'owner'})=>{
    principal=as
    const r=await fetch(origin+plugin.adminPath,{method:'POST',headers:{origin:source,'content-type':'application/json','x-wb-panel':'2'},
      body:JSON.stringify({action,revision:stored.revision,...fields}),signal:deadline()})
    const value=await r.json()
    assert.ok(!JSON.stringify(value).includes(secret))
    return value
  }
  const consolePost=async(path,body,token,overrides={})=>fetch(root+path,{method:'POST',signal:deadline(),
    headers:{origin:root,'content-type':'application/json','x-wb-console':'3',...(token?{authorization:`Bearer ${token}`}:{ }),...overrides},
    body:body===undefined?undefined:JSON.stringify(body)})
  const manage=async(token,action,fields={})=>{
    const r=await consolePost('/console/manage',{action,revision:stored.revision,...fields},token)
    const value=await r.json()
    assert.ok(!JSON.stringify(value).includes(secret))
    assert.ok(!JSON.stringify(value).includes(external))
    if(value.state) stored={...stored,revision:value.state.revision}
    return {response:r,value}
  }
  const getConsoleLogin=async()=>{
    const issued=await panel('web-login-code')
    assert.equal(issued.ok,true,JSON.stringify(issued))
    assert.deepEqual(Object.keys(issued).sort(),['login','ok','state'])
    assert.equal(typeof issued.login.code,'string')
    assert.ok(issued.login.code.length>0)
    const codeExpires=typeof issued.login.expiresAt==='number'?issued.login.expiresAt:Date.parse(issued.login.expiresAt)
    assert.ok(codeExpires>Date.now())
    const login=await consolePost('/console/login',{code:issued.login.code})
    assert.equal(login.status,200)
    const data=await login.json()
    assert.equal(data.ok,true)
    assert.equal(typeof data.token,'string')
    const tokenExpires=typeof data.expiresAt==='number'?data.expiresAt:Date.parse(data.expiresAt)
    assert.ok(tokenExpires>Date.now())
    assert.deepEqual(Object.keys(data).sort(),['expiresAt','ok','token'])
    return {token:data.token,code:issued.login.code}
  }
  const gateway=async(path,body,key=external)=>fetch(root+path,{method:body?'POST':'GET',signal:deadline(),
    headers:{'content-type':'application/json',authorization:`Bearer ${key}`,cookie:'not-forwarded=1'},body:body?JSON.stringify(body):undefined})
  assert.equal((await panel('status',{},'https://example.org')).code,'denied')
  assert.equal((await agent({action:'add'})).code,'denied')
  assert.equal((await agent({action:'status'})).running,true)
  assert.equal((await (await gateway('/health')).json()).ready,false)
  assert.equal((await gateway('/v1/models')).status,401)

  // The dashboard is public, while every control action has an independent, one-time login.
  const publicPage=await fetch(root+'/',{signal:deadline()})
  assert.equal(publicPage.status,200)
  assert.match(publicPage.headers.get('content-type'),/^text\/html; charset=utf-8$/)
  const publicHtml=await publicPage.text()
  assert.match(publicHtml,/DSH Model Hub/i)
  const assetPaths=[...publicHtml.matchAll(/(?:src|href)=["'](\/assets\/[^"']+)["']/g)].map(m=>m[1])
  assert.ok(assetPaths.length>=2)
  for(const path of assetPaths){
    const response=await fetch(root+path,{signal:deadline()})
    assert.equal(response.status,200,path)
    assert.match(response.headers.get('content-type'),/^(?:text\/|application\/javascript)/,path)
    assert.ok((await response.arrayBuffer()).byteLength>0,path)
  }
  const transitiveAssets=['/assets/channels.js','/assets/operations.js','/assets/pool.js','/assets/tools.js','/assets/routes.js']
  for(const path of transitiveAssets){
    const response=await fetch(root+path,{signal:deadline()})
    assert.equal(response.status,200,path)
    assert.match(response.headers.get('content-type'),/javascript/i,path)
  }
  assert.equal((await fetch(root+'/',{headers:{cookie:'dsh-session=fake'},signal:deadline()})).status,200)
  assert.equal((await fetch(root+'/assets/base.css',{headers:{cookie:'dsh-session=fake'},signal:deadline()})).status,200)
  for(const path of ['/v1','/v1/']){
    const response=await fetch(root+path,{headers:{accept:'text/html'},signal:deadline()})
    assert.equal(response.status,200,path)
    assert.match(await response.text(),/DSH Model Hub/i)
  }
  const hubAlias=await fetch(root+'/hub',{headers:{accept:'text/html'},signal:deadline()})
  assert.equal(hubAlias.status,200)
  assert.match(await hubAlias.text(),/DSH Model Hub/i)
  const consoleAlias=await fetch(root+'/console',{headers:{accept:'text/html'},signal:deadline()})
  assert.equal(consoleAlias.status,200)
  assert.match(await consoleAlias.text(),/DSH Model Hub/i)
  assert.equal((await fetch(root+'/legacy',{headers:{accept:'text/html'},signal:deadline()})).status,404)
  const unauthManage=await consolePost('/console/manage',{action:'status',revision:stored.revision})
  assert.equal(unauthManage.status,401)
  assert.equal((await consolePost('/console/login',{code:'not-a-real-code'},undefined,{'x-wb-console':'2'})).status,403)
  assert.equal((await consolePost('/console/login',{code:'not-a-real-code'},undefined,{origin:'https://attacker.invalid'})).status,403)
  const nonOwner=await panel('web-login-code',{},origin,{kind:'agent'})
  assert.equal(nonOwner.code,'denied')
  assert.equal(nonOwner.login,undefined)
  const auth=await getConsoleLogin()
  const consoleToken=auth.token
  const replay=await consolePost('/console/login',{code:auth.code})
  assert.notEqual(replay.status,200,'login code must be single-use')
  const initialStatus=await manage(consoleToken,'status')
  assert.equal(initialStatus.response.status,200)
  assert.equal(initialStatus.value.ok,true)
  assert.equal(initialStatus.value.state.revision,stored.revision)
  for(const [action,fields,status,code] of [
    ['start',{},403,'denied'],['stop',{},403,'denied'],
    ['port',{port:8791},400,'request'],['client',{hash:digest(external)},403,'denied'],
  ]){
    const refused=await manage(consoleToken,action,fields)
    assert.equal(refused.response.status,status,`${action} remains outside the browser console action allowlist`)
    assert.equal(refused.value.code,code,action)
  }
  assert.equal((await fetch(root+'/console/manage',{method:'POST',headers:{origin:root,'content-type':'application/json','x-wb-console':'3',authorization:'Bearer wrong'},body:JSON.stringify({action:'status'})})).status,401)
  assert.equal((await consolePost('/console/manage',{action:'status',revision:stored.revision},consoleToken,{'x-wb-console':'2'})).status,403)
  assert.equal((await consolePost('/console/manage',{action:'status',revision:stored.revision},consoleToken,{origin:'https://attacker.invalid'})).status,403)
  assert.equal((await consolePost('/console/manage',{action:'status',revision:stored.revision},consoleToken,{'content-type':'text/plain'})).status,415)
  assert.equal((await consolePost('/console/manage',{action:'status',revision:stored.revision},consoleToken,{cookie:'dsh-session=must-not-forward'})).status,403)
  assert.equal((await consolePost('/console/play',{model:'fixture/missing',messages:[{role:'user',content:'test'}],stream:true})).status,401)

  assert.equal((await panel('add',{name:'wrong',baseURL,apiKey:'wrong'})).code,'auth')
  assert.equal(vault.size,0)
  assert.equal((await panel('client',{hash:digest(external)})).ok,true)
  const added=(await manage(consoleToken,'add',{name:'Fixture',baseURL,apiKey:secret})).value
  assert.equal(added.ok,true,JSON.stringify(added))
  const id=added.state.channels[0].id
  const provider='wb-mobile', model=`${id}/vendor/alpha`
  assert.equal(added.state.modelCount,2)
  const listed=await (await gateway('/v1/models')).json()
  assert.deepEqual(listed.data.map(m=>m.id),[model,id+'/beta'])
  assert.equal(listed.data[0].supports_vision,true)
  assert.equal(listed.data[0].supports_tool_calls,true)
  assert.equal(listed.data[0].free,true)
  assert.equal(Object.hasOwn(listed.data[1], 'free'),false,'unknown price must not be advertised as free')
  assert.equal(Object.hasOwn(listed.data[1], 'supports_tool_calls'),false,'unknown tool support must remain unknown')
  assert.equal((await context.llm.listModels(provider)).length,2)
  assert.equal((await context.llm.resolveModelInfo(provider,model)).context.contextWindow,240000)

  const renamed=(await manage(consoleToken,'rename',{id,name:'Renamed Fixture'})).value
  assert.equal(renamed.state.channels[0].name,'Renamed Fixture')
  const selected=(await manage(consoleToken,'select',{id,selected:['vendor/alpha']})).value
  assert.deepEqual(selected.state.channels[0].selected,['vendor/alpha'])
  assert.equal(selected.state.modelCount,1)
  const aliased=(await manage(consoleToken,'alias',{id,model:'vendor/alpha',alias:'friendly-alpha'})).value
  const aliasId=`${id}/friendly-alpha`
  assert.equal(aliased.state.channels[0].aliases['vendor/alpha'],'friendly-alpha')
  const aliasedList=await (await gateway('/v1/models')).json()
  assert.ok(aliasedList.data.some(row=>row.id===aliasId),JSON.stringify(aliasedList))
  assert.equal(aliasedList.data.some(row=>row.id===`${id}/beta`),false)
  const prefixed=(await manage(consoleToken,'routing',{id,prefix:'team',protocol:'openai',fallbackId:'',media:false,confirm:true})).value
  assert.equal(prefixed.state.channels[0].prefix,'team')
  const publicPrefix='team/vendor/alpha', publicAlias='team/friendly-alpha'
  const prefixedList=await (await gateway('/v1/models')).json()
  assert.ok(prefixedList.data.some(row=>row.id===publicPrefix),JSON.stringify(prefixedList))
  assert.ok(prefixedList.data.some(row=>row.id===publicAlias),JSON.stringify(prefixedList))
  assert.equal((await context.llm.listModels(provider)).some(row=>row.id===publicPrefix),false,'DSH provider keeps its stable channel ID')

  // Local key scopes are hashed at rest, canonicalize aliases to their source model,
  // and cannot widen access beyond that selected model.
  const scopedKey='fixture-local-app-key-v3'
  const keyHash=digest(scopedKey)
  const keyAdded=(await manage(consoleToken,'key-add',{name:'Scoped fixture',hash:keyHash,models:[aliasId]})).value
  const localKey=keyAdded.state.keys.find(row=>row.name==='Scoped fixture')
  assert.ok(localKey)
  assert.deepEqual(localKey.models,[model])
  assert.equal(localKey.enabled,true)
  assert.deepEqual(Object.keys(localKey).sort(),['created','enabled','id','models','name'])
  assert.ok(!JSON.stringify(keyAdded).includes(keyHash))
  assert.ok(!JSON.stringify(keyAdded).includes(scopedKey))
  const scopedModels=await (await gateway('/v1/models',undefined,scopedKey)).json()
  assert.ok(scopedModels.data.some(row=>row.id===aliasId),JSON.stringify(scopedModels))
  assert.ok(scopedModels.data.some(row=>row.id===publicPrefix),JSON.stringify(scopedModels))
  assert.ok(scopedModels.data.some(row=>row.id===publicAlias),JSON.stringify(scopedModels))
  assert.equal(scopedModels.data.some(row=>row.id===`${id}/beta`||row.id==='team/beta'),false)
  assert.equal(scopedModels.data.some(row=>row.id===`${id}/beta`),false)
  const aliasCall=await gateway('/v1/chat/completions',{model:aliasId,messages:[]},scopedKey)
  assert.equal(aliasCall.status,200)
  assert.equal(calls.at(-1).body.model,'vendor/alpha')
  const prefixedCall=await gateway('/v1/chat/completions',{model:publicPrefix,messages:[]},scopedKey)
  assert.equal(prefixedCall.status,200)
  assert.equal(calls.at(-1).body.model,'vendor/alpha')
  const prefixedAliasCall=await gateway('/v1/chat/completions',{model:publicAlias,messages:[]},scopedKey)
  assert.equal(prefixedAliasCall.status,200)
  assert.equal(calls.at(-1).body.model,'vendor/alpha')
  assert.equal((await gateway('/v1/chat/completions',{model:`${id}/beta`,messages:[]},scopedKey)).status,404)

  const disabledKey=(await manage(consoleToken,'key-toggle',{id:localKey.id,enabled:false})).value
  assert.equal(disabledKey.state.keys.find(row=>row.id===localKey.id).enabled,false)
  assert.equal((await gateway('/v1/models',undefined,scopedKey)).status,401)
  await manage(consoleToken,'key-toggle',{id:localKey.id,enabled:true})
  assert.equal((await gateway('/v1/models',undefined,scopedKey)).status,200)
  const removedKey=(await manage(consoleToken,'key-remove',{id:localKey.id,confirm:true})).value
  assert.equal(removedKey.state.keys.some(row=>row.id===localKey.id),false)
  assert.equal((await gateway('/v1/models',undefined,scopedKey)).status,401)

  // Rotating an upstream credential replaces only the fake in-memory grant.
  const rotatedSecret='fixture-upstream-key-rotated'
  const rotated=(await manage(consoleToken,'rotate',{id,apiKey:rotatedSecret})).value
  assert.equal(rotated.ok,true,JSON.stringify(rotated))
  assert.ok(!JSON.stringify(rotated).includes(rotatedSecret))
  upstreamSecret=rotatedSecret
  assert.equal((await manage(consoleToken,'sync',{id})).value.ok,true)
  assert.equal((await gateway('/v1/models')).status,200)

  // Synchronization refreshes the catalog while preserving only the explicit selection.
  catalogRows=[catalogRows[0],{id:'gamma'}]
  const synced=(await manage(consoleToken,'sync',{id})).value
  assert.equal(synced.state.channels[0].models.some(row=>row.id==='gamma'),true)
  assert.deepEqual(synced.state.channels[0].selected,['vendor/alpha'])
  assert.equal(synced.state.channels[0].models.some(row=>row.id==='beta'),false)
  const aliasRemoved=(await manage(consoleToken,'alias',{id,model:'vendor/alpha',alias:''})).value
  assert.equal(aliasRemoved.state.channels[0].aliases['vendor/alpha'],undefined)

  const messages=[{role:'user',content:[{type:'text',text:'echo 42'}]}]
  const inferenceOffset=calls.length
  async function inference(kind){
    const result=new BlockAssembler()
    for await(const c of context.llm.stream({provider,model,reasoningEffort:'high',messages,signal:deadline(),tools:[{
      name:'echo',description:'Echo a number',parameters:{type:'object',properties:{x:{type:'number'}}},
    }]}))result.push(c)
    assert.equal(result.finish.kind,kind,JSON.stringify(result.finish))
    assert.equal(result.usage.totalTokens,25)
    return result
  }
  const first=await inference('tool-calls')
  assert.equal(first.blocks()[0].arguments,'{"x":42}')
  assert.equal(calls[inferenceOffset].body.model,'vendor/alpha')
  assert.equal(calls[inferenceOffset].body.reasoning_effort,'high')
  assert.equal(calls[inferenceOffset].body.max_tokens,32000)
  messages.push(first.message({provider,model}),{role:'tool',toolCallId:'call_1',id:'r',source:{kind:'tool',callId:'call_1'},content:[{type:'text',text:'42'}]})
  assert.equal((await inference('stop')).blocks()[0].text,'本机')
  assert.equal(calls[inferenceOffset+1].body.messages.at(-1).tool_call_id,'call_1')
  console.log('PASS: DSH picker, ephemeral auth, SSE, tools, replay, reasoning and usage')
  const play=await consolePost('/console/play',{
    model,messages:[{role:'user',content:'面板流式测试'}],stream:true,
  },consoleToken)
  assert.equal(play.status,200)
  assert.match(play.headers.get('content-type'),/^text\/event-stream(?:;|$)/)
  const playEvents=await play.text()
  assert.match(playEvents,/^data:/m)
  assert.match(playEvents,/"finish_reason":/)
  assert.match(playEvents,/\[DONE\]/)
  assert.ok(!playEvents.includes(secret))
  assert.ok(!playEvents.includes(consoleToken))
  for (const path of ['/v1/responses','/v1/messages','/v1/chat/completions']) {
    const r=await gateway(path,{model,messages:[],input:'test'})
    assert.equal((await r.json()).model,model)
    assert.equal(calls.at(-1).url,path)
  }
  const fail=await gateway('/v1/chat/completions',{model,messages:[],test:'fail'})
  assert.equal(fail.status,429);assert.equal(fail.headers.get('retry-after'),'8');assert.ok(!(await fail.text()).includes(secret))
  assert.equal((await gateway('/v1/chat/completions',{model,messages:[],test:'redirect'})).status,502)
  const history=(await manage(consoleToken,'status')).value.state
  assert.ok(history.stats.requests>=6)
  assert.ok(history.stats.failed>=1)
  assert.ok(history.stats.input>=0 && history.stats.output>=0)
  assert.ok(history.recent.length>0)
  assert.ok(history.recent.every(row=>Number.isFinite(row.at)&&Number.isFinite(row.ms)
    && typeof row.model==='string'&&Number.isInteger(row.status)
    && Number.isFinite(row.input)&&Number.isFinite(row.output)))
  const historyJson=JSON.stringify({stats:history.stats,recent:history.recent})
  for(const privateValue of [secret,external,scopedKey,keyHash,'echo 42','面板流式测试']){
    assert.ok(!historyJson.includes(privateValue),`history leaked ${privateValue}`)
  }
  assert.ok(!historyJson.includes('messages'))
  readFail=true
  assert.equal((await agent({action:'sync',id})).code,'busy')
  assert.equal((await context.llm.listModels(provider)).length,1)
  readFail=false
  assert.equal((await agent({action:'select',id,selected:['vendor/alpha']})).modelCount,1)
  assert.equal((await panel('sync',{id})).state.modelCount,1)
  assert.equal((await panel('toggle',{id,enabled:false,revision:0})).code,'stale')
  assert.equal((await gateway('/v1/chat/completions',{model:id+'/beta',messages:[]})).status,404)
  assert.equal((await panel('toggle',{id,enabled:false})).state.ready,false)
  assert.equal((await panel('toggle',{id,enabled:true})).state.ready,true)
  const second=await panel('add',{baseURL,name:'Manual',manual:'vendor/alpha',apiKey:secret})
  assert.equal(second.state.modelCount,2)
  assert.equal((await panel('remove',{id:second.state.channels[1].id,confirm:true})).ok,true)
  assert.equal(vault.size,1)
  const staleLoginCode=(await panel('web-login-code')).login.code
  const newPortProbe=createServer()
  const newPort=await listen(newPortProbe)
  await close(newPortProbe)
  const started=new Promise(resolve=>{upstreamStarted=resolve})
  const pending=gateway('/v1/chat/completions',{model,messages:[],test:'wait'}).catch(()=>null)
  await started
  assert.equal((await agent({action:'stop'})).running,false)
  await pending
  assert.equal(stored.auto,false)
  const stoppedLogin=await panel('web-login-code')
  assert.equal(stoppedLogin.code,'stopped')
  assert.equal(stoppedLogin.status,503)
  assert.equal(stoppedLogin.login,undefined)
  const changedPort=await panel('port',{port:newPort})
  assert.equal(changedPort.ok,true,JSON.stringify(changedPort))
  assert.equal(changedPort.state.port,newPort)
  assert.deepEqual(context.llm.listProviders().map(p=>p.id),['old-provider'])
  await f.dispose()
  assert.equal(active,null)
  const {f:next}=await mount()
  assert.equal((await agent({action:'status'})).running,false)
  root=`http://${local}:${newPort}`
  assert.equal((await panel('start')).state.ready,true)
  assert.equal((await gateway('/v1/models')).status,200)
  assert.equal((await consolePost('/console/manage',{action:'status',revision:stored.revision},consoleToken)).status,401)
  assert.notEqual((await consolePost('/console/login',{code:staleLoginCode})).status,200)
  const renewed=await getConsoleLogin()
  assert.equal((await manage(renewed.token,'status')).response.status,200)
  assert.equal((await panel('client',{hash:''})).state.client,false)
  assert.equal((await gateway('/v1/models')).status,401)
  assert.equal((await panel('remove',{id,confirm:true})).state.channels.length,0)
  assert.equal(vault.size,0)
  const logout=await consolePost('/console/logout',{},renewed.token)
  assert.equal(logout.status,200)
  assert.equal((await consolePost('/console/manage',{action:'status',revision:stored.revision},renewed.token)).status,401)
  await next.dispose()
  assert.equal(tool,null)
  await assert.rejects(fetch(root+'/health',{signal:deadline()}))
  console.log('PASS: passthrough, redaction, cancellation, persistence, channel isolation, stop/start, cleanup')
})
