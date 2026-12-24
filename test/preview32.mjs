import { test } from 'node:test'
import assert from 'node:assert/strict'
import { keyAllowsResolvedModel, resolveLocalModel } from '../web/routes.js'
import { choices, resolveChoice } from '../web/tools.js'

const channelId = 'c0123456789ab'
const groupId = 'g0123456789ab'
const modelId = 'vendor/model-name'
const state = () => ({
  preferences: { aliasesEnabled: true },
  channels: [{ id: channelId, prefix: 'vendor', enabled: true, selected: [modelId], models: [{ id: modelId, input: ['text'] }], aliases: { [modelId]: 'friendly' } }],
  routeGroups: [{ id: groupId, name: 'Group', enabled: true, models: [{ id: `${channelId}/${modelId}`, channelId, enabled: true }] }],
})

test('local contract honors exact model, channel, and route-group key scopes', () => {
  const base = state()
  const resolved = resolveLocalModel(base.channels, `${channelId}/${modelId}`)
  assert.equal(resolved.ok, true)
  const key = { id: 'k0123456789abcdef', enabled: true, models: [`${channelId}/${modelId}`], modelScopeSet: true, groups: [groupId], channels: [channelId] }
  assert.equal(keyAllowsResolvedModel(key, resolved), true)
  assert.equal(keyAllowsResolvedModel({ ...key, channels: [] }, resolved), false)
  assert.equal(keyAllowsResolvedModel({ ...key, models: [] }, resolved), false)
  assert.equal(keyAllowsResolvedModel({ ...key, groups: [] }, { ...resolved, groupId }), false)
  assert.equal(keyAllowsResolvedModel({ ...key, groups: [groupId] }, { ...resolved, groupId: 'g999999999999' }), false)
  assert.equal(keyAllowsResolvedModel({ ...key, modelScopeSet: false, models: [] }, resolved), true, 'legacy empty model scope remains unrestricted')
})

test('alias toggle hides aliases while configured prefixes and raw IDs remain exact', () => {
  const base = state()
  assert.equal(resolveLocalModel(base.channels, 'vendor/friendly', true).ok, true)
  assert.equal(resolveLocalModel(base.channels, 'vendor/friendly', false).ok, false)
  assert.equal(resolveLocalModel(base.channels, 'vendor/vendor/model-name', false).canonicalId, `${channelId}/${modelId}`)
  assert.equal(resolveLocalModel(base.channels, `${channelId}/${modelId}`, false).canonicalId, `${channelId}/${modelId}`)
  base.preferences.aliasesEnabled = false
  const ids = choices(base).map(row => row.id)
  assert.ok(ids.includes(`${channelId}/${modelId}`))
  assert.ok(ids.includes(`vendor/${modelId}`))
  assert.ok(!ids.includes(`${channelId}/friendly`))
  assert.ok(ids.includes(`${groupId}/${modelId}`))
  assert.equal(resolveChoice(base, `${channelId}/${modelId}`)?.target, `${channelId}/${modelId}`)
})
