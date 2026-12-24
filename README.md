# DSH Model Hub 3.3.1

## 中文：安装后快速使用

> 本指南对应源码中的 3.3.1 界面与接口，不表示已部署到某台设备、完成真实上游验证或做过浏览器视觉验收。请只连接你获授权的上游服务；推理、探测和媒体请求可能计费。

> 3.3.1 将插件品牌更名为 DSH Model Hub。为兼容既有安装，DSH 内部 provider ID `wb-mobile`、配置/凭据存储键和 owner 管理路由 `/workbuddy-hub-mobile/manage` 保持不变；这些只是历史兼容标识，不代表连接 WorkBuddy 内置模型。

### 1. 启动网关并登录本机控制台

1. 在已登录的 Tdsh/DSH 中打开 **设置 → DSH Model Hub**。在此原生面板启动/停止网关、停止后更改本机端口，并生成网页登录码。控制台的**网关高级设置**可配置请求体上限（1–16 MiB，默认 16 MiB）、请求体并发内存预算（0=关闭，或不低于单请求上限、最大 64 MiB）、仅路由组流式响应头返回后的首字节超时（1–120 秒，默认 30 秒）、别名与 Messages 接口开关、IANA 统计时区（默认 UTC）和历史保留天数（0=仅数量上限，或 1–365 天）。默认监听 `127.0.0.1:8789`；不是局域网或公网服务。
2. 网关运行后点击 **打开控制台**，或在同一设备的浏览器直接打开 `http://127.0.0.1:8789/hub`（端口以面板为准）。`/`、`/hub`、`/console` 和 `/dashboard.html` 都提供控制台页；`/v1` 是 API 根，不是登录页。不要把控制台嵌入第三方页面。
3. 回到已登录的 **设置 → DSH Model Hub**，选择 **生成网页登录码**；在控制台输入后登录。码为一次性，约两分钟到期；控制台会话约两小时到期，也可退出。不要把登录码放进 URL、聊天或 API Key 字段。
4. 网关停止时不能签发登录码；只有本机 DSH 所有者原生面板能签发。浏览器控制台的“设置”不能启动/停止服务或改端口。受限 `workbuddy_hub` 工具仅支持 `status/start/stop/sync/select`，不能签发登录码、添加渠道或管理 Key。

三种授权不要混用：网页登录码用于兑换本标签页控制台会话；命名网关 API Key 用于外部 API 客户端；DSH 内部模型连接使用独立的临时能力。控制台管理请求使用同源 `/console/*`；普通客户端使用 `/v1/*`。

### 2. 添加授权渠道与选模型

1. 在控制台 **聚合渠道** 添加渠道，手动输入名称、Base URL 与该服务签发的 API Key；可选择协议并设置模型前缀。支持 HTTPS，HTTP 仅限 loopback。也可手动输入模型 ID；手动模式跳过目录请求，**不会验证 Key 或实际推理权限**。
2. “官方模板”只是预填名称、地址、协议和前缀的表单快捷项，不会自动连接、验证服务商、提供凭据或构成官方背书。检查地址和授权后再输入自己的 Key 并提交。
3. 目录同步会调用上游模型清单接口。然后显式选择要发布的模型；刷新目录不会自动选中新模型。可在渠道中管理名称、启停、别名、Key 和模型选择。模型发布成功只说明本地路由已配置，不证明上游当前可用。
4. API 模型 ID 通常是 `渠道前缀/上游模型ID`（未设前缀则用随机渠道 ID）；别名为渠道内的本地映射，可由高级设置总开关关闭。命名 Key 可限制到已选模型；新 Key 未指定范围沿用全部已发布且已选模型。编辑时显式保存的空模型范围表示**不允许任何模型**，不等同于旧配置缺省范围。撤销/停用 Key 会中止该 Key 的进行中请求。请求与授权行为建议在保存前用 **设置 → 管理网关 Key** 核对。
5. 选中的模型也会发布到 DSH 的 **DSH Model Hub · Mobile** provider。可新建对话试用，但真实请求会把提示、上下文及适用附件/工具信息发送给所选上游并可能产生费用。

### 2.1 创建多渠道路由组（可选）

