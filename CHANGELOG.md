# 版本记录

## 1.0.0

- 首个 1.0 版本：插件包名为 `dsh-model-hub`，显示名称为 DSH Model Hub。
- 提供本机模型网关、渠道和模型目录、命名 API Key、路由组、请求统计和用量估算。
- 支持 OpenAI、Responses、Anthropic 和 Gemini 的有限协议适配；媒体接口默认关闭。
- 保留已有安装的 provider ID `wb-mobile`、配置/凭据存储键和 owner 管理路由，升级时不迁移或暴露凭据。
- 要求 DSH `>=0.3.0-rc.4`，不设上限；这是按 semver `includePrerelease` 规则验证后的真实最低版本。插件构造需要 `ctx.webServer.getOrigin()`，管理路由需要 route handler 的 `peer.principal` owner 身份；DSH 0.2.0-rc.1 缺少这些 API，不能宣称兼容。owner 身份仅保护本机管理接口。健康接口直接读取包版本。
- 修复网页定价模块依赖加载失败引起的登录 `denied`。表单在初始化完成前不可提交；只在一次性码兑换端点兼容本机 Tdsh 来源，管理接口仍限定同源。
- 修复流式协议转换、组成员撤权、备用渠道别名、异常 Retry-After 重放、视频并发占位和配置迁移。修正评测历史隔离、路由预览、Key 筛选及 CSV 导出范围。

本项目的离线测试只使用本地 mock 和 loopback fixture，不代表真实 provider、计费或目标设备视觉验收。第三方账号 OAuth、账号导入导出、Cookie/会话扫描、余额、自动签到和原服务更新器不在本插件范围内。
