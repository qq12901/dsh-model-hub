# 版本记录

## 1.0.1

- 修复从 Tdsh 页面打开网关控制台时，WebView 顶层导航被错误判定为跨来源请求的问题。iframe 和跨来源 API 请求仍然拒绝。

## 1.0.0

- 首个 1.0 版本：插件包名为 `dsh-model-hub`，显示名称为 DSH Model Hub。
- 提供本机模型网关、渠道和模型目录、命名 API Key、路由组、请求统计和用量估算。
- 支持 OpenAI、Responses、Anthropic 和 Gemini 的有限协议适配；媒体接口默认关闭。
- 保留已有安装的 provider ID `wb-mobile`、配置/凭据存储键和 owner 管理路由，升级时不迁移或暴露凭据。
- 支持 DSH `>=0.2.0-rc.1`，不设上限；健康接口直接读取包版本。

本项目的离线测试只使用本地 mock 和 loopback fixture，不代表真实 provider、计费或目标设备视觉验收。第三方账号 OAuth、账号导入导出、Cookie/会话扫描、余额、自动签到和原服务更新器不在本插件范围内。
