import assert from 'node:assert/strict'
import { choices, sameTarget, resolveChoice, isSSEErrorEvent } from '../web/tools.js'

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
console.log('tools32 SSE error checks passed')
