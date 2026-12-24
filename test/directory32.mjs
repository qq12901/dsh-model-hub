import { test } from 'node:test'
import assert from 'node:assert/strict'
import { resolveDirectory } from '../directory.js'

const channels = [
  { id: 'c111111111111', prefix: 'alpha', enabled: true, apiKey: 'never-return',
    models: [{ id: 'm1' }, { id: 'shared' }], selected: ['m1', 'shared'], aliases: { m1: 'friendly' } },
  { id: 'c222222222222', prefix: 'beta', enabled: true,
    models: [{ id: 'm2' }, { id: 'shared' }], selected: ['m2', 'shared'], aliases: { m2: 'friendly' } },
  { id: 'c333333333333', prefix: 'off', enabled: false,
    models: [{ id: 'shared' }], selected: ['shared'] },
]
const key = { id: 'k1', enabled: true, groups: ['g1'], hash: 'never-return' }
const state = { channels, keys: [key], groups: [{ id: 'g1', enabled: true, models: [
  { id: 'c222222222222/m2', channelId: 'c222222222222', enabled: true },
  { id: 'c111111111111/shared', channelId: 'c111111111111', enabled: false },
] }] }

test('resolves exact canonical/prefix ids and explicit aliases to canonical ids', () => {
  assert.deepEqual(resolveDirectory(state, { model: 'c111111111111/m1', keyId: 'k1' }), {
    ok: true, channelId: 'c111111111111', modelId: 'm1', canonicalId: 'c111111111111/m1',
  })
  assert.equal(resolveDirectory(state, { model: 'alpha/friendly', keyId: 'k1' }).canonicalId, 'c111111111111/m1')
  assert.equal(resolveDirectory(state, { model: 'friendly', keyId: 'k1' }).code, 'ambiguous')
})

test('unqualified duplicate ids are ambiguity, never guessed; disabled channels stay hidden', () => {
  const result = resolveDirectory(state, { model: 'shared', keyId: 'k1' })
  assert.equal(result.code, 'ambiguous')
  assert.deepEqual(result.candidates.map(row => row.channelId), ['c111111111111', 'c222222222222'])
  assert.equal(JSON.stringify(result).includes('never-return'), false)
})

test('group lookup requires named-key group authorization and only returns enabled members', () => {
  const result = resolveDirectory(state, { model: 'm2', keyId: 'k1', groupId: 'g1' })
  assert.deepEqual(result, { ok: true, channelId: 'c222222222222', modelId: 'm2', canonicalId: 'c222222222222/m2', groupId: 'g1' })
  assert.equal(resolveDirectory(state, { model: 'shared', keyId: 'k1', groupId: 'g1' }).code, 'model_not_found')
  assert.equal(resolveDirectory(state, { model: 'm2', keyId: 'k1', groupId: 'unknown' }).code, 'group_not_authorized')
  assert.equal(resolveDirectory({ ...state, keys: [{ ...key, groups: undefined }] }, { model: 'm2', keyId: 'k1', groupId: 'g1' }).code, 'group_not_authorized')
  assert.equal(resolveDirectory({ ...state, keys: [{ ...key, channels: [] }] }, { model: 'm2', keyId: 'k1', groupId: 'g1' }).code, 'model_not_found')
})

test('channel/model key scopes filter candidates and missing keys fail closed', () => {
  const restricted = { ...state, keys: [{ ...key, channels: ['c111111111111'], models: ['c111111111111/m1'] }] }
  assert.equal(resolveDirectory(restricted, { model: 'c222222222222/m2', keyId: 'k1' }).code, 'model_not_found')
  assert.equal(resolveDirectory(state, { model: 'm1', keyId: 'missing' }).code, 'key_unavailable')
  assert.equal(resolveDirectory(state, { model: 'm1', keyId: 'k1' }).canonicalId, 'c111111111111/m1')
  assert.equal(resolveDirectory({ ...state, keys: [{ ...key, channels: [] }] }, { model: 'm1', keyId: 'k1' }).code, 'model_not_found')
  assert.equal(resolveDirectory({ ...state, keys: [{ ...key, channels: null }] }, { model: 'm1', keyId: 'k1' }).code, 'model_not_found')
  assert.equal(resolveDirectory({ ...state, keys: [{ ...key, channels: ['c222222222222'] }] }, { model: 'm1', keyId: 'k1' }).code, 'model_not_found')
  assert.equal(resolveDirectory({ ...state, keys: [{ ...key, models: [], channels: undefined }] }, { model: 'm1', keyId: 'k1' }).canonicalId, 'c111111111111/m1', 'legacy empty model list remains unrestricted')
  assert.equal(resolveDirectory({ ...state, keys: [{ ...key, models: [], modelScopeSet: true }] }, { model: 'm1', keyId: 'k1' }).code, 'model_not_found')
  assert.equal(resolveDirectory({ ...state, keys: [{ ...key, models: 'not-a-list' }] }, { model: 'm1', keyId: 'k1' }).code, 'model_not_found')
})

test('declared prefix wins over raw exact ID, but only among visible channels', () => {
  const more = { ...state, channels: [...channels,
    { id: 'c444444444444', prefix: 'vendor', enabled: true, models: [{ id: 'x' }], selected: ['x'] },
    { id: 'c555555555555', prefix: 'other', enabled: true, models: [{ id: 'vendor/x' }], selected: ['vendor/x'] },
  ] }
  assert.equal(resolveDirectory(more, { model: 'vendor/x', keyId: 'k1' }).canonicalId, 'c444444444444/x')
  const restricted = { ...more, keys: [{ ...key, channels: ['c555555555555'] }] }
  assert.equal(resolveDirectory(restricted, { model: 'vendor/x', keyId: 'k1' }).canonicalId, 'c555555555555/vendor/x')
})

test('an inaccessible exact model cannot shadow an authorized explicit alias', () => {
  const scoped = { ...state, channels: [
    { id: 'c111111111111', enabled: true, models: [{ id: 'blocked' }], selected: ['blocked'] },
    { id: 'c222222222222', enabled: true, models: [{ id: 'target' }], selected: ['target'], aliases: { target: 'public-name' } },
  ], keys: [{ ...key, models: ['c222222222222/target'] }] }
  assert.equal(resolveDirectory(scoped, { model: 'public-name', keyId: 'k1' }).canonicalId, 'c222222222222/target')
})

test('aliasesEnabled=false disables only aliases, retaining canonical and raw-prefix routes', () => {
  const disabled = { ...state, preferences: { aliasesEnabled: false } }
  assert.equal(resolveDirectory(disabled, { model: 'c111111111111/m1', keyId: 'k1' }).canonicalId, 'c111111111111/m1')
  assert.equal(resolveDirectory(disabled, { model: 'alpha/m1', keyId: 'k1' }).canonicalId, 'c111111111111/m1')
  assert.equal(resolveDirectory(disabled, { model: 'friendly', keyId: 'k1' }).code, 'model_not_found')
  assert.equal(resolveDirectory(disabled, { model: 'alpha/friendly', keyId: 'k1' }).code, 'model_not_found')
})
