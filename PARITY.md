# DSH Model Hub 1.0: upstream parity ledger

This comparison uses [WorkBuddy2API Hub at b66260c](https://github.com/xiongmaoyan12/workbuddy2api-hub/tree/b66260c34e35c4c2c81104481b2d78d7d32a96ad). The tables distinguish source checks and offline tests from real provider and device tests. A Chinese summary follows the tables.

Version 1.0 keeps the provider ID `wb-mobile`, local configuration and credential keys, and the owner route `/workbuddy-hub-mobile/manage` for existing installations. These identifiers do not imply a built-in WorkBuddy model integration.

## Status vocabulary

- **Available (source)** — concrete mobile handler and evidence in the source/tests are identified.
- **Partial** — a deliberately narrower mobile feature exists; the exact boundary is shown.
- **Unsupported** — no implementation; not an open promise.
- **Unverified** — requires a real device/provider or final test run; UI presence alone is not evidence.

## Public route index

“Comparable” below means functionality in the pinned upstream README, not an assertion that the upstream handler's exact contract was independently audited from downloaded `wb_proxy.py`.

| Upstream public route | Mobile counterpart / difference | Status and evidence |
| --- | --- | --- |
| `GET /health` | Local loopback readiness/status; intentionally does not inspect or prove upstream inference health/account availability. | Partial — `gateway.js` |
| `GET /v1/models` | Lists local enabled, selected models visible under the client key scope; not original account-derived live catalogs. | Partial — `gateway.js`, `models.js`, `console.js` |
| `POST /v1/chat/completions` | Chat input; OpenAI native, plus Responses/Anthropic/Gemini adapters. Supports validated function tools/history and supported inline images; no arbitrary image URL fetch. | Available (source/tests) — `gateway.js`, `protocols.js`, `test/protocols32.mjs`; upstream/provider compatibility remains unverified |
| `POST /v1/responses` | Native Responses path where selected channel supports it; Responses adapter accepts Chat input only, not Messages input. | Partial — `gateway.js`, `protocols.js`, `test/protocols32.mjs` |
| `POST /v1/messages` | Native Anthropic Messages path where supported; Anthropic adapter accepts Chat input only, not Responses input. | Partial — `gateway.js`, `protocols.js`, `test/protocols32.mjs` |
| `POST /v1/images/generations` | Opt-in bounded media route for eligible OpenAI-compatible channels, with named key/model scope restrictions. | Partial — `media.js`; real upstream support unverified |
| `POST /v1/images/edits` | Bounded multipart image-edit path; requires an authorized, selected model on an enabled media-capable OpenAI-compatible channel. Image and optional mask are accepted as uploaded bytes, not fetched from arbitrary URLs. | Partial — `media.js`; real upstream support unverified |
| `GET /v1/images/models` / `GET /v1/media/models` | Local list only: enabled media-capable channels and selected models within the named key's channel/model scopes; no upstream catalog discovery. | Partial — `media.js` |
| `GET /v1/media/tasks` | Lists unexpired locally tracked video jobs created by the authenticated named key only. | Partial — `media.js`; process-local, bounded job table |
| `POST /v1/videos` | Opt-in async route with locally issued IDs; limited status/content retrieval below. | Partial — `media.js`; real upstream support unverified |
| `GET /v1/videos/<id>` | Status lookup by local generated job ID only; no arbitrary upstream ID access. | Partial — `media.js` |
| `GET /v1/videos/<id>/content` | Content lookup by local generated ID only. | Partial — `media.js` |
| `POST /v1/videos/<id>/cancel` | Cancels only a locally issued video ID owned by the named key; local status changes to cancelled only after upstream confirms cancellation. | Partial — `media.js`; real upstream support unverified |
| `POST /console/login` | One-time code exchange for the console origin or the local Tdsh origin on port 3088. Management remains same-origin only. | Available (source) — `console.js` |
| `POST /console/manage` | Authenticated, same-origin local channel/model/key/config management operation dispatcher. | Available (source) — `console.js`, actions below |
| `POST /console/logout` | Ends current web session. | Available (source) — `console.js` |
| `POST /console/play` | Owner-session-protected local test/play operation; do not mistake for provider health-only check. | Available (source) — `console.js` |
| `POST /workbuddy-hub-mobile/manage` | DSH owner-principal loopback management bridge; x-wb-panel:2; distinct from browser session and client API key. | Available (source) — `index.js`, `client.js`, `hub.js` |
| `GET /usage`, `/v1/usage` and `/usage/{recent,analytics,timeseries,perf}` (also `/v1/usage/...`) | Bounded local usage summaries and retained request data, filtered to an enabled named client key; range and pagination are bounded. These are not provider/account billing ledgers. | Partial — `usage.js`, `metrics.js`; no prompts, raw credentials, account balance, or account-level usage |
| Upstream `GET /logs`, `/logs/export`, `/activity/history` | Owner/internal-only local diagnostics: bounded redacted request summaries and runtime events, with CSV export and activity-only view. No full raw logs, prompts, headers, credentials, URLs, raw upstream errors, account activity, billing, or balance; no upstream probe. | Partial — `diagnostics.js`, `metrics.js`; local runtime only |
| Upstream `POST /v1/messages/count_tokens`, `/v1/responses/compact` | Native pass-through on `anthropic` for count and `openai`/`responses` for compact. A group request may choose one compatible authorized member, but these native helpers do not retry or fall back. Requires compatible upstream. | Partial — `gateway.js`, `protocols.js`, `test/protocols32.mjs`, `test/gateway32.mjs` |
| `GET /v1/models/health` (`/models/health`), `/v1/models/disabled` (`/models/disabled`), `/v1/routes/explain` (`/routes/explain`) | Read-only local diagnostics: health is passive scheduler state (`unknown` stays unknown), disabled models are DSH-internal only, and route explanations are limited to the caller's authorized candidates. None probes upstream. | Partial — `diagnostics.js`, `scheduler.js`, `directory.js`; no upstream account-level health evidence |
| Upstream `/admin/tasks/probe-models` | No equivalent background probe route. The separate owner-confirmed local `probe` action is active and may incur charges. | Partial — `console.js`, `hub.js`; not a read-only health check |
| Upstream `/egg/*`, `/relay-checkins*`, `/accounts*`, `/tasks*`, `/scheduler*` | No original account/session task/check-in system. Local `group-*`, channel/key CRUD are separate APIs. | Unsupported / excluded for account/session/reward paths |
| Upstream `/proxy/slots*`, `/nettools/*`, `/agents*`, `/updates*`, `/settings/reveal` | Not equivalent or available on the mobile gateway; no proxy credentials, system configuration reveal, or service updater. | Unsupported / excluded |

## Mobile management action index

Owner-only `rate-save` and `rate-remove` update local estimates, not provider billing.

Local actions observed in `console.js` and `hub.js`: `status`, `start`, `stop`, `port`, `client`, `add`, `key-add`, `key-toggle`, `key-remove`, `key-scope`, `remove`, `rotate`, `sync`, `select`, `routing`, `probe`, `toggle`, `rename`, `alias`, `group-save`, `group-toggle`, `group-remove`, `group-reset`, and `preferences`. The mobile panel also exposes owner-only management through `workbuddy-hub-mobile/manage`. Route-group access for named keys requires enabled key + explicit group membership + member model scope + optional channel scope; the internal DSH capability is distinct. Before each group retry, client/key/group/member/channel authorization is revalidated and the candidate's own stored credential is read. Do not use browser controls as a substitute for backend evidence. In particular, `probe` is an active upstream request and may be billable.

`preferences` persists seven local fields: `maxBodyBytes` (1–16 MiB; default 16 MiB), `bodyMemoryBudgetBytes` (0 off, or at least max body and at most 64 MiB), `firstByteTimeoutMs` (1–120 seconds; starts after stream response headers while waiting for first data), `aliasesEnabled`, `messagesEnabled`, `timeZone` (IANA, default UTC), and `retentionDays` (0–365; zero uses count cap only). Legacy four-field updates preserve omitted fields. HTTP headers/request deadlines are 10/30 seconds; upstream call hard deadline is 300 seconds. History caps at 500 request rows and 100 runtime events. `test/settings-roundtrip32.mjs` exercises real loopback console login/manage, persistence reload, legacy-field preservation, budget validation and explicitly empty model scopes.

### Routing strategies and retry contract

The scheduler supports five strategies: `primary` (first eligible candidate), `round_robin`, `least_busy` (in-flight count then last assigned), `weighted`, and `priority` (descending priority). Optional sticky routing overrides strategy for a live session key until TTL expiry. Candidate IDs come only from explicitly configured group members and owner-authorized channel/model state; empty authorization results are rejected. Concurrency is capped at four per group candidate. Circuit state is local/in-memory and passive: requests update healthy/degraded/cooldown state; no credential inspection or background probe is implied. Group configuration and key scopes persist; scheduling cursor, in-flight counters, sticky cache and circuit state reset on process restart.

Retries require a group with `maxRetries > 0`, an idempotent group route, and a transient result. Group configuration caps retries at three (thus at most four attempts). The only configurable HTTP retry statuses are 502/503/504; 4xx statuses can never be added. Transient network failures may also retry. Stream retries are allowed only for group requests and only before the first output byte is passed to the client (first-byte timeout/empty stream are also treated as pre-output failures). `Retry-After` is a minimum delay and is never truncated by the exponential-backoff cap; it must also fit the total request retry budget. Explicit cancellation, malformed/format errors and 4xx do not trigger cross-channel retry. A request that already emitted stream data is never replayed. Retrying another provider can still duplicate charges if the first provider processed the request before a pre-output failure; obtain consent and review both endpoints.

Upstream retry concepts are distinct: `wb_upstream_pool.urlopen` pools outbound connections per target/proxy/credential identity and retries one stale **reused** connection only when failure happens before request bytes/response bytes make replay unsafe. Its TLS-bridge-to-Python fallback is a pre-request transport fallback. Separately, upstream `wb_egg_pools` chooses provider API keys by primary/round-robin/least-busy, tracks in-flight/cooldown per key (429 uses bounded Retry-After cooldown, 401/402 fixed cooldowns), and the router's failover path retries other keys only when failover is enabled: HTTP 401/402/429 or network exceptions, up to its configured attempt count. These upstream mechanisms are not the mobile channel/group retry contract and must not be conflated.

### Upstream route families absent from mobile (pinned source inventory)

The following paths are handler branches confirmed in pinned `wb_proxy.py`, not just README claims. Sensitive areas are listed by category only; this document does not describe or implement account credential workflows.

| Pinned upstream routes | Mobile delta |
| --- | --- |
| GET `/panel/status`, `/console/state`, `/realm`, `/codearts/overview`, `/codearts/accounts`, `/v1/balance-summary`, `/nettools/dns`, `/nettools/tcp`, `/nettools/proxy`, `/egg/pools`, `/relay-checkins`, `/qoder/status`, `/local/usage`, `/usage/by-account`, `/usage/remaining`, `/activity/history`, `/tasks`, `/tasks/progress`, `/scheduler`, `/pricing`, `/settings`, `/updates`, `/updates/backups`, `/proxy/slots`, `/logs`, `/logs/export`, `/agents`, `/agents/model-selection`, `/agents/available` | Mobile provides distinct local `/models/health`, `/models/disabled`, `/usage`/`/v1/usage`, owner/internal-only `/logs`, `/logs/export`, `/activity/history`, and media handlers as indexed above. It does not provide original account activity, account balances, check-ins, proxy slots, provider/account usage ledgers, external-agent configuration or original service update functions. |
| POST `/panel/login`, `/panel/logout`, `/panel/password`, `/settings/save`, `/settings/device-token/reload`, `/settings/restriction/reset`, `/catalog/refresh`, `/models/test`, `/models/toggle`, `/pricing/refresh`, `/pricing/mapping`, `/agents/apply`, `/agents/restore`, `/admin/tasks/probe-models` | Mobile uses a DSH-owner-issued one-time web code and owner bridge, not dashboard password auth. Local probes require confirmation and may incur charges; no original control plane is cloned. |
| POST `/egg/save`, `/egg/test`, `/egg/smart-add`, `/egg/discover`, `/egg/detect-protocol`, `/egg/probe-models`; `/relay-checkins/*`; `/tasks/run`, `/tasks/night`, `/tasks/claim`, `/tasks/travel`, `/tasks/streak-bonus`, `/scheduler/trigger`, `/scheduler/toggle` | No WorkBuddy account pool import, third-party session use, automatic check-in/reward, or account task automation. These categories are intentionally excluded. |
| GET/POST `/accounts*`, `/codearts/accounts*`, `/proxy/slots*`, `/admin/*`, OAuth callback/login families | Sensitive account/OAuth/token/admin operations are excluded; no mobile counterpart. |

## Feature matrix

| Feature family in pinned upstream README | Mobile parity | Evidence / remaining limitation |
| --- | --- | --- |
| OpenAI / Responses / Anthropic-compatible gateway | Partial | Chat, responses, messages, Responses compact and Messages count_tokens are exposed; adapters are bounded and the latter two are native-only with protocol gates. A group may choose one compatible member for compact/count, but these calls do not retry or fall back. No complete original stack equivalence. Gemini is a mobile-specific limited adapter. |
| Channels and model catalog | Partial | Manual channels, selected models, aliases, protocol choice and optional fallback exist. Does not import original accounts or derive a live pool from WorkBuddy identities. |
| Multiple API keys / model permissions | Partial | Named local keys and model/group/channel scopes are implemented. Explicit empty model scope denies all; omitted legacy scope retains its compatibility default. Not upstream per-account/output/usage permissions. |
| Advanced gateway settings | Partial | Seven persisted local fields cover body limit/body-memory budget, post-header first-stream-byte deadline, aliases/Messages toggles, IANA timezone and retention. Legacy `group.budget` (`maxRequests`/`maxTokens`) may be persisted after validation but has no runtime enforcement and no UI control; it is not a supported quota/rate-limit feature. No upstream account/environment settings are reproduced. |
| Resilience / pools / automatic failover | Partial | Five group strategies, scoped candidate access, local circuit state and bounded pre-output transient retries are integrated. Only HTTP 502/503/504 may be configured for retry; 4xx are never allowed. Stream retries are group-only and pre-first-byte; `Retry-After` is a minimum wait subject to the total retry budget. Upstream has distinct account/API-key pool modes and failover; no account pool is imported. Device/provider behavior remains unverified. |
| Usage and request analytics | Partial | Bounded redacted local `/usage`, `/v1/usage` and documented subpaths; named keys see only their own retained data. Up to 500 recent rows and 100 events; CSV exports matching retained rows. The Usage page lets the owner persist manually entered input/output prices per canonical model and currency; estimates use at most 500 retained local token rows, keep currencies separate, and mark unmatched/no-price rows `unknown`. This is not dynamic pricing sync, provider pricing, a bill, balance, or account ledger. |
| Local logs and activity diagnostics | Partial | Owner/internal-only `/logs`, `/logs/export`, `/activity/history` expose bounded redacted request summaries/runtime events only; never full raw logs or upstream/account activity. |
| Client setup snippets | Partial | Copy-only static Python/curl/Node/Codex CLI/experimental Claude Code templates with placeholder keys. They do not write client files, store credentials, or send requests; Claude requires Messages and an enabled Anthropic-compatible channel. Their connection-page estimate is transient user-entered math and is separate from Usage-page persisted rates. |
| Media | Partial | Scoped local media model/task lists plus opt-in image generation/edit and local-ID video submit/status/content/cancel; media requires eligible channel and named-key scopes. Size/concurrency bounds apply; upstream compatibility and device/provider behavior are unverified. |
| Passive diagnostics and route explanation | Partial | `/models/health` reports local passive scheduler state only; `/models/disabled` is DSH-internal only; `/routes/explain` reports only authorized local candidates and never probes upstream. |
| Account OAuth/import/export, cookies/session discovery | Unsupported / excluded | Never read or migrate real account material. |
| Account balances, tiers, health and quota-backed scheduling | Unsupported | No real account-level source in mobile; channel-local state is not a proxy for these facts. |
| Automated check-in, rewards, refresh-token renewal | Unsupported / excluded | Not implemented; no access to third-party sessions or reward endpoints. |
| Proxy slots, device identity/fingerprint changes, cross-boundary probes | Unsupported / excluded | Excluded for security and authorization reasons. |
| Original service updater, deployment packaging and LAN/public server behavior | Unsupported | Mobile listener is local loopback; upstream deployment docs do not describe mobile behavior. |

## Pinned docs versus mobile policy

The pinned README describes a default port 8788, `WB_DEPLOY_MODE=lan` default, LAN/public deployment modes, dashboard password, multiple WorkBuddy/CodeArts/account integrations, and environment-variable configuration. Mobile instead documents loopback-only default port 8789 (user-configurable while stopped), DSH owner-issued one-time web codes, separate browser session and named gateway client keys, local channel credentials, and explicit confirmation for potentially billable probes/fallback/media. These differences supersede copied upstream operational examples; never tell a mobile user to use the upstream default credentials or deployment instructions.

## Verification boundary

This matrix is intentionally conservative. Source presence and local automated tests can establish local code paths, not successful DSH mounting, browser visual behavior, provider credentials, billing, account state, or external service compatibility. Mark those **unverified** until separately tested with authorized test fixtures. No live account API, actual user credential, unauthorized service, quota/paywall bypass, or cross-boundary probe is part of this work.

---

## 中文操作索引与摘要

控制台入口：**聚合渠道 → 路由组与故障策略 → 新建路由组**；Key 创建和精确模型/组/渠道授权入口：**设置 → 管理网关 Key**。高级设置管理七个本机字段，不是上游账户设置；遗留 `group.budget` 虽可保存但没有 runtime enforcement，也没有 UI 控件，不属于支持的配额功能。`GET /usage`、`/v1/usage` 及 recent/analytics/timeseries/perf 子路径提供按启用命名 Key 限定的本机统计，不是上游账单。Usage 页 owner 可保存规范模型的人工输入/输出费率与币种；估算只看最多 500 条本地 retained token rows，多币种分开，未匹配模型/无价格为 unknown，不做动态 pricing sync，也不是账单或余额。连接页费率估算则是瞬时手填计算，不持久化。`/logs`、`/logs/export`、`/activity/history` 仅 owner/internal 可读，返回有界脱敏本机摘要/事件，不是完整原始日志或账户活动。`/v1/routes/explain` 提供授权范围内的只读路由解释；`/v1/models/health` 只显示被动本机调度状态；`/v1/models/disabled` 仅 DSH 内部可读，以上均不探测上游。`/v1/responses/compact` 仅 `openai`/`responses` 兼容成员，`/v1/messages/count_tokens` 仅 `anthropic` 兼容成员；组请求可选一个兼容成员，但不重试、不 fallback。媒体包括受限的图片生成/编辑、`/v1/images/models` 与 `/v1/media/models` 本机目录、按命名 Key 隔离的 `/v1/media/tasks`、本机 ID 视频提交/状态/内容/取消；取消仅在上游确认后落账。连接页的 Codex/Claude 模板只可复制、不写入配置；Claude 为实验性，需 Messages 与 Anthropic 渠道。费率估算不是账单/余额/同步。

## 中文差异摘要

对照固定上游提交 `b66260c34e35c4c2c81104481b2d78d7d32a96ad`，不跟随未固定的 main。移动版并非上游完整复刻：文本 API、渠道/模型管理、命名 Key、按 Key 限定的 `/usage` 与 `/v1/usage` 本机统计、owner/internal 限定的脱敏 `/logs` 与 `/activity/history`、媒体列表/任务和受限媒体操作，以及 `/models/health`、内部 `/models/disabled`、授权 `/routes/explain` 本地诊断均属于部分对齐，不是账号账本、完整原始日志或上游探测。Usage 页费率是 owner 手工保存、按最多 500 条 retained token rows 的本地估算；多币种分开，未匹配/无价格为 unknown，不是动态 pricing sync、账单或余额。连接页估算仅瞬时手填；Codex/Claude 仅静态复制模板。遗留 `group.budget` 会被保存但未执行且无 UI 控件，不列为支持。路由重试仅能配置 502/503/504，不能加入 4xx；流式只限组内首字节前，遵守 `Retry-After`；compact/count 在组内只选一个兼容成员而不重试。OAuth 账号池、Cookie/会话处理、账号级余额/额度/健康、自动签到奖励、代理槽及原服务更新器不支持或明确排除。界面存在不能证明后端能力；本地源码/测试也不能证明真实 provider 或目标设备验证。

上游 README 的 8788、LAN/public 部署、dashboard 密码等说明不能套用到移动版。移动版 loopback 默认 8789，登录码由 DSH owner 面板签发，网页登录会话、客户端 API Key、DSH 模型能力彼此分离。模型探测、媒体和备用渠道请求可能计费；主动请求不得称为只读健康检查。所有账号凭据抓取、会话/令牌滥用、未授权服务访问、绕限/绕付费和跨边界探测均排除。
