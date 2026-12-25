import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { get as httpGet, request as httpRequest } from 'node:http'
import { test } from 'node:test'
import { Gateway } from '../gateway.js'

const secret = 'browser-test-fixture-secret'

function nativeGet(url, headers) {
  return new Promise((resolve, reject) => {
    const req = httpGet(url, { headers }, res => {
      let body = ''
      res.setEncoding('utf8')
      res.on('data', chunk => { body += chunk })
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body }))
      res.on('error', reject)
    })
    req.setTimeout(2000, () => req.destroy(new Error(`Timed out requesting ${url}`)))
    req.on('error', reject)
  })
}

function nativePost(url, headers, body) {
  return new Promise((resolve, reject) => {
    const req = httpRequest(url, { method: 'POST', headers: { ...headers, 'content-length': Buffer.byteLength(body) } }, res => {
      let text = ''
      res.setEncoding('utf8')
      res.on('data', chunk => { text += chunk })
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: text }))
      res.on('error', reject)
    })
    req.setTimeout(2000, () => req.destroy(new Error(`Timed out requesting ${url}`)))
    req.on('error', reject)
    req.end(body)
  })
}

async function withGateway(t) {
  let ready = false
  const owner = {
    state: {
      clientHash: '',
      channels: [{ id: 'fixture-channel', name: 'Private fixture', apiKey: secret }],
      keys: [],
    },
    models: () => ready ? [{ id: 'fixture/model' }] : [],
    setReady(value) { ready = value },
    metrics: { record() {} },
  }
  const gateway = new Gateway(owner)
  await gateway.open(0)
  t.after(() => gateway.close())
  const base = `http://127.0.0.1:${gateway.port}`
  const origin = base
  return {
    base,
    origin,
    host: base.slice('http://'.length),
    setReady: owner.setReady,
    request(path, init = {}) {
      return fetch(base + path, { redirect: 'manual', ...init })
    },
  }
}