在控制台 **聚合渠道 → 路由组与故障策略 → 新建路由组**，填写组名和策略，勾选同一公开模型 ID 对应的已启用渠道模型，然后保存。外部模型 ID 形式为 `g…/上游原始模型名`。支持 `primary`（首选顺序）、`round_robin`（轮询）、`least_busy`（较少并发优先）、`weighted`（按权重抽取）、`priority`（高优先级优先）；可选 sticky session TTL、每模型并发、失败重试数、重试状态、冷却/熔断阈值。配置 `x-wb-session` 请求头后才启用 sticky session。命名客户端 Key 必须明确授权路由组，同时受模型和渠道范围限制；空候选或未授权组直接拒绝。DSH 内部模型能力与命名客户端 Key 分开授权。请求可能切到组内另一渠道并产生额外费用。

### 3. 协议与能力边界

渠道协议可设为 `openai`、`responses`、`anthropic` 或 `gemini`。这些不是任意双向协议转换器：

- `openai` 将允许的 `/v1/chat/completions`、`/v1/responses`、`/v1/messages` 路径按同名上游路径原生转发，具体能否用取决于上游。
- `responses` 原生转发 `/v1/responses`；也可把 Chat Completions 的文本、function tools 和 function-call 历史转为 Responses input/instructions/tools，但不接受 Messages 输入。
- `anthropic` 原生转发 `/v1/messages`；也可转换 Chat system、工具声明、`tool_calls`/`tool_call_id` 历史和受支持图片为 Messages 的 `tool_use`/`tool_result`。
- `gemini` 只接受 Chat Completions 输入并转为 Gemini `generateContent`/流式接口；支持有限的 systemInstruction、functionDeclarations、工具调用/返回及内嵌图片。
- 适配器只接受白名单字段。图片仅限有大小上限的 base64 data URI PNG/JPEG/GIF/WebP，不会抓取任意 URL。非支持内容、无效工具历史或不支持输入会明确拒绝。原生转发也要求目标上游实际支持该路径和请求格式。

流式响应支持程度也受协议及上游返回格式限制。实际能力、目录兼容性和计费规则须以你获授权的上游为准；本项目没有用真实 provider 验证。

### 4. 备用路由、主动探测与媒体

- **单渠道备用**默认关闭，需明确选择；只在主渠道上游 HTTP **502/503/504** 时尝试已启用、有凭据且发布同一模型的备用渠道。**路由组重试**要求组的 `maxRetries > 0`，最多 3 次额外尝试（总计 4 次）。可重试 HTTP 状态仅可从 502/503/504 子集中配置；不能将 401/402/403/404/429 加入。不会承诺普通网络异常均可重试；流式只在响应头后首字节前的空流/超时重试，已有任何流式输出后绝不重放。`Retry-After` 是最低等待时间，不会被指数退避上限截短；否则采用有界指数退避及抖动。请求会发给下一渠道；首渠道可能已处理，重试可能重复计费。启用前检查每个渠道的数据条款。
- **主动探测**不是只读健康检查。目录探测会实际请求上游模型目录；单模型/批量模型探测会提交真实推理请求（固定短提示），每次发起探测操作都须用户确认，可能计费。批量操作只确认一次，随后逐个探测；可停止剩余项目。渠道状态/目录时间本身不代表上游健康。
- **媒体 API**默认关闭；仅支持 OpenAI 协议渠道、显式启用媒体并使用受模型范围限制的命名客户端 Key。有限路径包括 `GET /v1/media/models`、`GET /v1/media/tasks`、`POST /v1/images/generations`、`multipart/form-data POST /v1/images/edits`（总请求及单个 image/mask 最大 8 MiB）、`POST /v1/videos`，及本机签发视频 ID 的状态、内容和 `POST /v1/videos/<本机ID>/cancel`。取消需上游明确确认。参数、响应（最多 12 MiB）、并发、超时、任务数及有效期均有限，且需上游兼容实现。媒体请求会发送上游并可能额外计费；这不等于通用图像理解、音频或任意视频上传。

### 5. 使用 API、请求统计

默认 API 根地址是 `http://127.0.0.1:8789/v1`，端口可变。外部客户端用命名 API Key 通过 `Authorization: Bearer <key>` 或 `x-api-key` 鉴权，不要把 Key 放在 URL。常用接口：

