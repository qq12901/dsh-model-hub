import { test } from 'node:test'
import assert from 'node:assert/strict'
import { dateBoundaryInZone, formatDateInZone, matchingRequests } from '../web/operations.js'

test('dashboard date boundaries use configured timezone and preserve calendar dates over DST', () => {
  const start = dateBoundaryInZone('2026-03-08', 'America/New_York')
  const next = dateBoundaryInZone('2026-03-09', 'America/New_York')
  assert.equal(next - start, 23 * 60 * 60 * 1000)
  assert.equal(formatDateInZone(start, 'America/New_York', 'en-US').includes('Mar 8, 2026'), true)
})

test('overview date filters are local views and do not mutate or discard earlier retained request rows', () => {
  const retained = [
    { at: Date.UTC(2026, 0, 1, 12), model: 'old', status: 200 },
    { at: Date.UTC(2026, 0, 2, 12), model: 'today', status: 500 },
  ]
  const snapshot = structuredClone(retained)
  const today = matchingRequests(retained, { from: '2026-01-02', to: '2026-01-02', timeZone: 'UTC' })
  assert.deepEqual(today.map(row => row.model), ['today'])
  const logRows = matchingRequests(retained, {}, new Map(), new Map())
  assert.deepEqual(logRows.map(row => row.model), ['old', 'today'])
  assert.deepEqual(retained, snapshot, 'filtering never mutates the bounded retained source')
})
