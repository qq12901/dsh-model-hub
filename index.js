import { Hub, route, common, safeFailure } from './hub.js'
import { check, readJson } from './models.js'
import { reply, digest } from './gateway.js'
import { legacyOwner, registryDependencies } from './compat.js'

export const name = 'dsh-model-hub'
export const inject = ['storage', 'storage.backend.json', 'credentials', 'webServer', 'tools', 'llm', ...registryDependencies()]
// Keep this owner bridge path for compatibility with existing panel integrations.
export const adminPath = '/workbuddy-hub-mobile/manage'

export function controlRoute(hub) {
  return {
    kind: 'exact', path: adminPath, auth: 'required',
    async handler(req, res, peer) {
      const ctrl = new AbortController()
      res.once('close', () => ctrl.abort())
      try {
        const h = req.headers
        const origin = `${req.socket.encrypted ? 'https' : 'http'}://${h.host}`
        check(['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress), 'denied',403)
        check(arguments.length < 3 ? legacyOwner(hub.ctx, req) : peer?.principal?.kind === 'owner', 'denied',403)
        check(req.method === 'POST' && req.url === adminPath && h['x-wb-panel'] === '2' && h.origin === origin
          && (!h['sec-fetch-site'] || h['sec-fetch-site'] === 'same-origin') && /^application\/json\b/i.test(h['content-type'] || ''), 'denied',403)
        check(Number(h['content-length'] || 0) <= 32768, 'size',413)
        const args = await readJson(req, 32768)
        if (args?.action === 'web-login-code') {
          check(hub.gateway.server, 'stopped', 503)
          const login = hub.gateway.issueLogin()
          return reply(res, 200, { ok: true, login, state: hub.view() })
        }
        const result = await hub.manage(args, true, ctrl.signal)
        reply(res, result.ok ? 200 : result.status, result)
      } catch (e) {
        const result = safeFailure(e)
        reply(res,result.status,result,{ connection: 'close' })
      }
    },
  }
}

export function managementTool(hub) {
  return {
    name: 'workbuddy_hub',
    description: '管理本机 DSH 模型中枢。status 查状态；start/stop 启停（停止会中断网关请求）；sync 刷新已授权渠道目录；select 更新该渠道选用的模型。只有用户能在设置页授权或撤销密钥和渠道。',
    parameters: { type: 'object', additionalProperties: false, required: ['action'], properties: {
      action: { type: 'string', enum: common },
      id: { type: 'string', description: 'sync、select 使用的渠道 ID，见 status。' },
      selected: { type: 'array', items: { type: 'string' }, description: 'select 用的完整原始模型 ID 列表（不加渠道前缀）。' },
    } },
    output: { schema: { type: 'string' }, render: (_args, value) => [{ type: 'text', text: value }] },
    async execute(args, exec) {
      const result = await hub.manage(args, false, exec.signal)
      if (!result.ok) return JSON.stringify({ ok: false, code: result.code, status: result.status })
      const { channels, recent, ...summary } = result.state
      return JSON.stringify({ ok: true, ...summary, channels: channels.map(c => ({
        id: c.id, name: c.name, enabled: c.enabled, count: c.models.length,
        ...(args.id === c.id ? { models: c.models.map(m => m.id), selected: c.selected } : { selectedCount: c.selected.length }),
      })), recent: recent.slice(0,3) })
    },
  }
}

export async function apply(ctx) {
  const suffix = digest(process.env.DSH_PROFILE || 'web').slice(0,12)
  const unit = await ctx.storage.backend.get('json').kv.open({
    name: `workbuddy_mobile_${suffix}`, version: 1, tables: [], hasGlobal: true,
  })
  // Metrics are deliberately held in a second plugin-owned KV unit: never mix them
  // into the channel/configuration global or inspect any other profile storage.
  const metricsUnit = await ctx.storage.backend.get('json').kv.open({
    name: `workbuddy_metrics_${suffix}`, version: 1, tables: [], hasGlobal: true,
  })
  const hub = new Hub(ctx, unit, metricsUnit)
  ctx.effect(() => async () => {
    try { await hub.dispose() } finally { await metricsUnit.close() }
  })
  // Only our own loopback route receives a volatile bearer. Never attach it to draft discovery URLs.
  ctx.on('llm-pi-ai/request-headers', (request, headers, next) => {
    if (request.provider === route && hub.registration && request.baseURL === hub.gateway.baseURL && hub.gateway.token) {
      headers.set('authorization', 'Bearer ' + hub.gateway.token)
    }
    return next()
  })
  await hub.init()
  ctx.effect(() => ctx.webServer.register(controlRoute(hub)))
  ctx.effect(() => ctx.tools.register(managementTool(hub)))
}
