import { createRequire, findPackageJSON } from 'node:module'
import { dirname, isAbsolute, join } from 'node:path'
import { check, effortNames, local } from './models.js'

export function hostPort(server) {
  let port = server.port
  if (typeof server.getOrigin === 'function') {
    const url = new URL(server.getOrigin())
    check(['http:', 'https:'].includes(url.protocol), 'port')
    port = Number(url.port || (url.protocol === 'https:' ? 443 : 80))
  }
  check(Number.isInteger(port) && port > 0 && port < 65536, 'port')
  return port
}

// Only the old two-argument HTTP handler needs separate browser authentication.
// Never infer an owner from loopback, a matching Origin, or a missing principal.
export function legacyOwner(ctx, req) {
  try {
    const connection = ctx.get('connection')
    if (typeof connection?.requestRejection !== 'function' || typeof connection.admit !== 'function') return false
    const result = connection.admit(req)
    if (!result || 'rejection' in result || !result.peer || typeof result.peer !== 'object') return false
    if ('principal' in result.peer) return result.peer.principal?.kind === 'owner'
    return result.peer === connection.operator
  } catch { return false }
}

// DSH resolves profile imports against its installation. Standalone offline tests
// use an explicit installation root; never search the session working directory.
const piName = '@deepseek-ai/dsh-llm-pi-ai'
const host = createRequire(isAbsolute(process.env.DSH_INSTALL_DIR || '')
  ? join(process.env.DSH_INSTALL_DIR, 'package.json') : import.meta.url)

// In the old adapter API the credential record helper was public and there
// was no provider registry. Retain Cordis' startup/teardown dependency otherwise.
export function registryDependencies() {
  try {
    if (typeof host(piName).recordKeyFor === 'function') return []
  } catch (error) {
    if (error.code !== 'MODULE_NOT_FOUND') throw error
  }
  return ['piAiProviders']
}

function legacyRuntime() {
  const entry = host.resolve(piName)
  const fromAdapter = createRequire(entry)
  const { PiAiAdapter } = host(piName)
  const { resolveRetryPolicy, resolveImageAttachmentAccess } = fromAdapter('@deepseek-ai/dsh-llm')
  // pi-ai exposes this protocol under the ESM `import` condition only. Use
  // the adapter's own installed package and its export map, not a bundled SDK.
  const manifest = findPackageJSON('@earendil-works/pi-ai', entry)
  const pattern = fromAdapter(manifest).exports['./api/*'].import
  const { openAICompletionsApi } = fromAdapter(join(dirname(manifest), pattern.replace('*', 'openai-completions.lazy')))
  return { PiAiAdapter, resolveRetryPolicy, resolveImageAttachmentAccess, api: openAICompletionsApi() }
}

function legacyProfiles(provider, profile, runtime) {
  const { displayName, baseURL, api, models, compat } = profile
  const rows = models.map(({ id, name, input, contextWindow, maxTokens, reasoningEfforts }) => ({
    id, name, input, contextWindow, maxTokens, api, provider, baseUrl: baseURL, compat,
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, reasoning: !!reasoningEfforts,
    ...(reasoningEfforts ? { thinkingLevelMap: Object.fromEntries(['off', ...effortNames]
      .map(level => [level, reasoningEfforts[level] ?? null])) } : {}),
  }))
  const piProvider = {
    id: provider, name: displayName, baseUrl: baseURL, getModels: () => rows,
    auth: { apiKey: { name: displayName, resolve: async ({ credential }) => ({
      auth: credential?.key ? { apiKey: credential.key } : {}, source: displayName,
    }) } },
    stream: (...args) => runtime.api.stream(...args),
    streamSimple: (...args) => runtime.api.streamSimple(...args),
  }
  return new Map([[provider, {
    provider, displayName, baseURL, api, piProvider, modelErrors: new Map(),
    configuredMaxTokens: new Map(rows.map(row => [row.id, row.maxTokens])),
    streamIdleTimeoutMs: 300000, maxRequestImageBytes: profile.maxRequestImageBytes,
    requestImagePixelBudget: 4194304, requestImageMaxBytes: 1048576,
    maxRequestImages: 50, imageOffloadCountQuantum: 10,
    retryPolicy: runtime.resolveRetryPolicy(profile.retryPolicy, provider),
  }]])
}

export function registerProvider(hub, provider, profile) {
  const { ctx, gateway } = hub
  const registry = ctx.get ? ctx.get('piAiProviders') : ctx.piAiProviders
  if (registry) return registry.register(provider, profile)
  check(!registryDependencies().length, 'route', 503)
  const runtime = legacyRuntime()
  let profiles = legacyProfiles(provider, profile, runtime)
  const adapter = new runtime.PiAiAdapter({
    profiles: () => profiles, auth: {},
    resolveApiKey: async (id, selected) => {
      check(hub.registration === dispose && gateway.server && gateway.token && id === provider
        && selected === profiles.get(provider) && selected.baseURL === gateway.baseURL
        && selected.baseURL === `http://${local}:${gateway.port}/v1`, 'stopped', 503)
      return gateway.token
    },
    resolveAttachments: () => ctx.get('attachments'),
    resolveImageAccess: (attachments, ref) => runtime.resolveImageAttachmentAccess(attachments,
      path => ctx.get('fs')?.processPathFromHostPath(path), ref),
  })
  const handle = ctx.llm.registerAdapter([provider], adapter)
  function dispose() {
    profiles = new Map()
    return handle()
  }
  dispose.replace = next => {
    const previous = profiles
    profiles = legacyProfiles(provider, next, runtime)
    try { handle.replace([provider]) } catch (error) { profiles = previous; throw error }
  }
  return dispose
}
