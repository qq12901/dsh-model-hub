import { createHash, timingSafeEqual } from 'node:crypto'
import { check, resolveModel } from './models.js'

function hash(value) {
  return createHash('sha256').update(value, 'utf8').digest()
}

function matchesDigest(value, expected) {
  if (typeof value !== 'string' || value.length < 1 || value.length > 4096 ||
      !/^[a-f0-9]{64}$/.test(expected || '')) return false
  return timingSafeEqual(hash(value), Buffer.from(expected, 'hex'))
}

function matchesValue(value, expected) {
  if (typeof value !== 'string' || typeof expected !== 'string' || !value || value.length !== expected.length) return false
  return timingSafeEqual(Buffer.from(value, 'utf8'), Buffer.from(expected, 'utf8'))
}

/** Authenticate an ephemeral DSH capability, the legacy client hash, or a named client key. */
export function authenticate(owner, suppliedToken) {
  check(typeof suppliedToken === 'string' && suppliedToken.length <= 4096, 'unauthorized', 401)
  const internal = owner?.gateway?.token
  if (typeof internal === 'string' && matchesValue(suppliedToken, internal)) return { kind: 'internal' }
  const state = owner?.state ?? {}
  if (matchesDigest(suppliedToken, state.clientHash)) return { kind: 'client', legacy: true }
  const key = (Array.isArray(state.keys) ? state.keys : []).find(row => row.enabled && matchesDigest(suppliedToken, row.hash))
  check(key, 'unauthorized', 401)
  return { kind: 'client', keyId: key.id }
}

/** Resolve namespaced canonical or alias ids and enforce both channel and key model scope. */
export function authorizeModel(state, channel, requestedId, keyId) {
  check(channel && channel.enabled, 'model', 404)
  const fullId = typeof requestedId === 'string' && (requestedId.startsWith(channel.id + '/') ||
    (typeof channel.prefix === 'string' && channel.prefix && requestedId.startsWith(channel.prefix + '/')))
    ? requestedId : `${channel.id}/${requestedId}`
  const resolved = resolveModel([channel], fullId)
  if (keyId !== undefined && keyId !== null) {
    const key = (Array.isArray(state.keys) ? state.keys : []).find(row => row.id === keyId && row.enabled)
    check(key, 'unauthorized', 401)
    check(key.modelScopeSet === true ? Array.isArray(key.models) && key.models.includes(resolved.canonicalId)
      : (!Array.isArray(key.models) || !key.models.length || key.models.includes(resolved.canonicalId)), 'model', 403)
    // Missing is the legacy unrestricted shape; an explicitly empty array is a
    // deliberate deny-all selection, never an implicit grant-all.
    check(key.channels === undefined || (Array.isArray(key.channels) && key.channels.includes(channel.id)), 'model', 403)
  }
  return { channelId: resolved.channelId, modelId: resolved.modelId, requestedId }
}

function rawGroupModelId(member) {
  const prefix = typeof member?.channelId === 'string' ? `${member.channelId}/` : ''
  return prefix && typeof member.id === 'string' && member.id.startsWith(prefix)
    ? member.id.slice(prefix.length) : null
}

function requestedGroupModelId(requested) {
  if (typeof requested !== 'string') return null
  // Callers provide the raw name after stripping only the group namespace.
  // Never reinterpret it as a canonical member ID: those namespaces can collide.
  return requested
}

function groupMemberRows(group, requested) {
  const groupModels = Array.isArray(group.models) ? group.models : []
  const wanted = requestedGroupModelId(requested)
  if (wanted === null) return []
  return groupModels.filter(member => member?.enabled !== false && rawGroupModelId(member) === wanted)
}

/** Authorize an explicitly configured group and return only members also allowed by legacy scopes. */
export function authorizeGroup(state, keyRecord, groupId, requested) {
  const group = (Array.isArray(state?.groups) ? state.groups : []).find(row => row.id === groupId && row.enabled !== false)
  check(group, 'model', 404)
  check(keyRecord && keyRecord.enabled && Array.isArray(keyRecord.groups) && keyRecord.groups.includes(groupId), 'unauthorized', 403)
  const label = requestedGroupModelId(requested)
  const members = groupMemberRows(group, requested)
    .flatMap(member => {
      const channel = (state.channels ?? []).find(row => row.id === member.channelId && row.enabled)
      if (!channel || (keyRecord.channels !== undefined && !keyRecord.channels.includes(channel.id))) return []
      const modelId = rawGroupModelId(member)
      try {
        // Use the group's channel-canonical ID to avoid interpreting the raw model
        // name as a coincidentally equal public prefix (for example vendor/model).
        const resolved = authorizeModel(state, channel, member.id, keyRecord.id)
        return [{ channelId: channel.id, modelId: resolved.modelId, canonicalId: resolved.channelId + '/' + resolved.modelId,
          weight: member.weight ?? 1, priority: member.priority ?? 0,
          ...(Number.isSafeInteger(member.concurrencyLimit) ? { concurrencyLimit: member.concurrencyLimit } : {}) }]
      } catch { return [] }
    })
  check(members.length, 'model', 403)
  return { group, canonicalId: `${groupId}/${label}`, members }
}

/** Resolve an explicit group's candidate members; caller must authorize each candidate. */
export function resolveGroupCandidates(state, groupId, requested) {
  const group = (Array.isArray(state?.groups) ? state.groups : []).find(row => row.id === groupId && row.enabled !== false)
  check(group, 'model', 404)
  const label = requestedGroupModelId(requested)
  const members = groupMemberRows(group, requested)
    .filter(member => (state.channels ?? []).some(row => row.enabled && row.id === member.channelId))
    .flatMap(member => {
      const channel = (state.channels ?? []).find(row => row.enabled && row.id === member.channelId)
      const modelId = rawGroupModelId(member)
      try {
        const resolved = authorizeModel(state, channel, member.id)
        return [{ channelId: member.channelId, modelId: resolved.modelId, canonicalId: member.id,
          weight: member.weight ?? 1, priority: member.priority ?? 0,
          ...(Number.isSafeInteger(member.concurrencyLimit) ? { concurrencyLimit: member.concurrencyLimit } : {}) }]
      } catch { return [] }
    })
  check(members.length, 'model', 404)
  return { group, canonicalId: `${groupId}/${label}`, members }
}
