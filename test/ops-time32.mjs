import assert from 'node:assert/strict'
import { dateBoundaryInZone, formatDateInZone, matchingRequests, csvEscapeCell, keyModelScope, keyModelScopeLabel } from '../web/operations.js'

const utc = dateBoundaryInZone('2026-01-01', 'UTC')
const ny = dateBoundaryInZone('2026-01-01', 'America/New_York')
assert.equal(utc, Date.UTC(2026,0,1))
assert.equal(ny, utc + 5 * 60 * 60 * 1000)
const end = dateBoundaryInZone('2026-01-01', 'America/New_York', true)
assert.equal(end, Date.UTC(2026,0,2,4,59,59,999))
assert.equal(formatDateInZone(utc, 'America/New_York', 'en-US').includes('Dec 31, 2025'), true)
const rows = [{ at: Date.UTC(2026,0,1,4,30) }, { at: Date.UTC(2026,0,1,5,30) }]
assert.equal(matchingRequests(rows, { from:'2026-01-01', to:'2026-01-01', timeZone:'America/New_York' }).length, 1)
assert.equal(matchingRequests([{at:0},{at:Date.now()}], {retentionDays:1}).length, 1)
assert.equal(csvEscapeCell('=1+1'), '"\'=1+1"')
assert.equal(keyModelScopeLabel({ models: [] }, ['c1/m'], { all:'all', none:'none' }), 'all', 'legacy omitted scope preserves delegated all-selected semantics')
assert.equal(keyModelScopeLabel({ models: [], modelScopeSet: true }, ['c1/m'], { all:'all', none:'none' }), 'none')
assert.equal(keyModelScope({ models: [], modelScopeSet: true }, ['c1/m']).models.size, 0)
assert.deepEqual([...keyModelScope({ models: ['c1/m'], modelScopeSet: true }, ['c1/m','c1/n']).models], ['c1/m'])
console.log('ops-time32 timezone boundary and CSV checks passed')
