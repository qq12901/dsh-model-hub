import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Hub } from '../hub.js'
import { digest } from '../gateway.js'
import { validateManagement } from '../console.js'

function fixture() {
  const disk={value:{revision:0,port:8789,auto:false,channels:[],clientHash:'',keys:[]}}
  const credentials=new Map()
  const unit={async loadAll(){return {global:structuredClone(disk.value)}},async setGlobal(value){disk.value=structuredClone(value)}}
  const ctx={webServer:{getOrigin:()=> 'http://127.0.0.1:3088'},credentials:{async readRecord(name){return credentials.get(name)||null},async modifyRecord(name,update){credentials.set(name,await update(credentials.get(name)))},async deleteRecord(name){credentials.delete(name)}},llm:{listProviders:()=>[]},emit(){},piAiProviders:{register(){return Object.assign(()=>{},{replace(){}})}}}
  return {disk,unit,ctx,newHub:()=>new Hub(ctx,unit)}
}
async function login(gateway){const origin=`http://127.0.0.1:${gateway.port}`,login=gateway.issueLogin();const r=await fetch(`${origin}/console/login`,{method:'POST',headers:{origin,'x-wb-console':'3','content-type':'application/json'},body:JSON.stringify({code:login.code})});assert.equal(r.status,200);return (await r.json()).token}
async function manage(gateway,token,revision,action,payload={}){const origin=`http://127.0.0.1:${gateway.port}`,r=await fetch(`${origin}/console/manage`,{method:'POST',headers:{origin,'x-wb-console':'3',authorization:`Bearer ${token}`,'content-type':'application/json'},body:JSON.stringify({action,revision,...payload})});return {status:r.status,result:await r.json()}}

test('seven preference fields save through console and survive hub reload; old four-field update preserves extras',async t=>{
  const env=fixture();let hub=env.newHub();await hub.init();await hub.gateway.open(0);t.after(async()=>{if(hub.gateway.server)await hub.gateway.close()})
  let token=await login(hub.gateway);let response=await manage(hub.gateway,token,hub.state.revision,'preferences',{preferences:{maxBodyBytes:8388608,bodyMemoryBudgetBytes:16777216,firstByteTimeoutMs:45000,aliasesEnabled:false,messagesEnabled:false,timeZone:'America/New_York',retentionDays:30}})
  assert.equal(response.status,200);assert.equal(response.result.ok,true);assert.deepEqual(response.result.state.preferences,{maxBodyBytes:8388608,bodyMemoryBudgetBytes:16777216,firstByteTimeoutMs:45000,aliasesEnabled:false,messagesEnabled:false,timeZone:'America/New_York',retentionDays:30})
  const legacy=validateManagement({action:'preferences',revision:response.result.state.revision,preferences:{maxBodyBytes:4194304,firstByteTimeoutMs:60000,aliasesEnabled:true,messagesEnabled:true}})
  response=await manage(hub.gateway,token,response.result.state.revision,'preferences',{preferences:legacy.preferences})
  assert.equal(response.result.ok,true);assert.equal(response.result.state.preferences.timeZone,'America/New_York');assert.equal(response.result.state.preferences.retentionDays,30);assert.equal(response.result.state.preferences.bodyMemoryBudgetBytes,16777216)
  const invalid=await manage(hub.gateway,token,response.result.state.revision,'preferences',{preferences:{...response.result.state.preferences,maxBodyBytes:16777216,bodyMemoryBudgetBytes:8388608}})
  assert.equal(invalid.result.ok,false)
  await hub.gateway.close();hub=env.newHub();await hub.init();assert.deepEqual(hub.state.preferences,response.result.state.preferences)
})

test('console key scope supports explicit empty model set and reloads without widening',async t=>{
  const env=fixture();let hub=env.newHub();await hub.init();await hub.gateway.open(0);t.after(async()=>{if(hub.gateway.server)await hub.gateway.close()})
  let token=await login(hub.gateway);let r=await manage(hub.gateway,token,hub.state.revision,'add',{name:'Fixture',baseURL:'http://127.0.0.1:49183/v1',apiKey:'fixture-secret',manual:'one-model'});assert.equal(r.result.ok,true)
  let state=r.result.state;const channel=state.channels[0]
  r=await manage(hub.gateway,token,state.revision,'key-add',{name:'Scoped key',hash:digest('local-fixture-key'),models:[`${channel.id}/one-model`]});assert.equal(r.result.ok,true);state=r.result.state
  const key=state.keys[0]
  r=await manage(hub.gateway,token,state.revision,'key-scope',{id:key.id,models:[],groups:[],channels:[channel.id]});assert.equal(r.result.ok,true);state=r.result.state
  assert.equal(state.keys[0].modelScopeSet,true);assert.deepEqual(state.keys[0].models,[])
  await hub.gateway.close();hub=env.newHub();await hub.init();assert.equal(hub.state.keys[0].modelScopeSet,true);assert.deepEqual(hub.state.keys[0].models,[])
})