| 方法与路径 | 用途 |
| --- | --- |
| `GET /health` | 无需 API Key 的本机状态；ready 不保证上游推理成功。 |
| `GET /v1/models` | 当前 Key 有权访问的已启用、已选模型。 |
| `POST /v1/chat/completions` | Chat Completions，支持 JSON/SSE（上游和所选协议须兼容）。 |
| `POST /v1/responses`、`POST /v1/messages` | 有限制的原生转发或协议适配；见上方协议矩阵。 |
| `POST /v1/responses/compact` | 仅 `openai`/`responses` 上游；可在已授权路由组内选择一个兼容成员，但不重试、不切换。 |
| `POST /v1/messages/count_tokens` | 仅 `anthropic` 上游；可在已授权路由组内选择一个兼容成员，但不重试、不切换。 |
| `GET /v1/media/models`、`GET /v1/media/tasks` | 命名客户端 Key 可见范围内的媒体模型和本机视频任务。 |
| `POST /v1/images/generations`、`POST /v1/images/edits`、`POST /v1/videos` | 媒体须启用且渠道、协议和 Key 范围均符合要求；image edit 为最多 8 MiB multipart。 |
| `GET /v1/videos/<本机ID>[/content]`、`POST /v1/videos/<本机ID>/cancel` | 仅可访问本机签发、当前 Key 授权的视频 ID；取消需上游确认。 |

`GET /health` 是无 Key 的本机 liveness/status（不保证上游成功）。命名客户端 Key 可读取 `GET /usage`、`/usage/recent`、`/usage/analytics`、`/usage/timeseries`、`/usage/perf` 及 `/v1/usage*` 同义路径；仅统计该 Key 数据。支持毫秒 `from/to`（默认近 30 天、最多 365 天）、`model/channelId/outcome`；recent 支持 `offset` 0–500、`limit` 1–100。只允许内部 DSH principal 或启用客户端 Key 查询 `GET /routes/explain?model=…`、`/v1/routes/explain`、`/models/health`、`/v1/models/health`；`/models/disabled` 与 `/v1/models/disabled` 只允许内部 DSH principal。诊断是本地配置和被动运行状态，不发上游探测请求。控制台管理统计从已登录同源 `POST /console/manage` status/filter/pagination 获取，DSH owner 面板使用保留的兼容路由 `POST /workbuddy-hub-mobile/manage`。请求记录最多 **500** 条脱敏摘要（另可按保留天数提前清理）；CSV 导出当前筛选命中的全部保留记录；运行事件最多 100 条，不是完整审计日志。

仅 DSH owner/internal principal 可读取本机 `GET /logs`、`GET /logs/export` 和 `GET /activity/history`；这些端点只返回有界、脱敏的本地请求摘要与运行事件，不是完整原始日志，不包含 prompt、请求头、凭据、Key、URL 或原始上游错误正文，也不探测上游。`/logs/export` 是同一有界数据的 CSV 形式；`/activity/history` 只返回本地运行事件。它们不是上游账户活动、账单或余额接口。

设置中的客户端连接页只生成可复制的静态模板：保留 Python/curl/Node，并提供 Codex CLI（`OPENAI_BASE_URL` 规范为 `/v1`）和标注实验性的 Claude Code（`ANTHROPIC_BASE_URL` 使用 channel root；需启用 Messages 和 Anthropic 兼容渠道）。模板只含占位 Key，不写入客户端配置、不保存凭据、不发请求。连接页的 cost estimate 是瞬时本地估算，仅使用用户手填 token/费率；缺少费率表示未知，不是免费，也不是 provider pricing、账单、余额或同步结果。

用量页另提供 owner-only 的本地费率编辑：owner 可为规范模型保存人工输入/输出单价与三字母币种（每模型一条，币种分开累计）。持久化估算只读取最近最多 **500** 条本地保留 token 记录；有匹配费率的模型按对应币种分箱，未匹配模型或无价格记录为 `unknown`。这些费率和估算不来自上游动态 pricing sync，不是账单或余额，也不代表真实计费。

默认请求体上限为 **16 MiB**；单次 JSON 超限返回错误。可选请求体内存预算为 0（不启用预算）或 1–64 MiB 且不得小于单次上限；预算不足等待至最多 5 秒再失败。HTTP server `headersTimeout` 为 10 秒、`requestTimeout` 为 30 秒；上游调用硬截止为 300 秒。偏好里的首字节超时只用于**路由组流式响应头已返回后到首个流数据**，不控制普通调用或建连/首响应头。统计最多 500 条请求、100 条事件；不提供完整审计或无限历史。
路由组旧配置中的 `group.budget`（`maxRequests`/`maxTokens`）目前可能被校验并保存，但没有 runtime enforcement，也没有对应 UI 控件；不要把它当作已支持的配额/限流功能，也不要据此推断会阻止请求。

