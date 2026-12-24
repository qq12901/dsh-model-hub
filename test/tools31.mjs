import { test } from 'node:test'
import assert from 'node:assert/strict'
import { choices, resolveChoice, sameTarget } from '../web/tools.js'

const channel = {
  id: 'c0123456789ab', prefix: 'team', name: 'Team', enabled: true,
  models: [{ id: 'vendor/model' }, { id: 'vendor/other' }],
  selected: ['vendor/model'], aliases: { 'vendor/model': 'friendly' },
}

test('choices expose stable canonical and configured public prefix IDs', () => {
  const rows = choices({ channels: [channel] })
  assert.ok(rows.some(row => row.id === 'c0123456789ab/vendor/model' && row.target === 'c0123456789ab/vendor/model'))
  assert.ok(rows.some(row => row.id === 'team/vendor/model' && row.target === 'c0123456789ab/vendor/model'))
})

test('aliases under canonical and public prefixes share canonical target', () => {
  const rows = choices({ channels: [channel] })
  for (const id of ['c0123456789ab/friendly', 'team/friendly']) {
    assert.equal(rows.find(row => row.id === id)?.target, 'c0123456789ab/vendor/model')
  }
  assert.equal(sameTarget({ channels: [channel] }, 'c0123456789ab/vendor/model', 'team/friendly'), true)
  assert.equal(sameTarget({ channels: [channel] }, 'team/vendor/model', 'c0123456789ab/friendly'), true)
  assert.equal(sameTarget({ channels: [channel] }, 'team/vendor/model', 'c0123456789ab/vendor/other'), false)
})

test('default prefix is canonical and unselected models are absent', () => {
  const rows = choices({ channels: [{ ...channel, prefix: '', aliases: {} }] })
  assert.deepEqual(rows.map(row => row.id), ['c0123456789ab/vendor/model'])
  assert.ok(!rows.some(row => row.id.includes('vendor/other')))
})

test('manual selection requires a complete published ID or exact label', () => {
  const state = { channels: [channel] }
  assert.equal(resolveChoice(state, 'team/vendor'), undefined)
  assert.equal(resolveChoice(state, 'team/vendor/model')?.id, 'team/vendor/model')
  assert.equal(resolveChoice(state, 'team/friendly')?.id, 'team/friendly')
})
