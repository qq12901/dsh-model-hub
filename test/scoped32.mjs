import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { test } from 'node:test'
import { Gateway, digest } from '../gateway.js'
import { authorizeGroup, resolveGroupCandidates } from '../access.js'
import { resolveDirectory } from '../directory.js'

const raw = 'vendor/model'
const short = 'model'
const groupId = 'g123456789abc'
const channelA = 'c111111111111'
const channelB = 'c222222222222'

async function upstream() {
  const hits = []
  const server = createServer(async (req, res) => {
    let text = ''
    for await (const chunk of req) text += chunk
    hits.push({ model: JSON.parse(text).model, headers: req.headers })
    res.setHeader('content-type', 'application/json')
    res.end(JSON.stringify({ id: 'x', model: raw, choices: [{ message: { role: 'assistant', content: raw }, finish_reason: 'stop' }] }))
  })
  server.listen(0, '127.0.0.1'); await once(server, 'listening')
  return { url: `http://127.0.0.1:${server.address().port}/v1`, hits,
    close: async () => { const done = once(server, 'close'); server.close(); server.closeAllConnections(); await done } }
}

function fixture(a, b) {
  const named = 'named-scope-key'
  const channels = [
    { id: channelA, name: 'A', enabled: true, prefix: 'vendor', baseURL: a.url, protocol: 'openai',
      models: [{ id: raw, input: ['text'] }, { id: short, input: ['text'] }], selected: [raw, short] },
    { id: channelB, name: 'B', enabled: true, baseURL: b.url, protocol: 'openai',
      models: [{ id: raw, input: ['text'] }, { id: short, input: ['text'] }], selected: [raw, short] },
  ]
  const group = { id: groupId, name: 'same-suffix', enabled: true, mode: 'round_robin',
    sticky: { enabled: true, ttlMs: 60000 }, failure: { maxRetries: 0 }, models: [
      { id: `${channelA}/${raw}`, channelId: channelA, enabled: true, concurrencyLimit: 1 },
      { id: `${channelB}/${raw}`, channelId: channelB, enabled: true, concurrencyLimit: 2 },
    ] }
  const key = { id: 'k1111111111111111', enabled: true, hash: digest(named), groups: [groupId],
    models: [`${channelA}/${raw}`, `${channelB}/${raw}`], channels: [channelA, channelB] }
  const owner = { state: { channels, groups: [group], keys: [key], clientHash: '',
    preferences: { aliasesEnabled: false } }, models: () => [], key: async channel => `upstream-${channel.id}`,
    metrics: { record() {}, event() {} } }
  return { owner, named, group }
}

test('group raw names preserve every slash and cannot leak same-suffix members', () => {
  const state = { channels: [
    { id: channelA, enabled: true, prefix: 'vendor', models: [{ id: raw }, { id: short }], selected: [raw, short] },
    { id: channelB, enabled: true, models: [{ id: raw }, { id: short }], selected: [raw, short] },
  ], groups: [{ id: groupId, enabled: true, models: [
    { id: `${channelA}/${raw}`, channelId: channelA, enabled: true, concurrencyLimit: 1 },
    { id: `${channelB}/${raw}`, channelId: channelB, enabled: true, concurrencyLimit: 2 },
  ] }], keys: [{ id: 'key', enabled: true, groups: [groupId], models: [`${channelA}/${raw}`, `${channelB}/${raw}`], channels: [channelA, channelB] }] }
  const key = state.keys[0]
  assert.deepEqual(authorizeGroup(state, key, groupId, raw).members.map(row => [row.modelId, row.canonicalId, row.concurrencyLimit]), [
    [raw, `${channelA}/${raw}`, 1], [raw, `${channelB}/${raw}`, 2],
  ])
  assert.deepEqual(resolveGroupCandidates(state, groupId, raw).members.map(row => row.modelId), [raw, raw])
  assert.throws(() => authorizeGroup(state, key, groupId, short), { code: 'model' })
  assert.throws(() => resolveGroupCandidates(state, groupId, short), { code: 'model' })
  const directory = resolveDirectory(state, { model: raw, groupId, keyId: key.id })
  assert.equal(directory.code, 'ambiguous')
  assert.deepEqual(directory.candidates.map(row => row.modelId), [raw, raw])
  assert.deepEqual(resolveDirectory(state, { canonicalId: `${channelA}/${raw}`, groupId, keyId: key.id }), {
    ok: true, channelId: channelA, modelId: raw, canonicalId: `${channelA}/${raw}`, groupId, concurrencyLimit: 1,
  })
})

