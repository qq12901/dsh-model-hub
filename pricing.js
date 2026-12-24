import { check } from './models.js'

export const PRICE_LIMIT = 100
const MODEL_ID = /^c[a-f0-9]{12}\/[\w.][\w./:@+~-]{0,159}$/

export function validateRate(value) {
  check(value && typeof value === 'object' && !Array.isArray(value)
    && Object.keys(value).every(key => ['model','inputPerMillion','outputPerMillion','currency','updatedAt'].includes(key)), 'request')
  check(typeof value.model === 'string' && MODEL_ID.test(value.model), 'request')
  check(Number.isFinite(value.inputPerMillion) && value.inputPerMillion >= 0 && value.inputPerMillion <= 1e9
    && Number.isFinite(value.outputPerMillion) && value.outputPerMillion >= 0 && value.outputPerMillion <= 1e9, 'request')
  check(typeof value.currency === 'string' && /^[A-Z]{3}$/.test(value.currency), 'request')
  check(Number.isSafeInteger(value.updatedAt) && value.updatedAt >= 0, 'request')
  return { model: value.model, inputPerMillion: value.inputPerMillion, outputPerMillion: value.outputPerMillion,
    currency: value.currency, updatedAt: value.updatedAt }
}

/** Convert the text fields of the owner price editor without treating blank as free. */
export function validateRateDraft(value, updatedAt = Date.now()) {
  check(value && typeof value === 'object' && !Array.isArray(value), 'request')
  const amount = raw => {
    check(typeof raw === 'string' && raw.trim() !== '' && /^(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(raw.trim()), 'request')
    const number = Number(raw.trim())
    check(Number.isFinite(number) && number >= 0 && number <= 1e9, 'request')
    return number
  }
  return validateRate({ model: value.model, inputPerMillion: amount(value.inputPerMillion),
    outputPerMillion: amount(value.outputPerMillion), currency: typeof value.currency === 'string' ? value.currency.trim() : value.currency, updatedAt })
}

export function validateRates(values) {
  check(Array.isArray(values) && values.length <= PRICE_LIMIT, 'request')
  const seen = new Set()
  return values.map(value => {
    const rate = validateRate(value)
    check(!seen.has(rate.model), 'request')
    seen.add(rate.model)
    return rate
  })
}

export function canonicalModelForRow(row, catalog = {}) {
  const channels = Array.isArray(catalog.channels) ? catalog.channels : []
  const groups = Array.isArray(catalog.groups) ? catalog.groups : []
  const known = new Set(channels.flatMap(channel => (channel.models || []).map(model => `${channel.id}/${model.id}`)))
  const channelId = typeof row?.channelId === 'string' ? row.channelId : ''
  const requested = typeof row?.model === 'string' ? row.model : ''
  if (!requested) return null
  const slash = requested.indexOf('/')
  const namespace = slash < 0 ? '' : requested.slice(0, slash)
  const suffix = slash < 0 ? requested : requested.slice(slash + 1)
  if (/^g[a-f0-9]{12}$/.test(namespace)) {
    const group = groups.find(item => item.id === namespace)
    const matches = (group?.models || []).filter(member => member.enabled !== false && (!channelId || member.channelId === channelId)
      && member.id.slice(member.channelId.length + 1) === suffix && known.has(member.id))
    return matches.length === 1 ? matches[0].id : null
  }
  const candidates = []
  for (const channel of channels) {
    if (channelId && channel.id !== channelId) continue
    let raw = ''
    if (namespace === channel.id) raw = suffix
    else if (channel.prefix && namespace === channel.prefix) raw = suffix
    else if (!namespace) raw = requested
    else continue
    for (const model of channel.models || []) {
      const alias = channel.aliases?.[model.id]
      if ((model.id === raw || alias === raw) && known.has(`${channel.id}/${model.id}`)) candidates.push(`${channel.id}/${model.id}`)
    }
  }
  return candidates.length === 1 ? candidates[0] : null
}

export function estimateUsage(rows, rates, catalog = {}) {
  const price = new Map((Array.isArray(rates) ? rates : []).map(rate => [rate.model, rate]))
  const bins = new Map()
  let unknownRows = 0
  let unknownInput = 0
  let unknownOutput = 0
  for (const row of (Array.isArray(rows) ? rows : []).slice(0, 500)) {
    const input = Number.isSafeInteger(row?.input) && row.input >= 0 ? row.input : 0
    const output = Number.isSafeInteger(row?.output) && row.output >= 0 ? row.output : 0
    const canonical = canonicalModelForRow(row, catalog)
    const rate = canonical ? price.get(canonical) : null
    if (!rate) { unknownRows++; unknownInput += input; unknownOutput += output; continue }
    if (!bins.has(rate.currency)) bins.set(rate.currency, { currency: rate.currency, amount: 0, input: 0, output: 0, requests: 0 })
    const bin = bins.get(rate.currency)
    bin.input += input; bin.output += output; bin.requests++
    bin.amount += input * rate.inputPerMillion / 1e6 + output * rate.outputPerMillion / 1e6
  }
  return { label: 'local-estimate', retainedRows: Math.min(Array.isArray(rows) ? rows.length : 0, 500),
    bins: [...bins.values()].map(bin => ({ ...bin, amount: Number.isFinite(bin.amount) ? bin.amount : null })),
    unknown: { requests: unknownRows, input: unknownInput, output: unknownOutput } }
}
