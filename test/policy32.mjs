import { test } from 'node:test'
import assert from 'node:assert/strict'
import { validateManagement } from '../console.js'
import { Hub } from '../hub.js'

const validGroup = {
  name: 'Retry policy', enabled: true, mode: 'primary', priority: 0, weight: 1,
  sticky: { enabled: false, ttlMs: 0 },
  models: [{ id: 'c0123456789ab/shared', channelId: 'c0123456789ab', enabled: true, weight: 1, priority: 0, concurrencyLimit: 0 }],
  failure: { maxRetries: 1, cooldownMs: 0, retryStatuses: [503, 502] },
  circuit: { failureThreshold: 3, cooldownMs: 1000 },
}

test('retryStatuses validator accepts only deduplicated safe upstream statuses incl explicit empty', () => {
  for (const retryStatuses of [[502, 503, 504], [503], []]) {
    const value = validateManagement({ action: 'group-save', revision: 0, group: { ...validGroup, failure: { ...validGroup.failure, retryStatuses } } })
    assert.deepEqual(value.group.failure.retryStatuses, retryStatuses)
  }
  for (const retryStatuses of [[401], [429], [502, 502], ['503'], null]) {
    assert.throws(() => validateManagement({ action: 'group-save', revision: 0, group: { ...validGroup, failure: { ...validGroup.failure, retryStatuses } } }))
  }
})

test('group save retains omitted retryStatuses and stores explicit empty without broadening', () => {
  const hub = Object.create(Hub.prototype)
  hub.state = { groups: [{ ...validGroup, id: 'g0123456789ab' }], channels: [{ id: 'c0123456789ab', prefix: '' }] }
  const keep = structuredClone(hub.state)
  hub.saveGroup(keep, { ...validGroup, id: 'g0123456789ab', failure: { maxRetries: 1, cooldownMs: 0 } })
  assert.deepEqual(keep.groups[0].failure.retryStatuses, [503, 502])
  const empty = structuredClone(hub.state)
  hub.saveGroup(empty, { ...validGroup, id: 'g0123456789ab', failure: { ...validGroup.failure, retryStatuses: [] } })
  assert.deepEqual(empty.groups[0].failure.retryStatuses, [])
})

test('preference validator bounds timezone, retention, and body memory budget', () => {
  const base = { maxBodyBytes: 16777216, firstByteTimeoutMs: 30000, aliasesEnabled: true, messagesEnabled: true,
    timeZone: 'Asia/Tokyo', retentionDays: 365, bodyMemoryBudgetBytes: 33554432 }
  assert.equal(validateManagement({ action: 'preferences', revision: 2, preferences: base }).preferences.timeZone, 'Asia/Tokyo')
  for (const preferences of [
    { ...base, timeZone: 'Invalid/Zone' }, { ...base, retentionDays: 366 },
    { ...base, retentionDays: -1 },
    { ...base, bodyMemoryBudgetBytes: 67108865 }, { ...base, bodyMemoryBudgetBytes: -1 },
  ]) assert.throws(() => validateManagement({ action: 'preferences', revision: 2, preferences }))
})
