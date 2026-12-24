import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { createHash } from 'node:crypto'
import { Gateway } from '../gateway.js'
import { handleMedia, clearMedia } from '../media.js'

const token = 'media-test-client-token'
const hash = createHash('sha256').update(token).digest('hex')
async function fixture(t) {
  const seen = []
  const server = createServer(async (req, res) => {
    const chunks = []; for await (const c of req) chunks.push(c)
    seen.push({ method: req.method, url: req.url, auth: req.headers.authorization,
      body: chunks.length ? JSON.parse(Buffer.concat(chunks).toString()) : null })
    if (req.url === '/v1/videos/up-1/content') {
      res.writeHead(200, { 'content-type': 'video/mp4', 'x-upstream-secret': 'must-not-leak' }); res.end(Buffer.from([0, 1, 2, 255])); return
    }
    res.writeHead(200, { 'content-type': 'application/json', 'set-cookie': 'secret=private' })
    res.end(JSON.stringify(req.url.endsWith('/videos/up-1')
      ? { id: 'up-1', status: 'completed', secret: 'not-forwarded' }
      : { id: 'up-1', status: 'queued', url: 'https://elsewhere.invalid/file' }))
  })
  server.listen(0, '127.0.0.1'); await once(server, 'listening')
  t.after(() => new Promise(resolve => server.close(resolve)))
  const channel = { id: 'c1', enabled: true, media: true, protocol: 'openai', baseURL: `http://127.0.0.1:${server.address().port}/v1`,
    models: [{ id: 'image-model' }], selected: ['image-model'], aliases: {} }
  const metricsRows = []
  const owner = { state: { channels: [channel], keys: [{ id: 'k1', enabled: true, hash, models: [] }] }, key: async () => 'upstream-secret',
    metrics: { record(row) { metricsRows.push(row) } } }
  const gateway = Object.assign(Object.create(Gateway.prototype), { owner, calls: new Set(), server: {} })
  const principal = { kind: 'client', keyId: 'k1' }
  async function invoke(method, url, body, p = principal, cred = token) {
    const chunks = body === undefined ? [] : [Buffer.from(JSON.stringify(body))]
    const req = { method, url, headers: { 'content-type': 'application/json' }, async *[Symbol.asyncIterator]() { yield * chunks } }
    const response = { destroyed: false, writableEnded: false, headers: {}, writeHead(code, h) { this.status = code; this.headers = h }, end(data) { this.body = data; this.writableEnded = true }, once() {}, off() {} }
    const handled = await handleMedia({ gateway, req, res: response, principal: p, supplied: cred })
    return { handled, status: response.status, headers: response.headers, body: response.body, response }
  }
  return { gateway, channel, seen, metricsRows, invoke }
}

test('image generation validates and forwards only fixed JSON to authorized model', async t => {
  const f = await fixture(t)
  const r = await f.invoke('POST', '/v1/images/generations', { model: 'c1/image-model', prompt: 'draw a tree', n: 1 })
  assert.equal(r.handled, true); assert.equal(r.status, 200)
  assert.equal(f.seen[0].url, '/v1/images/generations')
  assert.equal(f.seen[0].auth, 'Bearer upstream-secret')
  assert.deepEqual(f.seen[0].body, { model: 'image-model', prompt: 'draw a tree', n: 1 })
  assert.equal(r.headers['set-cookie'], undefined)
})

test('video submit, isolated local lookup, binary content and gateway cleanup', async t => {
  const f = await fixture(t)
  const created = await f.invoke('POST', '/v1/videos', { model: 'c1/image-model', prompt: 'a small motion' })
  assert.equal(created.status, 200)
  const localId = JSON.parse(created.body).id
  assert.match(localId, /^[a-f0-9]{48}$/)
  assert.equal(JSON.parse(created.body).url, undefined)
  const status = await f.invoke('GET', `/v1/videos/${localId}`)
  assert.deepEqual(JSON.parse(status.body), { id: localId, object: 'video', status: 'completed' })
  const content = await f.invoke('GET', `/v1/videos/${localId}/content`)
  assert.deepEqual(content.body, Buffer.from([0, 1, 2, 255]))
  assert.equal(content.headers['x-upstream-secret'], undefined)
  assert.equal(f.seen[1].url, '/v1/videos/up-1')
  assert.equal(f.seen[2].url, '/v1/videos/up-1/content')
  clearMedia(f.gateway)
  assert.equal((await f.invoke('GET', `/v1/videos/${localId}`)).status, 404)
})

test('rejects unauthorized, disabled media, unselected/out-of-scope, URL-like input and unknown properties', async t => {
  const f = await fixture(t)
  assert.equal((await f.invoke('POST', '/v1/images/generations', { model: 'c1/image-model', prompt: 'x' }, null)).status, 401)
  assert.equal((await f.invoke('POST', '/v1/images/generations', { model: 'c1/image-model', prompt: 'x' }, { kind: 'client', keyId: 'k1' }, 'wrong')).status, 401)
  f.channel.media = false
  assert.equal((await f.invoke('POST', '/v1/images/generations', { model: 'c1/image-model', prompt: 'x' })).status, 403)
  f.channel.media = true
  assert.equal((await f.invoke('POST', '/v1/images/generations', { model: 'c1/missing', prompt: 'x' })).status, 404)
  assert.equal((await f.invoke('POST', '/v1/images/generations', { model: 'c1/image-model', prompt: 'x', url: 'https://x.invalid' })).status, 400)
  assert.equal((await f.invoke('POST', '/v1/videos', { model: 'c1/image-model', prompt: 'x', input_reference: 'https://x.invalid' })).status, 400)
  assert.equal((await f.invoke('GET', '/v1/videos/not-an-id')).handled, false)
  assert.equal(f.seen.length, 0)
})

