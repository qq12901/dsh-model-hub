import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { Gateway, digest } from '../gateway.js'

async function listen(handler) {
  const server = createServer(handler)
  server.listen(0, '127.0.0.1'); await once(server, 'listening')
  return { server, base: `http://127.0.0.1:${server.address().port}`, close: async () => { const done = once(server, 'close'); server.close(); server.closeAllConnections(); await done } }
}

async function setup({ onVideo } = {}) {
  const seen = []
  const provider = await listen(async (req, res) => {
    const chunks = []; for await (const chunk of req) chunks.push(chunk)
    const bytes = Buffer.concat(chunks)
    seen.push({ method: req.method, url: req.url, auth: req.headers.authorization, type: req.headers['content-type'], bytes })
    if (req.url === '/v1/videos' && onVideo?.(JSON.parse(bytes).prompt, res)) return
    if (req.url === '/v1/videos/upstream1/cancel') {
      res.writeHead(200, { 'content-type': 'application/json' }); res.end(req.headers['x-cancel-test'] === 'unconfirmed' ? '{"status":"running"}' : '{"status":"cancelled","private":"dont-forward"}'); return
    }
    if (req.url === '/v1/videos/upstream1/content') {
      res.writeHead(200, { 'content-type': 'video/mp4', 'set-cookie': 'secret=x' }); res.end(Buffer.from([0,1,2,255])); return
    }
    res.writeHead(200, { 'content-type': 'application/json', 'set-cookie': 'secret=x' })
    res.end(JSON.stringify(req.url === '/v1/videos/upstream1' ? { id: 'upstream1', status: 'running', secret: 'dont-forward' } : { id: 'upstream1', status: 'queued', url: 'https://external.invalid' }))
  })
  const tokenA = 'media32-key-a', tokenB = 'media32-key-b'
  const channel = { id: 'c111111111111', prefix: 'art', enabled: true, media: true, protocol: 'openai', baseURL: `${provider.base}/v1`,
    models: [{ id: 'image-model' }, { id: 'other-model' }], selected: ['image-model', 'other-model'], aliases: { 'image-model': 'portrait' } }
  const owner = { state: { preferences: { aliasesEnabled: true }, channels: [channel], groups: [], clientHash: '', keys: [
    { id: 'k1111111111111111', enabled: true, hash: digest(tokenA), models: ['c111111111111/image-model'], channels: ['c111111111111'] },
    { id: 'k2222222222222222', enabled: true, hash: digest(tokenB), models: ['c111111111111/other-model'], channels: ['c111111111111'] },
  ] }, models: () => [], key: async () => 'fake-provider-secret', metrics: { record() {}, event() {} } }
  const gateway = new Gateway(owner); await gateway.open(0)
  const request = (token, path, method = 'GET', body, headers = {}) => fetch(`${gateway.baseURL}${path}`, {
    method, headers: { authorization: `Bearer ${token}`, ...(body instanceof FormData ? {} : { 'content-type': 'application/json' }), ...headers },
    ...(body === undefined ? {} : { body: body instanceof FormData ? body : JSON.stringify(body) }),
  })
  return { gateway, provider, owner, channel, seen, tokenA, tokenB, request, close: async () => { await gateway.close(); await provider.close() } }
}

test('media model list is local, selected, channel-enabled and key scoped', async t => {
  const f = await setup(); t.after(f.close)
  const result = await f.request(f.tokenA, '/media/models')
  assert.equal(result.status, 200)
  assert.deepEqual((await result.json()).data.map(row => row.id), ['c111111111111/image-model'])
  assert.deepEqual(f.seen, [])
  f.owner.state.preferences.aliasesEnabled = false
  assert.equal((await f.request(f.tokenA, '/images/generations', 'POST', { model: 'art/portrait', prompt: 'x' })).status, 404)
  assert.equal((await f.request(f.tokenA, '/images/generations', 'POST', { model: 'art/image-model', prompt: 'x' })).status, 200)
})

test('multipart image edit accepts bounded image bytes and forwards only the fixed provider form', async t => {
  const f = await setup(); t.after(f.close)
  const form = new FormData()
  form.set('model', 'c111111111111/image-model')
  form.set('prompt', 'edit this icon')
  form.set('image', new Blob([Buffer.from([1,2,3,4])], { type: 'image/png' }), 'source.png')
  const response = await f.request(f.tokenA, '/images/edits', 'POST', form)
  assert.equal(response.status, 200, await response.clone().text())
  const seen = f.seen[0]
  assert.equal(seen.url, '/v1/images/edits')
  assert.match(seen.type, /^multipart\/form-data; boundary=/)
  assert.match(seen.bytes.toString('latin1'), /name="model"[\s\S]*image-model/)
  assert.match(seen.bytes.toString('latin1'), /name="image"; filename="source.png"[\s\S]*image\/png[\s\S]*\x01\x02\x03\x04/)
  assert.equal(seen.auth, 'Bearer fake-provider-secret')
})

test('local video task IDs list/status/cancel only for the creating key; cancellation requires upstream confirmation', async t => {
  const f = await setup(); t.after(f.close)
  const created = await f.request(f.tokenA, '/videos', 'POST', { model: 'c111111111111/image-model', prompt: 'short clip' })
  assert.equal(created.status, 200)
  const task = await created.json()
  assert.match(task.id, /^[a-f0-9]{48}$/)
  assert.equal(task.url, undefined)
  const listed = await (await f.request(f.tokenA, '/media/tasks')).json()
  assert.deepEqual(listed.data.map(row => row.id), [task.id])
  assert.deepEqual((await (await f.request(f.tokenB, '/media/tasks')).json()).data, [])
  const status = await (await f.request(f.tokenA, `/videos/${task.id}`)).json()
  assert.deepEqual(status, { id: task.id, object: 'video', status: 'running' })
  const denied = await f.request(f.tokenB, `/videos/${task.id}/cancel`, 'POST', {})
  assert.equal(denied.status, 403)
  const canceled = await f.request(f.tokenA, `/videos/${task.id}/cancel`, 'POST', {})
  assert.equal(canceled.status, 200)
  assert.deepEqual(await canceled.json(), { id: task.id, object: 'video', status: 'cancelled' })
  assert.equal((await f.request(f.tokenA, `/videos/${task.id}/cancel`, 'POST', {})).status, 409)
  assert.equal(f.seen.some(row => row.url === '/v1/videos/upstream1/cancel'), true)
  assert.equal(f.seen.some(row => row.url.includes('fake-provider-secret')), false)
})