test('raw c-prefixed group name beats another member canonical spelling for named, internal, and directory routes', async t => {
  const a = await upstream(), b = await upstream()
  t.after(async () => { await a.close(); await b.close() })
  const collidingRaw = `${channelB}/model`
  const named = 'raw-collision-key'
  const key = { id: 'k9999999999999999', enabled: true, hash: digest(named), groups: [groupId],
    models: [`${channelA}/${collidingRaw}`], channels: [channelA] }
  const group = { id: groupId, enabled: true, mode: 'primary', sticky: { enabled: false, ttlMs: 0 }, failure: { maxRetries: 0 }, models: [
    { id: `${channelA}/${collidingRaw}`, channelId: channelA, enabled: true },
    { id: `${channelB}/model`, channelId: channelB, enabled: true },
  ] }
  const state = { channels: [
    { id: channelA, enabled: true, baseURL: a.url, protocol: 'openai', models: [{ id: collidingRaw }], selected: [collidingRaw] },
    { id: channelB, enabled: true, baseURL: b.url, protocol: 'openai', models: [{ id: 'model' }], selected: ['model'] },
  ], groups: [group], keys: [key] }
  const authorized = authorizeGroup(state, key, groupId, collidingRaw)
  assert.deepEqual(authorized.members.map(row => row.canonicalId), [`${channelA}/${collidingRaw}`])
  assert.deepEqual(resolveGroupCandidates(state, groupId, collidingRaw).members.map(row => row.canonicalId), [`${channelA}/${collidingRaw}`])
  assert.equal(resolveDirectory(state, { model: collidingRaw, groupId, keyId: key.id }).canonicalId, `${channelA}/${collidingRaw}`)
  assert.equal(resolveDirectory(state, { canonicalId: `${channelA}/${collidingRaw}`, groupId, keyId: key.id }).canonicalId,
    `${channelA}/${collidingRaw}`)
  // Access helpers accept raw model names only; a canonical member ID is not
  // silently converted because it can equal another member's raw identity.
  assert.throws(() => authorizeGroup(state, key, groupId, `${channelA}/${collidingRaw}`), { code: 'model' })

  const owner = { state: { ...state, clientHash: '' }, models: () => [], key: async channel => `upstream-${channel.id}`,
    metrics: { record() {}, event() {} } }
  const gateway = new Gateway(owner); t.after(() => gateway.close()); await gateway.open(0)
  const base = `http://127.0.0.1:${gateway.port}`
  for (const token of [named, gateway.token]) {
    const response = await fetch(`${base}/v1/chat/completions`, { method: 'POST', headers: {
      authorization: `Bearer ${token}`, 'content-type': 'application/json',
    }, body: JSON.stringify({ model: `${groupId}/${collidingRaw}`, messages: [{ role: 'user', content: 'hi' }] }) })
    assert.equal(response.status, 200, await response.clone().text())
  }
  assert.deepEqual(a.hits.map(hit => hit.model), [collidingRaw, collidingRaw])
  assert.equal(b.hits.length, 0, 'the other member whose canonical ID collides must never receive the request')

  group.models = group.models.filter(member => member.id !== `${channelA}/${collidingRaw}`)
  assert.throws(() => authorizeGroup(state, key, groupId, collidingRaw), { code: 'model' })
  assert.throws(() => resolveGroupCandidates(state, groupId, collidingRaw), { code: 'model' })
  assert.deepEqual(resolveDirectory(state, { model: collidingRaw, groupId, keyId: key.id }), {
    ok: false, code: 'model_not_found', candidates: [],
  })
  for (const token of [named, gateway.token]) {
    const missing = await fetch(`${base}/v1/chat/completions`, { method: 'POST', headers: {
      authorization: `Bearer ${token}`, 'content-type': 'application/json',
    }, body: JSON.stringify({ model: `${groupId}/${collidingRaw}`, messages: [{ role: 'user', content: 'hi' }] }) })
    assert.notEqual(missing.status, 200, 'removing the exact raw member must not fall back to the colliding canonical member')
  }
  assert.equal(b.hits.length, 0)
})

