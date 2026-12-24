import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildGroupPayload, publishedRouteGroupModels } from '../web/routing.js'

test('routing form builder emits the strict group-save payload and only selected enabled members', () => {
  const candidates = [
    { id: 'c0123456789ab/vendor/model-x', channelId: 'c0123456789ab' },
    { id: 'c0123456789ab/vendor/model-y', channelId: 'c0123456789ab' },
  ]
  const payload = buildGroupPayload({ name: 'existing', enabled: true }, {
    name: ' edited group ', mode: 'round_robin', priority: 8, weight: 3,
    stickyEnabled: true, ttlMs: 12000, maxRetries: 2, cooldownMs: 2000,
    initialBackoffMs: 100, maxBackoffMs: 50, failureThreshold: 4, circuitCooldownMs: 500,
    models: [
      { id: candidates[0].id, enabled: true, weight: 7, priority: 2, concurrencyLimit: 3 },
      { id: candidates[1].id, enabled: false, weight: 1, priority: 0, concurrencyLimit: 0 },
      { id: 'c0123456789ab/not-published', enabled: true, weight: 1 },
    ],
  }, candidates)
  assert.deepEqual(payload, {
    name: 'edited group', enabled: true, mode: 'round_robin', priority: 8, weight: 3,
    sticky: { enabled: true, ttlMs: 12000 },
    models: [{ id: candidates[0].id, channelId: 'c0123456789ab', enabled: true, weight: 7, priority: 2, concurrencyLimit: 3 }],
    failure: { maxRetries: 2, cooldownMs: 2000, initialBackoffMs: 100, maxBackoffMs: 100 },
    circuit: { failureThreshold: 4, cooldownMs: 500 },
  })
  assert.equal('strategy' in payload, false)
  assert.equal('modelId' in payload.models[0], false)
  assert.equal('owner' in payload, false)
})

test('group model publication uses g/raw, strips only first channel prefix, filters and deduplicates', () => {
  const state = {
    channels: [{ id: 'c0123456789ab', enabled: true, selected: ['vendor/model-name'] }, { id: 'c999999999999', enabled: false, selected: ['hidden'] }],
    routeGroups: [
      { id: 'g0123456789ab', name: 'Group', enabled: true, models: [
        { id: 'c0123456789ab/vendor/model-name', channelId: 'c0123456789ab', enabled: true },
        { id: 'c0123456789ab/vendor/model-name', channelId: 'c0123456789ab', enabled: true },
        { id: 'c0123456789ab/not-selected', channelId: 'c0123456789ab', enabled: true },
        { id: 'c999999999999/hidden', channelId: 'c999999999999', enabled: true },
        { id: 'c0123456789ab/vendor/model-name', channelId: 'c0123456789ab', enabled: false },
      ] },
      { id: 'g999999999999', enabled: false, models: [{ id: 'c0123456789ab/vendor/model-name', channelId: 'c0123456789ab', enabled: true }] },
    ],
  }
  assert.deepEqual(publishedRouteGroupModels(state), [{ id: 'g0123456789ab/vendor/model-name', channel: 'Group', model: 'g0123456789ab/vendor/model-name', target: 'c0123456789ab/vendor/model-name' }])
})
