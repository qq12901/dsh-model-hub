import assert from 'node:assert/strict'
import { DEFAULT_PREFERENCES, validatePreferences } from '../preferences.js'
import { mount } from '../web/preferences.js'

assert.deepEqual(validatePreferences(DEFAULT_PREFERENCES), DEFAULT_PREFERENCES)
const legacy = validatePreferences({ maxBodyBytes: 16 * 1024 * 1024, firstByteTimeoutMs: 30000, aliasesEnabled: true, messagesEnabled: true })
assert.equal(legacy.timeZone, 'UTC')
assert.equal(legacy.retentionDays, 0)
assert.equal(legacy.bodyMemoryBudgetBytes, 0)
assert.equal(validatePreferences({ ...DEFAULT_PREFERENCES, maxBodyBytes: 4 * 1024 * 1024, bodyMemoryBudgetBytes: 8 * 1024 * 1024 }).bodyMemoryBudgetBytes, 8 * 1024 * 1024)
assert.throws(() => validatePreferences({ ...DEFAULT_PREFERENCES, maxBodyBytes: 8 * 1024 * 1024, bodyMemoryBudgetBytes: 4 * 1024 * 1024 }), RangeError)
assert.throws(() => validatePreferences({ ...DEFAULT_PREFERENCES, timeZone: 'Not/AZone' }), RangeError)
assert.throws(() => validatePreferences({ ...DEFAULT_PREFERENCES, retentionDays: 366 }), RangeError)
assert.equal(validatePreferences({ ...DEFAULT_PREFERENCES, maxBodyBytes: 1024 * 1024 }).maxBodyBytes, 1024 * 1024)
assert.throws(() => validatePreferences({ ...DEFAULT_PREFERENCES, maxBodyBytes: 1024 }), RangeError)
assert.throws(() => validatePreferences({ ...DEFAULT_PREFERENCES, firstByteTimeoutMs: 121000 }), RangeError)
assert.throws(() => validatePreferences({ ...DEFAULT_PREFERENCES, messagesEnabled: 1 }), TypeError)
assert.equal(typeof mount, 'function')
console.log('preferences32 schema and UI export checks passed')