### 6. 安全、测试与限制

网关绑定 loopback；不提供 LAN/公网监听。上游 URL 校验、固定路由、凭据绑定 Base URL、命名 Key 的模型范围和同源控制台验证用于降低误发风险，但不能替代对服务商、URL、TLS、授权和费用的检查。删除渠道会撤销此插件保存的对应上游凭据。官方模板只预填值，不验证官方身份或服务可用性。

本插件不是完整的第三方账号服务：没有第三方账号 OAuth、账号导入/导出、Cookie/会话扫描、真实账号余额/订阅/健康、自动签到或奖励任务，也不含原版全部高级管理、代理槽管理或原版服务更新。账号池是静态 API 渠道汇总。

离线自动化测试（在插件目录及 DSH 测试依赖环境可用时）：

```sh
env -u NODE_OPTIONS node --test --test-isolation=none test/*.mjs
```

此命令用于离线自动化测试。测试数随工作区变化，请以当前命令结果为准；离线测试不代表目标手机界面验收或真实 provider 验证。

---

## English

# DSH Model Hub 3.3.1

> This guide describes the 3.3.1 source interface and API. It does not claim deployment on a device, validation against a real provider, or browser visual acceptance. Use only upstream services you are authorized to access. Inference, probes, fallback requests, and media calls may incur charges.

> Version 3.3.1 rebrands the plugin as DSH Model Hub. For compatibility, the existing DSH provider ID `wb-mobile`, local configuration/credential keys, and owner bridge route `/workbuddy-hub-mobile/manage` remain unchanged; these are legacy internal identifiers, not a WorkBuddy built-in model integration.

### 1. Start the gateway and sign in

1. In the signed-in Tdsh/DSH app, open **Settings → DSH Model Hub**. This native panel starts/stops the gateway, changes its port while stopped, and issues web login codes. Console **Advanced gateway settings** configure body limit (1–16 MiB, default 16), optional concurrent body-memory budget (0 off, or at least the body limit and up to 64 MiB), post-header first-byte deadline for route-group streams only (1–120 seconds, default 30), alias and Messages toggles, IANA timezone (UTC default), and retention days (0–365; zero uses only the count cap). The listener is loopback `127.0.0.1:8789`, not a LAN or public service.
2. Once running, choose **Open console**, or open `http://127.0.0.1:8789/hub` directly in a browser on the same device (use the port shown in the panel). `/`, `/hub`, `/console`, and `/dashboard.html` serve the console page; `/v1` is the API root, not the sign-in page. Do not embed the console in another page.
3. Return to the signed-in native **Settings → DSH Model Hub** panel and choose **Generate web login code**. Enter it in the console. The one-time code expires in about two minutes; the console session expires in about two hours and can also be signed out. Never put the login code in a URL, chat, or API-key field.
4. A stopped gateway cannot issue a code, and only the local DSH owner panel can issue one. The browser console cannot start/stop the service or change its port. The restricted `workbuddy_hub` tool supports only `status/start/stop/sync/select`; it cannot issue codes, add channels, or manage keys.

Do not interchange the three credentials: the web login code exchanges for the current tab's console session; a named gateway API key is for external API clients; DSH's model connection uses a separate ephemeral capability. Console management uses same-origin `/console/*`; regular clients use `/v1/*`.

### 2. Add an authorized channel and select models

1. In **Channels**, add a name, Base URL, and API key issued by that provider. Select a protocol and optional model prefix. HTTPS is supported; HTTP is limited to loopback. You may enter model IDs manually, which skips catalog discovery and **does not validate the key or inference access**.
2. An “official template” only fills the name, URL, protocol, and prefix fields. It does not connect, validate a provider, supply credentials, or imply endorsement. Check the endpoint and authorization before entering your own key and submitting.
3. Catalog sync calls the upstream model-list endpoint. Explicitly select models to publish; refreshing the catalog does not automatically select new models. Channel names, enablement, aliases, keys, and model selections can be managed in the console. A published model indicates local route configuration, not current upstream availability.
4. API model IDs normally use `channel-prefix/upstream-model-id` (or the generated channel ID when no prefix is set); aliases are channel-local mappings and can be globally disabled in advanced settings. A new key with no specified scope uses all published, selected models. An explicitly saved empty model scope while editing means **no model access**, not the legacy omitted-scope default. Disabling/revoking a key cancels its in-flight requests. Review access under **Settings → Manage gateway keys**.
5. Selected models are also published to DSH as the **DSH Model Hub · Mobile** provider. Starting a chat sends prompts, context, and applicable attachments/tool information to the chosen upstream and may incur charges.

