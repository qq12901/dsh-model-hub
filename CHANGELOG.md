# Changelog

## 1.0.0

- DSH Model Hub starts its own version series at 1.0.0. The previous package was 3.3.1; existing channels, keys and model selections keep their storage identifiers.
- Set the minimum DSH version to `>=0.2.0-rc.1` with no upper bound. The gateway now reports the package version at `/health`.
- Rewrote the setup guide with a worked example for connecting another app on the same device.

## Previous numbering

### 3.3.1

- Renamed the package and DSH-facing identity to `dsh-model-hub` / DSH Model Hub; this is a local multi-provider API gateway, not a WorkBuddy built-in model connector.
- Preserved the existing model-provider route ID, configuration and credential storage keys, and owner bridge URL so saved DSH model selections and prior local settings remain compatible.
- Updated localized plugin metadata, Settings labels, console branding, health service name, documentation, and release tests for the new identity.

## 3.3.0

- Documented owner/internal-only local `/logs`, `/logs/export`, and `/activity/history` with bounded redacted summaries/runtime events; these are not full raw logs, account activity, billing, or balance endpoints and do not probe upstream.
- Documented copy-only Codex CLI and experimental Claude Code snippets, user-entered local cost estimates, and the known limitation that legacy `group.budget` may persist but has no runtime enforcement or UI control.
- Documented the owner-only Usage-page rate editor: canonical-model input/output prices and three-letter currencies are persisted locally; estimates use at most 500 retained token rows, keep currencies separate, and mark unmatched/no-price rows as unknown. This is distinct from the connection page's transient hand-entered estimate and is not dynamic pricing sync, a bill, or a balance.

## 3.2.0

- Added a route-by-route parity ledger pinned to upstream commit `b66260c34e35c4c2c81104481b2d78d7d32a96ad`; static source snapshots are size/Git-blob checked and documented in `wb32-reference/SOURCES.md`. The ledger distinguishes local mock evidence from unverified provider/device behavior and lists intentionally unsupported account/session features.
- Added five explicit route-group strategies (primary, round-robin, least-busy, weighted, priority), sticky sessions, bounded concurrency, multi-layer group/model/channel key authorization, passive circuit state, and controlled retries. Retries are bounded to configured transient failures and pre-output streaming; terminal auth/quota/permission/not-found/rate-limit statuses do not switch, and streams are never replayed after output.
- Expanded protocol adaptation for bounded tool-call histories and system instructions across Responses, Anthropic, and Gemini; supported inline images are bounded base64 data URIs only, never arbitrary URL fetches. Added normalized protocol failure outcomes and preserved Retry-After metadata. Non-OpenAI streaming adapters normalize text and function-call deltas; unsupported content fails explicitly.
- Added guarded media operations for selected models on explicitly enabled OpenAI-compatible channels: image generation/edit, local media-model and video-task listing, and video status/content/cancel routes. Image edits accept bounded multipart image/mask input; task IDs are local and key-scoped, upstream identifiers are not returned, and cancellation changes local state only after explicit upstream confirmation. Media can incur charges; arbitrary URLs, paths, and external task IDs are not accepted.
- Extended read-only usage, request/event diagnostics, and CSV export: request history is bounded to 500 redacted rows and event history is bounded; exports include all matching retained rows (not just the current page) and omit prompt/key/raw-error content. Passive health/circuit state reflects observed local requests and is not an active probe or a claim that an untested upstream is healthy.
- Added offline upgrade regression tests for additive no-groups migration, repeat restart stability, model-selection preservation, and stale alias/route cleanup on a mock catalog refresh. Final reported local route acceptance includes failover/status and stream replay boundaries; no real provider or user account was used.
- Added a seven-field local advanced settings panel: body limit (1–16 MiB), optional request-body memory budget, post-response-header first-stream-byte deadline, alias and Messages endpoint toggles, IANA statistics timezone, and bounded history retention. Legacy four-field preference updates preserve omitted new fields.
- Added native-only `POST /v1/messages/count_tokens` (Anthropic channels only) and `POST /v1/responses/compact` (OpenAI or Responses channels). A request may select one compatible, authorized member within an explicitly named route group; these auxiliary operations do not retry, cross-channel fallback, or translate to another protocol.
- Clarified named API Key scope behavior: a newly created key with omitted model scope retains the legacy all-published-model behavior; an explicitly saved empty model scope denies all model access. Added loopback console login/manage round-trip and reload coverage for seven preferences, old-field preservation, invalid budgets, and explicit-empty scope.
- Added localized client setup templates and local-only user-entered cost estimation. No keys are stored by the estimator and missing rates are unknown, not free.
- Added owner/internal-only local `/logs`, `/logs/export`, and `/activity/history` diagnostics. Responses are bounded and redacted request summaries/runtime events, not full raw logs; prompts, headers, credentials, URLs, raw upstream errors, account activity, billing, and balances are excluded, and no upstream probe is performed.
- Added copy-only Codex CLI and explicitly experimental Claude Code environment snippets. They contain placeholder keys only, do not write client files, store credentials, or send requests; Claude requires the Messages setting and an enabled Anthropic-compatible channel. The local cost estimate remains user-entered math only, not provider pricing, a bill, balance, or synchronization.
- Documented a known limitation: legacy route-group `group.budget` (`maxRequests`/`maxTokens`) may be validated and persisted but has no runtime enforcement and no UI control, so it is not a supported quota or rate-limit feature.
- Updated mobile instructions with exact console routes, request/timeout/history limits, retry/charge behavior, native endpoint requirements, and removed fixed test-count claims.
- Added the fixed-revision static source index and Git blob SHA-1/size checks under `wb32-reference/` for maintainers. Reference Python files are data only and are excluded from the install package.
- Updated package metadata and bilingual usage guidance for 3.2.0. Package files explicitly include `PARITY.md`, `ACCEPTANCE.md`, runtime modules/assets/locales, and tests while excluding `wb32-reference/` static comparison material.
- Offline test scope includes legacy 3.1 protocol/media/control/routes/metrics/tool compatibility, 3.2 protocol-conversion and stream fixtures, multipart/media and scoped-task loopback tests, route retry/auth/streaming HTTP matrices, preference and upgrade persistence tests, and console/asset boundary checks. These are local fake-provider/loopback tests only; no real upstream, real credential, or target-device/browser visual acceptance is implied.

## 3.1.0

- Added channel protocol selection for limited OpenAI, Responses, Anthropic, and Gemini-compatible paths. Native passthrough requires upstream support; adapters accept only bounded text features and do not convert tool-call history across protocols.
- Added explicit, opt-in channel fallback. It is disabled by default and attempts a configured fallback only after primary upstream HTTP 502, 503, or 504 responses when the fallback can serve the same selected model. A primary may have processed the request before returning an error, so fallback can duplicate charges.
- Added user-confirmed active catalog/model probes. Model probes send a real inference request and may incur charges; this is distinct from passive local status/catalog timestamps.
- Added opt-in media routes for eligible OpenAI-protocol channels and model-scoped named client keys. Media requests are bounded and may incur additional upstream charges.
- Expanded request statistics, grouping, filtering, pagination, and current-page CSV export. Recent request history is bounded to at most 500 redacted rows; CSV does not export the full history.
- Updated bilingual usage and security guidance. Provider templates only prefill form values; they do not validate or authorize a provider.

This changelog describes source changes and intended behavior. It does not claim real-provider validation, deployment on a target device, or browser visual acceptance. Third-party account OAuth, automatic check-ins, and the complete original service/UI remain unsupported.
