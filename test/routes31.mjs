import { test } from 'node:test'
import assert from 'node:assert/strict'
import { resolveLocalModel } from '../web/routes.js'

test('route contract resolves public prefixes but canonicalizes to internal key scope IDs', () => {
  const channel = { id: 'c0123456789ab', prefix: 'team', enabled: true,
    models: [{ id: 'vendor/model' }], selected: ['vendor/model'], aliases: { 'vendor/model': 'friendly' } }
  for (const name of ['c0123456789ab/vendor/model', 'team/vendor/model', 'team/friendly']) {
    const resolved = resolveLocalModel([channel], name)
    assert.equal(resolved.ok, true)
    assert.equal(resolved.canonicalId, 'c0123456789ab/vendor/model')
  }
})
