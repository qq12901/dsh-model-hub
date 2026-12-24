import { resolveModel } from './models.js'

const unique = rows => [...new Map(rows.map(row => [row.canonicalId, row])).values()]

function keyFor(state, keyId) {
  if (keyId === undefined || keyId === null) return null
  return (Array.isArray(state?.keys) ? state.keys : []).find(key => key?.id === keyId && key.enabled === true) || false
}

function allowedByKey(key, channelId, canonicalId) {
  if (!key) return true
  return (key.channels === undefined || (Array.isArray(key.channels) && key.channels.includes(channelId))) &&
    (key.modelScopeSet === true ? Array.isArray(key.models) && key.models.includes(canonicalId) :
      key.models === undefined || (Array.isArray(key.models) && (key.models.length === 0 || key.models.includes(canonicalId))))
}
function allowedChannel(key, channelId) {
  return !key || key.channels === undefined || (Array.isArray(key.channels) && key.channels.includes(channelId))
}

function candidatesForChannel(channel, requested, aliasesEnabled) {
  try {
    const resolved = resolveModel([channel], requested)
    if (!aliasesEnabled) {
      const namespace = requested.startsWith(`${channel.id}/`) ? channel.id : channel.prefix
      const rawId = requested.slice(namespace.length + 1)
      if (rawId !== resolved.modelId) return []
    }
    return [{ channelId: channel.id, modelId: resolved.modelId, canonicalId: resolved.canonicalId }]
  } catch { return [] }
}

function unqualifiedCandidates(channels, requested, eligible, aliasesEnabled) {
  const direct = []
  const aliases = []
  for (const channel of channels) {
    if (channel.models?.some(model => model.id === requested && channel.selected?.includes(model.id))) {
      const row = { channelId: channel.id, modelId: requested, canonicalId: `${channel.id}/${requested}` }
      if (eligible(row)) direct.push(row)
    }
    if (!aliasesEnabled) continue
    for (const [modelId, alias] of Object.entries(channel.aliases || {})) {
      if (alias === requested && channel.selected?.includes(modelId) && channel.models?.some(model => model.id === modelId)) {
        const row = { channelId: channel.id, modelId, canonicalId: `${channel.id}/${modelId}`, alias: requested }
        if (eligible(row)) aliases.push(row)
      }
    }
  }
  return direct.length ? direct : aliases
}

/**
 * Resolve an authorized public model name without choosing a route on ambiguity.
 * Group membership is an explicit routing boundary; this module never performs a
 * provider call or selects a retry/failover candidate.
 */
export function resolveDirectory(state, { model, canonicalId, keyId = null, channelId, groupId } = {}) {
  const requestedModel = typeof model === 'string' ? model : canonicalId
  if (typeof requestedModel !== 'string' || !requestedModel || requestedModel.length > 192) return { ok: false, code: 'invalid_model', candidates: [] }
  const key = keyFor(state, keyId)
  if (key === false) return { ok: false, code: 'key_unavailable', candidates: [] }
  const aliasesEnabled = state?.preferences?.aliasesEnabled !== false
  let group = null
  if (groupId !== undefined) {
    // Old keys did not carry group scopes; they are intentionally not group-authorized.
    if (!key || !Array.isArray(key.groups) || !key.groups.includes(groupId))
      return { ok: false, code: 'group_not_authorized', candidates: [] }
    group = (Array.isArray(state?.groups) ? state.groups : []).find(item => item?.id === groupId && item.enabled === true)
    if (!group) return { ok: false, code: 'group_unavailable', candidates: [] }
  }

  const groupMembers = group ? (group.models || []).filter(item => item?.enabled === true) : null
  const members = group ? new Map(groupMembers.map(item => [item.id, item])) : null
  if (group) {
    const rows = []
    const rawMatches = groupMembers.filter(member => {
      const prefix = typeof member.channelId === 'string' ? `${member.channelId}/` : ''
      return prefix && typeof member.id === 'string' && member.id.startsWith(prefix) && member.id.slice(prefix.length) === model
    })
    // A raw name that happens to equal a different member's canonical ID is
    // still raw input. Canonical lookup is opt-in via its own explicit field.
    const matches = rawMatches.length ? rawMatches : (typeof canonicalId === 'string'
      ? groupMembers.filter(member => member?.id === canonicalId) : [])
    for (const member of matches) {
      const prefix = typeof member.channelId === 'string' ? `${member.channelId}/` : ''
      if (!prefix || typeof member.id !== 'string' || !member.id.startsWith(prefix)) continue
      const modelId = member.id.slice(prefix.length)
      if (typeof model === 'string' ? model !== modelId : canonicalId !== member.id) continue
      const channel = (state.channels || []).find(row => row?.id === member.channelId && row.enabled === true &&
        (!channelId || row.id === channelId) && allowedChannel(key, row.id))
      if (!channel || !channel.selected?.includes(modelId) || !channel.models?.some(row => row.id === modelId)) continue
      if (!allowedByKey(key, channel.id, member.id)) continue
      rows.push({ channelId: channel.id, modelId, canonicalId: member.id, groupId: group.id,
        ...(Number.isSafeInteger(member.concurrencyLimit) ? { concurrencyLimit: member.concurrencyLimit } : {}) })
    }
    const uniqueRows = unique(rows)
    if (!uniqueRows.length) return { ok: false, code: 'model_not_found', candidates: [] }
    if (uniqueRows.length !== 1) return { ok: false, code: 'ambiguous', candidates: uniqueRows }
    return { ok: true, ...uniqueRows[0] }
  }
  const channels = (Array.isArray(state?.channels) ? state.channels : []).filter(channel => channel?.enabled === true &&
    (!channelId || channel.id === channelId) && allowedChannel(key, channel.id) &&
    (!members || (group.models || []).some(item => item?.enabled === true && item.channelId === channel.id && members.has(item.id))))
  const eligible = row => allowedByKey(key, row.channelId, row.canonicalId) && (!members || members.has(row.canonicalId))

  // Namespace/prefix matching has precedence over a coincidentally equal raw ID,
  // but only among channels the caller can see. Unknown slash-containing IDs are
  // still valid exact upstream model names.
  const modelName = requestedModel
  const namespaced = channels.filter(channel => modelName.startsWith(`${channel.id}/`) ||
    (typeof channel.prefix === 'string' && channel.prefix && modelName.startsWith(`${channel.prefix}/`)))
  const prefixed = channels.filter(channel => typeof channel.prefix === 'string' && channel.prefix &&
    !modelName.startsWith(`${channel.id}/`) && modelName.startsWith(`${channel.prefix}/`) && modelName.length > channel.prefix.length + 1)
  let rows = []
  if (prefixed.length) rows = prefixed.flatMap(channel => candidatesForChannel(channel, modelName, aliasesEnabled)).filter(eligible)
  else if (namespaced.length) rows = namespaced.flatMap(channel => candidatesForChannel(channel, modelName, aliasesEnabled)).filter(eligible)
  else rows = unqualifiedCandidates(channels, modelName, eligible, aliasesEnabled)
  rows = unique(rows)

  if (!rows.length) return { ok: false, code: 'model_not_found', candidates: [] }
  const candidates = rows
  if (candidates.length !== 1) return { ok: false, code: 'ambiguous', candidates }
  return { ok: true, ...candidates[0] }
}