test('real loopback gateway preserves named/internal group identity and sticky marker stays local', async t => {
  const a = await upstream(), b = await upstream(), { owner, named, group } = fixture(a, b)
  t.after(async () => { await a.close(); await b.close() })
  const gateway = new Gateway(owner); t.after(() => gateway.close()); await gateway.open(0)
  const base = `http://127.0.0.1:${gateway.port}`
  const internal = gateway.token
  const listed = await (await fetch(`${base}/v1/models`, { headers: { authorization: `Bearer ${named}` } })).json()
  assert.ok(listed.data.some(row => row.id === `${groupId}/${raw}`))
  const internalListed = await (await fetch(`${base}/v1/models`, { headers: { authorization: `Bearer ${internal}` } })).json()
  assert.ok(internalListed.data.some(row => row.id === `${groupId}/${raw}`))

  async function infer(token, marker) {
    const response = await fetch(`${base}/v1/chat/completions`, { method: 'POST', headers: {
      authorization: `Bearer ${token}`, 'content-type': 'application/json', 'x-wb-session': marker,
    }, body: JSON.stringify({ model: `${groupId}/${raw}`, messages: [{ role: 'user', content: 'hi' }] }) })
    assert.equal(response.status, 200, await response.clone().text())
    assert.equal((await response.json()).choices[0].message.content, raw)
  }
  await infer(named, 'same-client-session')
  await infer(named, 'same-client-session')
  await infer(named, 'other-client-session')
  await infer(named, 'other-client-session')
  await infer(internal, 'internal-session')

  assert.deepEqual(a.hits.slice(0, 2).map(hit => hit.model), [raw, raw])
  assert.deepEqual(b.hits.slice(0, 2).map(hit => hit.model), [raw, raw])
  assert.equal(a.hits.filter(hit => hit.headers.authorization === 'Bearer upstream-' + channelA).length, 3)
  assert.equal(b.hits.filter(hit => hit.headers.authorization === 'Bearer upstream-' + channelB).length, 2)
  for (const hit of [...a.hits, ...b.hits]) {
    assert.equal(hit.headers['x-wb-session'], undefined, 'sticky marker must never be forwarded upstream')
    assert.equal(hit.headers.authorization?.startsWith('Bearer upstream-'), true)
  }
  assert.equal(group.sticky.enabled, true)
})

test('aliases disabled retains exact slash raw IDs and declared prefix IDs', async t => {
  const a = await upstream(), b = await upstream(), { owner, named } = fixture(a, b)
  t.after(async () => { await a.close(); await b.close() })
  // Keep the raw ID `vendor/model` distinct from the declared public prefix so
  // the bare ID is tested as a raw name, while public/vendor/model is the route.
  owner.state.channels[0].prefix = 'public'
  owner.state.keys[0].models = [`${channelA}/${raw}`, `${channelA}/${short}`]
  owner.state.keys[0].channels = [channelA]
  assert.equal(resolveDirectory(owner.state, { model: raw, keyId: owner.state.keys[0].id }).canonicalId, `${channelA}/${raw}`)
  assert.equal(resolveDirectory(owner.state, { model: `public/${raw}`, keyId: owner.state.keys[0].id }).canonicalId, `${channelA}/${raw}`)
  owner.state.channels[0].prefix = 'vendor'
  assert.equal(resolveDirectory(owner.state, { model: 'vendor/model', keyId: owner.state.keys[0].id }).canonicalId, `${channelA}/${short}`)
  owner.state.channels[0].prefix = 'public'
  const gateway = new Gateway(owner); t.after(() => gateway.close()); await gateway.open(0)
  const base = `http://127.0.0.1:${gateway.port}`
  for (const model of [`${channelA}/${raw}`, `public/${raw}`, raw]) {
    const response = await fetch(`${base}/v1/chat/completions`, { method: 'POST', headers: {
      authorization: `Bearer ${named}`, 'content-type': 'application/json',
    }, body: JSON.stringify({ model, messages: [{ role: 'user', content: 'hi' }] }) })
    assert.equal(response.status, 200, `${model}: ${await response.clone().text()}`)
  }
  assert.deepEqual(a.hits.map(hit => hit.model), [raw, raw, raw])
})

test('group model listing never borrows metadata from an out-of-scope same-name member', async t => {
  const a = await upstream(), b = await upstream(), { owner, named, group } = fixture(a, b)
  t.after(async () => { await a.close(); await b.close() })
  const modelA = owner.state.channels[0].models.find(row => row.id === raw)
  const modelB = owner.state.channels[1].models.find(row => row.id === raw)
  modelA.contextWindow = 8192
  modelB.contextWindow = 16384
  owner.state.keys[0].channels = [channelA]
  owner.state.keys[0].models = [`${channelA}/${raw}`]
  group.models.reverse() // Put the unauthorized member first to expose cross-member metadata leaks.
  const gateway = new Gateway(owner); t.after(() => gateway.close()); await gateway.open(0)
  const response = await fetch(`http://127.0.0.1:${gateway.port}/v1/models`, {
    headers: { authorization: `Bearer ${named}` },
  })
  assert.equal(response.status, 200)
  const data = (await response.json()).data
  const groupRow = data.find(row => row.id === `${groupId}/${raw}`)
  assert.equal(groupRow?.context_length, 8192)
  assert.equal(data.some(row => row.id === `${groupId}/${raw}` && row.context_length === 16384), false)
})
