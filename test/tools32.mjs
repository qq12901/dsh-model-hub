import assert from 'node:assert/strict'
import { choices, sameTarget, resolveChoice, isSSEErrorEvent, mount } from '../web/tools.js'

const state = { channels: [
  { id: 'local', name: 'Local', enabled: true, selected: ['alpha', 'beta'], models: [{ id: 'alpha' }, { id: 'beta' }], prefix: 'wb', aliases: { alpha: 'a' } },
  { id: 'off', name: 'Disabled', enabled: false, selected: ['gamma'], models: [{ id: 'gamma' }] },
] }
const rows = choices(state)
assert.deepEqual(rows.map(row => row.id), ['local/alpha', 'wb/alpha', 'local/a', 'wb/a', 'local/beta', 'wb/beta'])
assert.equal(resolveChoice(state, 'WB/A').target, 'local/alpha')
assert.equal(sameTarget(state, 'local/alpha', 'wb/a'), true)
assert.equal(sameTarget(state, 'local/alpha', 'local/beta'), false)
const routeState = { channels: [
  { id: 'c111111111111', enabled: true, selected: ['vendor/model'], models: [{ id: 'vendor/model' }] },
  { id: 'c222222222222', enabled: false, selected: ['vendor/off'], models: [{ id: 'vendor/off' }] },
], routeGroups: [{ id: 'g777777777777', name: 'Group', enabled: true, models: [
  { id: 'c111111111111/vendor/model', channelId: 'c111111111111', enabled: true },
  { id: 'c222222222222/vendor/off', channelId: 'c222222222222', enabled: true },
  { id: 'c111111111111/vendor/not-selected', channelId: 'c111111111111', enabled: true },
  { id: 'c111111111111/vendor/disabled', channelId: 'c111111111111', enabled: false },
] }] }
assert.deepEqual(choices(routeState).map(row => row.id), ['c111111111111/vendor/model', 'g777777777777/vendor/model'])
assert.equal(isSSEErrorEvent({ error: { message: 'unauthorized' }, status: 401 }), true)
assert.equal(isSSEErrorEvent({ outcome: 'failed', status: 429 }), true)
assert.equal(isSSEErrorEvent({ type: 'error', error: 'gateway' }), true)
assert.equal(isSSEErrorEvent({ choices: [{ delta: { content: 'ok' } }] }), false)

class FakeElement {
  constructor(tag = 'div') {
    this.tagName = tag; this.children = []; this.listeners = {}; this.dataset = {}; this.attributes = {}
    this.className = ''; this.classList = { add() {}, remove() {}, toggle() {} }
    this.value = ''; this.hidden = false; this.disabled = false; this.textContent = ''; this.placeholder = ''
  }
  append(...items) { for (const item of items) { this.children.push(item); item.parentNode = this } }
  prepend(item) { this.children.unshift(item); item.parentNode = this }
  insertBefore(item, before) { const index = this.children.indexOf(before); if (index < 0) this.append(item); else { this.children.splice(index, 0, item); item.parentNode = this } }
  replaceChildren(...items) { this.children = []; this.append(...items) }
  addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn) }
  removeEventListener() {}
  setAttribute(k, v) { this.attributes[k] = v }
  focus() {}
  click() { for (const fn of this.listeners.click || []) fn({ target: this }) }
  after(...items) { this.parentNode?.append(...items) }
  querySelectorAll() { return [] }
  get firstChild() { return this.children[0] }
  get lastChild() { return this.children.at(-1) }
  set innerHTML(_) {}
  get scrollHeight() { return 0 }
}

const oldDocument = globalThis.document
globalThis.document = { createElement: tag => new FakeElement(tag), addEventListener() {}, removeEventListener() {}, getElementById: () => null }
try {
  const root = new FakeElement('main')
  const requests = []
  const api = {
    getState: () => state,
    play: async payload => {
      requests.push(payload)
      return { ok: true, body: new ReadableStream({ start(controller) { controller.enqueue(new TextEncoder().encode('data: [DONE]\n')); controller.close() } }) }
    },
    toast() {},
  }
  const app = mount(root, api)
  const find = cls => { const stack = [...root.children]; while (stack.length) { const item = stack.shift(); if (item.className?.split(' ').includes(cls)) return item; stack.push(...item.children) } }
  const modelSelect = find('wb-tools-model')
  const custom = find('wb-tools-custom-model')
  const input = find('wb-tools-input')
  const send = (() => { const stack = [...root.children]; while (stack.length) { const item = stack.shift(); if (item.textContent === '发送测试') return item; stack.push(...item.children) } })()
  assert.ok(modelSelect && custom && input && send)
  modelSelect.value = 'local/alpha'
  input.value = 'prompt for A'; await send.listeners.click[0]()
  assert.deepEqual(requests[0].messages.map(m => m.content), ['prompt for A'])
  custom.value = 'local/beta'
  input.value = 'prompt for B'; await send.listeners.click[0]()
  assert.equal(requests[1].model, 'local/beta')
  assert.deepEqual(requests[1].messages, [{ role: 'user', content: 'prompt for B' }])
  assert.equal(modelSelect.value, 'local/beta')
  app.destroy()
} finally {
  if (oldDocument === undefined) delete globalThis.document
  else globalThis.document = oldDocument
}
console.log('tools32 model-switch context isolation checks passed')