test('video results remain key-isolated and channel-specific', async t => {
  const f = await fixture(t)
  const created = await f.invoke('POST', '/v1/videos', { model: 'c1/image-model', prompt: 'x' })
  const id = JSON.parse(created.body).id
  f.gateway.owner.state.keys.push({ id: 'k2', enabled: true, hash: createHash('sha256').update('other-token').digest('hex'), models: [] })
  assert.equal((await f.invoke('GET', `/v1/videos/${id}`, undefined, { kind: 'client', keyId: 'k2' }, 'other-token')).status, 403)
  assert.equal((await f.invoke('GET', `/v1/videos/${id}`, undefined, { kind: 'client', keyId: 'k1' }, token)).status, 200)
})

test('configured prefix and prefix aliases resolve canonically without widening key scope', async t => {
  const f = await fixture(t)
  f.channel.prefix = 'friendly'
  f.channel.aliases = { 'image-model': 'portrait' }
  f.gateway.owner.state.keys[0].models = ['c1/image-model']
  const image = await f.invoke('POST', '/v1/images/generations', { model: 'friendly/portrait', prompt: 'an icon' })
  assert.equal(image.status, 200)
  assert.deepEqual(f.seen[0].body, { model: 'image-model', prompt: 'an icon' })
  const video = await f.invoke('POST', '/v1/videos', { model: 'friendly/image-model', prompt: 'a short clip' })
  assert.equal(video.status, 200)
  const id = JSON.parse(video.body).id
  assert.equal((await f.invoke('GET', `/v1/videos/${id}`)).status, 200)

  f.gateway.owner.state.keys[0].models = ['c1/some-other-model']
  assert.equal((await f.invoke('POST', '/v1/images/generations', { model: 'friendly/portrait', prompt: 'x' })).status, 403)
  f.gateway.owner.state.keys[0].models = ['c1/image-model']
  f.channel.enabled = false
  assert.equal((await f.invoke('GET', `/v1/videos/${id}`)).status, 403)
  f.channel.enabled = true
  f.channel.prefix = 'changed'
  assert.equal((await f.invoke('POST', '/v1/images/generations', { model: 'friendly/image-model', prompt: 'x' })).status, 403)
})

test('media metrics record four redacted endpoint kinds; failures after authorization count, auth failures do not', async t => {
  const f = await fixture(t)
  const created = await f.invoke('POST', '/v1/videos', { model: 'c1/image-model', prompt: 'private video prompt' })
  const id = JSON.parse(created.body).id
  await f.invoke('GET', `/v1/videos/${id}`)
  await f.invoke('GET', `/v1/videos/${id}/content`)
  await f.invoke('POST', '/v1/images/generations', { model: 'c1/image-model', prompt: 'private image prompt', extra: 'do not store' })
  assert.deepEqual(f.metricsRows.map(row => row.kind), ['video', 'video', 'video', 'image'])
  assert.deepEqual(f.metricsRows.map(row => row.status), [200, 200, 200, 400])
  for (const row of f.metricsRows) {
    assert.equal(row.model, 'c1/image-model')
    assert.equal(row.channelId, 'c1')
    assert.equal(row.keyId, 'k1')
    assert.equal(Number.isFinite(row.durationMs), true)
    assert.equal(JSON.stringify(row).includes('private'), false)
    assert.equal(JSON.stringify(row).includes('upstream-secret'), false)
    assert.equal(JSON.stringify(row).includes(id), false)
  }
  await f.invoke('POST', '/v1/images/generations', { model: 'c1/image-model', prompt: 'untrusted' }, null)
  assert.equal(f.metricsRows.length, 4)
})

test('closing during a delayed video response waits for cancellation and leaves no old ID', async t => {
  const f = await fixture(t)
  const originalFetch = globalThis.fetch
  let entered
  const started = new Promise(resolve => { entered = resolve })
  globalThis.fetch = (_url, { signal }) => new Promise((_resolve, reject) => {
    entered()
    signal.addEventListener('abort', () => reject(signal.reason), { once: true })
  })
  t.after(() => { globalThis.fetch = originalFetch })
  const pending = f.invoke('POST', '/v1/videos', { model: 'c1/image-model', prompt: 'slow clip' })
  await started
  f.gateway.server = { close(callback) { callback() }, closeAllConnections() {} }
  f.gateway.consoleAuth = { invalidate() {} }
  await f.gateway.close()
  await pending
  assert.equal(f.gateway.calls.size, 0)
  assert.equal((await f.invoke('GET', '/v1/videos/' + 'a'.repeat(48))).status, 404)
})