test('rejects external task IDs, unselected models, bad multipart parts and oversized uploads before upstream calls', async t => {
  const f = await setup(); t.after(f.close)
  assert.equal((await f.request(f.tokenA, '/media/tasks?url=https://x')).status, 404)
  assert.equal((await f.request(f.tokenA, '/videos/https%3A%2F%2Felsewhere.invalid')).status, 404)
  assert.equal((await f.request(f.tokenA, '/images/edits', 'POST', { model: 'c111111111111/image-model', prompt: 'x' })).status, 415)
  assert.equal((await f.request(f.tokenA, '/images/generations', 'POST', { model: 'c111111111111/other-model', prompt: 'x' })).status, 403)
  const badFile = new FormData(); badFile.set('model', 'c111111111111/image-model'); badFile.set('prompt', 'x'); badFile.set('image', new Blob(['x'], { type: 'text/plain' }), 'bad.txt')
  assert.equal((await f.request(f.tokenA, '/images/edits', 'POST', badFile)).status, 400)
  const tooBig = new FormData(); tooBig.set('model', 'c111111111111/image-model'); tooBig.set('prompt', 'x'); tooBig.set('image', new Blob([new Uint8Array(8 * 1024 * 1024)], { type: 'image/png' }), 'huge.png')
  assert.equal((await f.request(f.tokenA, '/images/edits', 'POST', tooBig)).status, 413)
  assert.equal(f.seen.length, 0)
})

test('video cancellation remains pending when the upstream does not confirm a canceled state', async t => {
  const f = await setup(); t.after(f.close)
  const created = await (await f.request(f.tokenA, '/videos', 'POST', { model: 'c111111111111/image-model', prompt: 'clip' })).json()
  // A non-cancel terminal state is never locally forged as canceled.
  const route = `/videos/${created.id}/cancel`
  const local = f.gateway.owner
  const originalKey = local.key
  local.key = async channel => { channel.cancelUnconfirmed = true; return 'fake-provider-secret' }
  const originalFetch = globalThis.fetch
  globalThis.fetch = (url, options) => {
    if (String(url).endsWith('/cancel')) return originalFetch(url, { ...options, headers: { ...options.headers, 'x-cancel-test': 'unconfirmed' } })
    return originalFetch(url, options)
  }
  try {
    const response = await f.request(f.tokenA, route, 'POST', {})
    assert.equal(response.status, 502)
    assert.equal((await (await f.request(f.tokenA, `/videos/${created.id}`)).json()).status, 'running')
  } finally { globalThis.fetch = originalFetch; local.key = originalKey }
})

for (const status of [200, 503]) {
  const outcome = status === 200 ? 'commits on success' : 'is reusable after upstream failure'
  test(`video MAX_JOBS reserves the last slot during submission and ${outcome}`, { timeout: 15000 }, async t => {
    const arrived = Promise.withResolvers()
    const f = await setup({ onVideo(prompt, res) {
      if (prompt !== 'held') return false
      arrived.resolve(res)
      return true
    } })
    t.after(f.close)
    const submit = prompt => f.request(f.tokenA, '/videos', 'POST', { model: 'c111111111111/image-model', prompt })
    const tasks = async () => (await (await f.request(f.tokenA, '/media/tasks')).json()).data
    for (let i = 0; i < 63; i++) assert.equal((await submit(`clip-${i}`)).status, 200)

    // The provider has received the first submission but cannot finish it until we reply.
    const pending = submit('held')
    const upstream = await Promise.race([arrived.promise, pending.then(r => assert.fail(`early response: ${r.status}`))])
    try {
      assert.equal((await submit('contender')).status, 429)
      assert.equal(f.seen.length, 64)
      assert.equal((await tasks()).length, 63)
    } finally {
      upstream.writeHead(status, { 'content-type': 'application/json' })
      upstream.end(status === 200 ? '{"id":"last","status":"queued"}' : '{"error":"unavailable"}')
    }
    let accepted = await pending
    assert.equal(accepted.status, status)
    if (status === 503) {
      assert.equal((await tasks()).length, 63)
      accepted = await submit('retry')
      assert.equal(accepted.status, 200)
    }
    const { id } = await accepted.json()
    const rows = await tasks()
    assert.equal(rows.length, 64)
    assert.ok(rows.some(row => row.id === id))
    assert.equal((await submit('over-cap')).status, 429)
    assert.equal(f.seen.length, status === 200 ? 64 : 65)
  })
}

test('video task authorization survives a cloned channel from an unrelated settings commit', async t => {
  const f = await setup(); t.after(f.close)
  const created = await (await f.request(f.tokenA, '/videos', 'POST', { model: 'c111111111111/image-model', prompt: 'clone-safe' })).json()
  f.owner.state.channels = structuredClone(f.owner.state.channels)
  const status = await f.request(f.tokenA, `/videos/${created.id}`)
  assert.equal(status.status, 200)
  assert.deepEqual(await status.json(), { id: created.id, object: 'video', status: 'running' })
})