### 2.1 Optional multi-channel route groups

Open **Channels → Route groups & failure policy → New group**. Enter a name and strategy, select enabled channel models that publish the same public model ID, then save. Client-facing model IDs are `g…/original-upstream-model-name`. Strategies are `primary` (configured order), `round_robin`, `least_busy`, `weighted`, and `priority`. Optional settings include sticky-session TTL, per-model concurrency, retry count/statuses, cooldown, and circuit threshold. Sticky routing is enabled only when the request includes optional `x-wb-session`. A named client key must be explicitly authorized for a group and remains subject to model and channel scopes; empty/unauthorized candidates are rejected. DSH's internal model capability is separate from named client keys. A request can reach another configured channel and incur additional charges.

### 3. Protocol and capability boundaries

Channel protocols are `openai`, `responses`, `anthropic`, and `gemini`. These are not unrestricted bidirectional converters:

- `openai` forwards the allowed `/v1/chat/completions`, `/v1/responses`, and `/v1/messages` paths to the corresponding native upstream paths; actual availability depends on the provider.
- `responses` forwards native `/v1/responses`; it can adapt Chat Completions text, function tools, and function-call history to Responses input/instructions/tools, but does not accept Messages input.
- `anthropic` forwards native `/v1/messages`; it can adapt Chat system messages, tool declarations, `tool_calls`/`tool_call_id` history, and supported images to Messages `tool_use`/`tool_result`.
- `gemini` accepts only Chat Completions input and adapts it to Gemini `generateContent` or its streaming endpoint. It supports bounded systemInstruction, functionDeclarations, tool calls/results, and inline images.
- Adapters accept allowlisted fields only. Images are limited to bounded base64 data-URI PNG/JPEG/GIF/WebP; arbitrary URLs are never fetched. Unsupported content, invalid tool history, or unsupported input is rejected. Native passthrough still requires upstream support for the path and request format.

Streaming support also depends on the selected protocol and upstream response format. Verify actual capabilities, catalog behavior, and billing with your authorized provider; this project has not been validated against a real provider.

### 4. Fallback, active probes, and media

- **Single-channel fallback** is off by default and must be selected explicitly. It is attempted only after primary upstream HTTP **502/503/504**; the fallback must be enabled, credentialed, and publish the same selected model. **Route-group retries** require `maxRetries > 0`, allow at most three extra attempts (four total), and allow only a configured subset of HTTP 502/503/504. Users cannot add 401/402/403/404/429; ordinary network exceptions are not guaranteed retryable. Streaming retries happen only before first data after response headers. Duplicate charges remain possible if the first provider already processed a request.
- **Active probes are not read-only health checks.** A catalog probe makes a real catalog request; a model or batch probe sends a real inference request (with a short fixed prompt). Each probe action requires user confirmation and may incur charges. A batch requires one confirmation and then probes models sequentially; remaining probes can be stopped. Channel state/catalog timestamps alone do not establish upstream health.
- **Media API** is off by default. It requires an OpenAI-protocol channel, explicit media enablement, and a named client key scoped to models. Routes include `GET /v1/media/models`, `GET /v1/media/tasks`, `POST /v1/images/generations`, multipart `POST /v1/images/edits` (8 MiB request/image/mask bounds), `POST /v1/videos`, local-ID status/content, and `POST /v1/videos/<local-id>/cancel`. Cancel succeeds only after upstream confirmation. Responses, concurrency, timeout, task count and lifetime are bounded. Media may incur charges and does not imply generic image understanding, arbitrary video uploads, or universal vendor support.

### 5. API and request statistics

The default API base URL is `http://127.0.0.1:8789/v1`; the port is configurable. Route-group models use `g…/original-upstream-model-name`. The optional `x-wb-session` header enables sticky routing. External clients authenticate with a named API key using `Authorization: Bearer <key>` or `x-api-key`. Never put keys in URLs.

