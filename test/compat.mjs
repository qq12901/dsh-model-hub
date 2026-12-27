import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { EventEmitter } from 'node:events'
import { hostPort, legacyOwner, registerProvider } from '../compat.js'
import { adminPath, controlRoute, inject } from '../index.js'

test('host port preserves the management loop guard on both WebServer APIs', () => {
  assert.equal(hostPort({ port: 3088 }), 3088)
  assert.equal(hostPort({ port: 3088, getOrigin: () => 'https://localhost:9443' }), 9443)
  assert.equal(hostPort({ getOrigin: () => 'https://localhost' }), 443)
  assert.equal(hostPort({ getOrigin: () => 'http://localhost' }), 80)
  for (const port of [0, undefined, -1, 65536, '3088']) assert.throws(() => hostPort({ port }))
})

test('legacy admission requires the authenticated operator or an explicit owner', () => {
  const operator = {}, req = {}
  const check = (result, overrides = {}) => legacyOwner({ get: name => {
    assert.equal(name, 'connection')
    return { operator, requestRejection() {}, admit: input => input === req ? result : null, ...overrides }
  } }, req)
  assert.equal(check({ peer: operator }), true)
  assert.equal(check({ peer: { principal: { kind: 'owner' } } }), true)
  for (const result of [null, {}, { rejection: 401, peer: operator }, { peer: {} }, { peer: null },
    { peer: { principal: { kind: 'agent' } } }]) assert.equal(check(result), false)
  assert.equal(check({ peer: operator }, { requestRejection: undefined }), false)
  assert.equal(check({}, { operator: undefined }), false)
  assert.equal(check({}, { admit() { throw new Error('closed') } }), false)
  assert.equal(legacyOwner({ get: () => undefined }, req), false)
  operator.principal = { kind: 'guest' }
  assert.equal(check({ peer: operator }), false)
})

test('an explicit non-owner or missing modern peer never falls back to old browser admission', async () => {
  let attempts = 0
  const route = controlRoute({ ctx: { get() { attempts++; return undefined } } })
  for (const peer of [undefined, null, {}, { principal: { kind: 'guest' } }]) {
    const req = { url: adminPath, method: 'POST', headers: { host: 'localhost', origin: 'http://localhost',
      'content-type': 'application/json', 'x-wb-panel': '2' }, socket: { remoteAddress: '127.0.0.1' } }
    const res = Object.assign(new EventEmitter(), { writeHead(status) { this.status = status; return this }, end() {} })
    await route.handler(req, res, peer)
    assert.equal(res.status, 403)
  }
  assert.equal(attempts, 0)
})

test('settings slots mount and release on both client APIs', () => {
  const code = readFileSync(new URL('../client.js', import.meta.url), 'utf8')
  for (const modern of [false, true]) {
    let module
    runInNewContext(code, { window: { __ModuleLoader__: { load(value) { module = value } } } })
    const ui = module.factory(() => ({ createElement() {} }))
    const slots = new Set(), cleanup = [], injected = []
    const ctx = {
      effect(fn) { cleanup.push(fn()) },
      locale: { register: () => () => {}, bind: () => key => key },
      slots: { register(slot) { slots.add(slot.name); return () => slots.delete(slot.name) } },
    }
    if (modern) ctx.slots.inject = (name, fn) => { injected.push(name); ctx.effect(fn) }
    ui.apply(ctx)
    assert.deepEqual([...slots], ['settings.section', 'settings.models.footer'])
    assert.deepEqual(injected, modern ? [...slots] : [])
    for (const dispose of cleanup.reverse()) dispose()
    assert.equal(slots.size, 0)
  }
})

test('provider registration uses only the live route and drops stale adapter snapshots', async () => {
  const provider = 'wb-mobile'
  const gateway = { server: {}, port: 8789, baseURL: 'http://127.0.0.1:8789/v1', token: 'fixture-only' }
  const profile = { displayName: 'Hub', api: 'openai-completions', baseURL: gateway.baseURL, models: [],
    retryPolicy: { mode: 'normal', maxRetries: 1, retryableCodes: ['RATE_LIMIT'] } }
  let adapter, disposed = false, reject = false
  const handle = Object.assign(() => { disposed = true }, { replace() { if (reject) throw new Error('conflict') } })
  const registry = { register: (id, input) => { assert.equal(id, provider); assert.equal(input, profile); return handle } }
  const modern = inject.includes('piAiProviders')
  const hub = { gateway, ctx: { get: () => modern ? registry : undefined, llm: {
    registerAdapter(ids, value) { assert.deepEqual(ids, [provider]); adapter = value; return handle },
  } } }
  hub.registration = registerProvider(hub, provider, profile)
  if (modern) {
    assert.equal(adapter, undefined)
    assert.throws(() => registerProvider({ gateway, ctx: { get: () => undefined } }, provider, profile))
  } else {
    const { profiles, resolveApiKey } = adapter.config
    const original = profiles().get(provider)
    assert.equal(await resolveApiKey(provider, original), gateway.token)
    await assert.rejects(resolveApiKey('other', original))
    reject = true
    assert.throws(() => hub.registration.replace(profile), /conflict/)
    assert.equal(profiles().get(provider), original)
    reject = false
    hub.registration.replace(profile)
    await assert.rejects(resolveApiKey(provider, original))
    const current = profiles().get(provider)
    gateway.port++
    await assert.rejects(resolveApiKey(provider, current))
    gateway.port--
    hub.registration()
    await assert.rejects(resolveApiKey(provider, current))
  }
  if (modern) hub.registration()
  assert.equal(disposed, true)
})
