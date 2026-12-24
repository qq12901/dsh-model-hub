import { test } from 'node:test'
import assert from 'node:assert/strict'
import { authorizeModel } from '../access.js'

const channels = [
  { id: 'primary', enabled: true, models: [{ id: 'sol-31' }], selected: ['sol-31'], aliases: { 'sol-31': 'latest' }, fallbackId: 'backup' },
  { id: 'backup', enabled: true, models: [{ id: 'sol-31' }], selected: ['sol-31'] },
]
const state = { channels, keys: [{ id: 'k1', enabled: true, models: ['primary/sol-31'] }] }

test('3.1 resolves namespaced ids, aliases and key scope', () => {
  assert.equal(authorizeModel(state, channels[0], 'primary/latest', 'k1').modelId, 'sol-31')
  assert.equal(authorizeModel(state, channels[0], 'latest', 'k1').modelId, 'sol-31')
  assert.throws(() => authorizeModel(state, channels[0], 'primary/other', 'k1'))
  assert.throws(() => authorizeModel(state, channels[1], 'backup/sol-31', 'k1'), /model|403/)
})

test('3.1 rejects disabled channels and disabled keys', () => {
  assert.throws(() => authorizeModel(state, { ...channels[0], enabled: false }, 'primary/sol-31', 'k1'))
  const disabled = { ...state, keys: [{ ...state.keys[0], enabled: false }] }
  assert.throws(() => authorizeModel(disabled, channels[0], 'primary/sol-31', 'k1'))
})