| Method and path | Purpose |
| --- | --- |
| `GET /health` | Local status without an API key; `ready` does not guarantee upstream inference. |
| `GET /v1/models` | Enabled, selected models visible to the current key. |
| `POST /v1/chat/completions` | Chat Completions JSON/SSE, subject to protocol and upstream support. |
| `POST /v1/responses`, `POST /v1/messages` | Limited native passthrough or protocol adaptation; see the matrix above. |
| `POST /v1/responses/compact` | Native `openai`/`responses` upstream only; may select one compatible authorized route-group member but never retries/fails over. |
| `POST /v1/messages/count_tokens` | Native `anthropic` upstream only; may select one compatible authorized route-group member but never retries/fails over. |
| `GET /v1/media/models`, `GET /v1/media/tasks` | Enabled client-key-scoped media models and local video tasks. |
| `POST /v1/images/generations`, multipart `POST /v1/images/edits`, `POST /v1/videos` | Media, protocol and key-scope gates apply; edits are bounded to 8 MiB. |
| `GET /v1/videos/<local-id>[/content]`, `POST /v1/videos/<local-id>/cancel` | Locally issued ID and key scope only; cancellation requires upstream confirmation. |

Advanced settings configure body limit (1–16 MiB, default 16 MiB), optional body-memory budget (0 off, or at least the request limit up to 64 MiB), first-byte deadline only for route-group streams after response headers (1–120 seconds, default 30), aliases/Messages toggles, IANA timezone and retention days. Server headers timeout is 10 seconds, request timeout 30 seconds, upstream hard deadline 300 seconds. Client keys can GET `/usage`, `/usage/recent`, `/usage/analytics`, `/usage/timeseries`, `/usage/perf` and `/v1/usage*` aliases; data is scoped to that key, time bounds are milliseconds, default range is 30 days, max range 365 days, and recent pagination is offset 0–500/limit 1–100. Internal DSH and enabled client principals can query `/routes/explain?model=…`, `/v1/routes/explain`, `/models/health`, `/v1/models/health`; only internal DSH can query `/models/disabled` and `/v1/models/disabled`. These are local/passive diagnostics, not probes. History is capped at 500 and events at 100; configured timezone applies to stats and export.
Only a DSH owner/internal principal may read local `GET /logs`, `GET /logs/export`, and `GET /activity/history`. These endpoints return bounded, redacted local request summaries and runtime events—not full raw logs—and never include prompts, headers, credentials, keys, URLs, or raw upstream error bodies. They do not probe upstream. `/logs/export` is the same bounded data as CSV; `/activity/history` contains local runtime events only. These are not upstream account activity, billing, or balance endpoints.

The client connection page only generates copyable static templates. It retains Python/curl/Node and adds Codex CLI (`OPENAI_BASE_URL` normalized with `/v1`) plus an explicitly experimental Claude Code template (`ANTHROPIC_BASE_URL` uses the channel root; Messages and an Anthropic-compatible channel must be enabled). Templates contain a placeholder key only: they do not write client configuration, save credentials, or send requests. The connection-page estimate is transient local math from user-entered tokens/rates; missing rates mean unknown, not free, and it is not provider pricing, a bill, a balance, or a sync result.

The Usage page separately provides an owner-only local rate editor. The owner may persist manually entered input/output prices per canonical model and a three-letter currency code (one rate per model; currencies are kept in separate bins). Its persistent estimate uses only the latest **500** retained local token rows. Rows with a matching rate are estimated in that currency; an unmatched model or missing price is reported as `unknown`. Rates and estimates never come from dynamic upstream pricing sync and are not a bill or balance, nor a claim about actual provider charges.

Legacy `group.budget` (`maxRequests`/`maxTokens`) may be validated and persisted when present in old route-group state, but it has no runtime enforcement and no UI control; do not treat it as a supported quota or rate limit.

### 6. Security, tests, and limitations

The gateway binds to loopback, not LAN/public interfaces. URL validation, fixed routes, credentials bound to Base URLs, named-key model scopes, and same-origin console checks reduce misrouting risk but do not replace checking the provider, endpoint, TLS, authorization, or charges. Removing a channel revokes the corresponding upstream credential stored by this plugin. Provider templates only prefill values; they do not verify provider identity or availability.

This is not a full third-party account service. It does not provide OAuth, account import/export, cookie/session scanning, real-account balances/subscriptions/health, automatic check-ins/rewards, the original full advanced management UI, proxy-slot management, or original-service updates. The account pool is a summary of static API channels.

Offline automated tests (from the plugin directory when the DSH test dependency environment is available):

```sh
env -u NODE_OPTIONS node --test --test-isolation=none test/*.mjs
```

This is the offline automated test command. Test counts change as the workspace changes; use the current command result. This does not claim target-phone UI acceptance or real-provider validation.