test('loopback console navigation, readiness, and security boundaries', async t => {
  const app = await withGateway(t)

  await t.test('serves the v3 console pages and keeps fixture data out of HTML', async () => {
    for (const path of ['/', '/console', '/dashboard.html', '/hub']) {
      const page = await app.request(path)
      assert.equal(page.status, 200, path)
      assert.match(page.headers.get('content-type'), /^text\/html; charset=utf-8$/, path)
      assert.equal(page.headers.get('cache-control'), 'no-store', path)
      assert.match(page.headers.get('content-security-policy'), /script-src 'self'/, path)
      assert.match(page.headers.get('content-security-policy'), /object-src 'none'/, path)
      assert.match(page.headers.get('content-security-policy'), /form-action 'none'/, path)
      assert.equal(page.headers.get('x-frame-options'), 'DENY', path)
      assert.equal(page.headers.get('x-content-type-options'), 'nosniff', path)
      assert.equal(page.headers.get('referrer-policy'), 'no-referrer', path)
      assert.equal(page.headers.get('cross-origin-resource-policy'), 'same-origin', path)
      const html = await page.text()
      assert.match(html, /DSH Model Hub/)
      assert.match(html, /<script type="module" src="\/assets\/app\.js"><\/script>/)
      assert.match(html, /id="gateForm"/)
      assert.match(html, /<input [^>]*id="gateCode"[^>]*\bdisabled\b/)
      assert.match(html, /<button [^>]*id="btnGateLogin"[^>]*\bdisabled\b/)
      assert.match(html, /id="gateLoading"/)
      assert.doesNotMatch(html, new RegExp(secret))
      assert.doesNotMatch(html, /fixture-channel|Private fixture/)
    }

    for (const path of ['/v1', '/v1/']) {
      const response = await app.request(path, { headers: { accept: 'text/html' } })
      assert.equal(response.status, 200, path)
      assert.match(await response.text(), /DSH Model Hub/)
    }
  })

  await t.test('serves v3 assets with isolation headers', async () => {
    for (const [path, type, marker] of [
      ['/assets/base.css', /^text\/css; charset=utf-8$/, /:root\s*\{/],
      ['/assets/app.js', /^text\/javascript; charset=utf-8$/, /sessionStorage/],
      ['/assets/channels.css', /^text\/css; charset=utf-8$/, /wb-channels/],
      ['/assets/operations.css', /^text\/css; charset=utf-8$/, /\.operations-root/],
      ['/assets/tools.css', /^text\/css; charset=utf-8$/, /wb-tools/],
      ['/assets/pool.css', /^text\/css; charset=utf-8$/, /wb-pool/],
      ['/assets/channels.js', /^text\/javascript; charset=utf-8$/, /export function mount/],
      ['/assets/routes.js', /^text\/javascript; charset=utf-8$/, /Route contract lab/],
      ['/assets/operations.js', /^text\/javascript; charset=utf-8$/, /export function mount/],
      ['/assets/rate-validation.js', /^text\/javascript; charset=utf-8$/, /export function validateRateDraft/],
      ['/assets/tools.js', /^text\/javascript; charset=utf-8$/, /export function mount/],
      ['/assets/pool.js', /^text\/javascript; charset=utf-8$/, /export function mount/],
      ['/assets/connect.css', /^text\/css; charset=utf-8$/, /connect/],
      ['/assets/routing.css', /^text\/css; charset=utf-8$/, /routing/],
      ['/assets/connect.js', /^text\/javascript; charset=utf-8$/, /export function mount/],
      ['/assets/routing.js', /^text\/javascript; charset=utf-8$/, /export function mount/],
      ['/assets/preferences.css', /^text\/css; charset=utf-8$/, /preferences/],
      ['/assets/preferences.js', /^text\/javascript; charset=utf-8$/, /export function mount/],
    ]) {
      const response = await app.request(path)
      assert.equal(response.status, 200, path)
      assert.match(response.headers.get('content-type'), type, path)
      assert.equal(response.headers.get('cache-control'), 'no-store', path)
      const content = await response.text()
      assert.ok(content.length > 0, path)
      assert.match(content, marker, path)
      const local = readFileSync(new URL(`../web/${path.slice('/assets/'.length)}`, import.meta.url), 'utf8')
      assert.equal(content, local, `${path} must serve the exact local asset`)
    }
    const crossOrigin = await app.request('/assets/base.css', {
      headers: { origin: 'https://example.invalid' },
    })
    assert.equal(crossOrigin.status, 403)
  })

  await t.test('serves the full browser ES module graph over HTTP', async () => {
    const visited = new Set()
    const pending = ['/assets/app.js']
    while (pending.length) {
      const path = pending.pop()
      if (visited.has(path)) continue
      visited.add(path)
      const response = await app.request(path, { headers: {
        accept: 'text/javascript', 'sec-fetch-site': 'same-origin', 'sec-fetch-mode': 'cors', 'sec-fetch-dest': 'script',
      } })
      assert.equal(response.status, 200, path)
      assert.match(response.headers.get('content-type') || '', /^text\/javascript\b/, path)
      const source = await response.text()
      for (const match of source.matchAll(/(?:\bfrom\s*|\bimport\s*)['"]([^'"]+)['"]/g)) {
        if (!match[1].startsWith('.')) continue
        const dependency = new URL(match[1], `http://127.0.0.1${path}`)
        assert.equal(dependency.origin, 'http://127.0.0.1', `${path}: ${match[1]}`)
        assert.match(dependency.pathname, /^\/assets\/[\w./-]+\.js$/, `${path}: ${match[1]}`)
        pending.push(dependency.pathname)
      }
    }
    assert(visited.has('/assets/rate-validation.js'))
    for (const privatePath of ['/pricing.js', '/models.js']) {
      const response = await app.request(privatePath, { headers: { 'sec-fetch-site': 'same-origin', 'sec-fetch-dest': 'script' } })
      assert.equal(response.status, 403, privatePath)
    }
  })

  await t.test('supports readiness updates and health GET/HEAD', async () => {
    const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
    const initial = await (await app.request('/health')).json()
    assert.deepEqual(initial, {
      ok: true, service: 'dsh-model-hub', version, ready: false,
      api_key_required: true, console_auth_required: true,
    })
    app.setReady(true)
    const health = await (await app.request('/health')).json()
    assert.equal(health.ready, true)
    const head = await app.request('/health', { method: 'HEAD' })
    assert.equal(head.status, 200)
    assert.equal(head.headers.get('content-type'), 'application/json; charset=utf-8')
    assert.equal(await head.text(), '')
    const pageHead = await app.request('/', { method: 'HEAD' })
    assert.equal(pageHead.status, 200)
    assert.match(pageHead.headers.get('content-type'), /^text\/html/)
    assert.equal(await pageHead.text(), '')
  })

  await t.test('honors Host/Origin and browser navigation signals', async () => {
    const navigation = await app.request('/', { headers: {
      host: app.host, origin: app.origin,
      'sec-fetch-site': 'same-origin', 'sec-fetch-mode': 'navigate', 'sec-fetch-dest': 'document',
    } })
    assert.equal(navigation.status, 200)
    const tdshNavigation = await nativeGet(app.base + '/', {
      host: app.host, origin: 'http://127.0.0.1:3088',
      'sec-fetch-site': 'same-site', 'sec-fetch-mode': 'navigate', 'sec-fetch-dest': 'document',
    })
    assert.equal(tdshNavigation.status, 200)
    const tdshWebView = await nativeGet(app.base + '/', {
      host: app.host, origin: 'http://127.0.0.1:3088',
    })
    assert.equal(tdshWebView.status, 200)
    const tdshOddFetchHeaders = await nativeGet(app.base + '/', {
      host: app.host, origin: 'http://127.0.0.1:3088',
      'sec-fetch-site': 'cross-site', 'sec-fetch-dest': 'empty',
    })
    assert.equal(tdshOddFetchHeaders.status, 200)
    const frame = await app.request('/', { headers: {
      'sec-fetch-site': 'same-origin', 'sec-fetch-mode': 'navigate', 'sec-fetch-dest': 'iframe',
    } })
    assert.equal(frame.status, 200)
    const crossSiteResource = await app.request('/', { headers: {
      'sec-fetch-site': 'cross-site', 'sec-fetch-mode': 'no-cors', 'sec-fetch-dest': 'empty',
    } })
    assert.equal(crossSiteResource.status, 200)
    const crossOrigin = await app.request('/', { headers: { origin: 'https://example.invalid' } })
    assert.equal(crossOrigin.status, 200)
    const wrongHost = await nativeGet(app.base + '/health', { host: '127.0.0.1:1' })
    assert.equal(wrongHost.status, 403)
    const wrongHostPage = await nativeGet(app.base + '/', { host: '127.0.0.1:1' })
    assert.equal(wrongHostPage.status, 200)
    const wrongHealthOrigin = await app.request('/health', { headers: { origin: 'http://example.invalid' } })
    assert.equal(wrongHealthOrigin.status, 403)
    for (const path of ['/v1', '/v1/']) {
      const noHtmlAccept = await app.request(path, { headers: { accept: 'application/json' } })
      assert.equal(noHtmlAccept.status, 401, path)
    }
  })

  await t.test('allows native HTTP top-level navigation from a different loopback port', async () => {
    for (const [path, accept, contentType] of [
      ['/', 'text/html', /^text\/html; charset=utf-8$/],
      ['/v1', 'text/html', /^text\/html; charset=utf-8$/],
      ['/health', 'application/json', /^application\/json; charset=utf-8$/],
    ]) {
      const response = await nativeGet(app.base + path, {
        accept,
        'sec-fetch-site': 'none',
        'sec-fetch-mode': 'navigate',
        'sec-fetch-dest': 'document',
      })
      assert.equal(response.status, 200, path)
      assert.match(response.headers['content-type'], contentType, path)
      if (path === '/') assert.match(response.body, /DSH Model Hub/)
      if (path === '/v1') assert.match(response.body, /DSH Model Hub/)
      if (path === '/health') assert.match(response.body, /"service":"dsh-model-hub"/)
    }
  })

  await t.test('does not expose management, console, or model APIs without credentials', async () => {
    for (const path of ['/admin', '/settings', '/v1/models']) {
      const response = await app.request(path)
      assert.equal(response.status, 401, path)
      assert.equal(response.headers.get('location'), null)
      assert.doesNotMatch(await response.text(), new RegExp(secret))
    }
    for (const path of ['/console/manage', '/console/play', '/console/logout']) {
      const response = await app.request(path, {
        method: 'POST',
        headers: {
          origin: app.origin,
          'x-wb-console': '3',
          'content-type': 'application/json',
        },
        body: '{}',
      })
      assert.equal(response.status, 401, path)
      assert.doesNotMatch(await response.text(), new RegExp(secret))
    }
    const login = await app.request('/console/login', {
      method: 'POST',
      headers: {
        origin: app.origin,
        'x-wb-console': '3',
        'content-type': 'application/json',
      },
      body: JSON.stringify({ code: '000000000000' }),
    })
    assert.equal(login.status, 401)
    const cookie = await app.request('/console/login', {
      method: 'POST',
      headers: {
        origin: app.origin,
        cookie: 'session=fixture',
        'x-wb-console': '3',
        'content-type': 'application/json',
      },
      body: JSON.stringify({ code: '000000000000' }),
    })
    assert.equal(cookie.status, 401)
    const tdshLogin = await nativePost(app.base + '/console/login', {
      host: app.host, origin: 'http://127.0.0.1:3088', cookie: 'session=fixture',
      'sec-fetch-site': 'same-site', 'x-wb-console': '3', 'content-type': 'application/json',
    }, JSON.stringify({ code: '000000000000' }))
    assert.equal(tdshLogin.status, 401)
    for (const path of ['/v1/chat/completions', '/v1/responses', '/v1/messages']) {
      const inference = await app.request(path, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ model: 'fixture-channel/model', messages: [] }),
      })
      assert.equal(inference.status, 401, path)
      assert.equal(inference.headers.get('location'), null)
      assert.doesNotMatch(await inference.text(), new RegExp(secret))
    }
  })
})
