import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildGroupPayload } from '../web/routing.js'

const members = [{ id: 'c0123456789ab/vendor/model', channelId: 'c0123456789ab' }]

test('route editor payload distinguishes default, explicitly empty, and selected HTTP retry statuses', () => {
  const base = { name: 'Routes', mode: 'primary', models: [{ ...members[0], enabled: true }] }
  const defaults = buildGroupPayload(base, { models: base.models }, members)
  assert.equal('retryStatuses' in defaults.failure, false, 'omission preserves legacy default behavior')
  const disabled = buildGroupPayload(base, { models: base.models, retryStatuses: [] }, members)
  assert.deepEqual(disabled.failure.retryStatuses, [], 'empty array means no HTTP status retry')
  const selected = buildGroupPayload(base, { models: base.models, retryStatuses: [504, 502, 503, 418, 502] }, members)
  assert.deepEqual(selected.failure.retryStatuses, [502, 503, 504], 'only supported statuses survive and are deduplicated')
})

test('route editor keeps edited status set and separates ordinary/circuit cooldowns', () => {
  const draft = {
    id: 'g0123456789ab', name: 'saved', mode: 'weighted', models: [{ ...members[0], enabled: true }],
    failure: { maxRetries: 2, cooldownMs: 9000, retryStatuses: [503] },
    circuit: { failureThreshold: 7, cooldownMs: 30000 },
  }
  const payload = buildGroupPayload(draft, { models: draft.models }, members)
  assert.equal(payload.id, draft.id)
  assert.deepEqual(payload.failure.retryStatuses, [503])
  assert.equal(payload.failure.cooldownMs, 9000)
  assert.equal(payload.circuit.cooldownMs, 30000)
  assert.equal('retryStatuses' in buildGroupPayload({ ...draft, failure: { maxRetries: 0, cooldownMs: 0 } }, { models: draft.models }, members).failure, false)
})
