# AI Agent Playbook (`edge-foundation`)

Tài liệu hướng dẫn thực chiến dành cho **mọi AI coding agent** (Antigravity, Claude Code, Codex, Cursor, GitHub Copilot) làm việc trong `edge-foundation`. Đọc cùng [AGENTS.md](../AGENTS.md), [five-gate-protocol.md](../.agents/rules/five-gate-protocol.md), và [cloudflare-portability.md](../.agents/rules/cloudflare-portability.md).

---

## 1. Decision Tree — "Code mới đặt ở đâu?"

| Nhu cầu / Task | Đặt tại | Không được đặt tại |
| --- | --- | --- |
| Interface/port mới (`KvPort`, `BlobPort`, `AiPort`, `EventEnvelope`, ...) | `packages/platform-ports/src/` | Trực tiếp trong `apps/edge-gateway` hoặc `adapters-*` |
| Crypto, HMAC, constant-time compare, CSP, PII redaction, rate limiter | `packages/security/src/` (pure Web Crypto) | Không dùng `node:crypto` hay `Math.random()` |
| Binding Cloudflare (`KVNamespace`, `R2Bucket`, `Queue`, `Ai`, `Hyperdrive`) | `packages/adapters-cloudflare/src/` & `apps/edge-gateway/src/entry.cloudflare.ts` | Bất kỳ file nào khác (chặn bởi `pnpm test:arch`) |
| Escape-hatch tương đương (Redis/Valkey, S3/RustFS, Webhook/NATS, OpenAI/Ollama) | `packages/adapters-node/src/` & `apps/edge-gateway/src/entry.node.ts` | Hardcode trong route Hono |
| Middleware/route Edge portable (Web Standards `Request`/`Response`) | `apps/edge-gateway/src/app.ts` | Không import `cloudflare:*` hoặc `node:*` |
| Nghiệp vụ domain mới (API, DB query, outbox event) | `services/api/src/modules/<slug>/` | Không import chéo `crate::modules::<other>` |
| Migration PostgreSQL | `services/migrations/NNNN_<slug>.sql` (số prefix duy nhất) | Không sửa migration cũ đã chạy |
| UI primitive dùng chung (Svelte 5) | `apps/web/src/lib/ui/` + export tại `index.ts` | Không copy-paste raw control vào feature |
| Màn hình tính năng mới | `apps/web/src/lib/features/<slug>/<Pascal>Workspace.svelte` | Import từ `#lib/ui/index.js` hoặc `../../ui/index.js` |
| Hạ tầng Cloudflare / Escape-Hatch | `infra/cloudflare/`, `infra/docker/`, `infra/postgres/`, `infra/traefik/` | Không mở host port DB trong `docker-compose.exit.yml` |

---

## 2. Năm Playbook Chuẩn (Step-by-Step)

### Playbook A — Thêm Vertical Slice nghiệp vụ mới (End-to-End)
1. **Scaffold:**
   ```bash
   pnpm slice:new -- <slug> --label "<Label>" --dry-run
   pnpm slice:new -- <slug> --label "<Label>"
   ```
2. **Migration SQL (`services/migrations/NNNN_<slug>_slice.sql`):**
   - Đảm bảo có `tenant_id uuid NOT NULL`, `ENABLE ROW LEVEL SECURITY`, `FORCE ROW LEVEL SECURITY`, và policy `tenant_isolation_policy`.
   - Nếu cần phát event bất đồng bộ, dùng `enqueue_outbox_event(&mut tx, ...)` trong cùng transaction.
3. **Rust Axum Domain Module (`services/api/src/modules/<slug>/`):**
   - Export `pub mod <slug>;` trong `services/api/src/modules/mod.rs`.
   - Merge `.merge(modules::<slug>::routes::router())` vào `protected` router trong `services/api/src/lib.rs` (tự động thừa hưởng middleware `verify_gateway_trust`).
   - Dùng cú pháp route **Axum 0.8** (`/items/{id}`, **không** dùng `/:id`).
   - Mọi query DB bảng tenant phải mở qua `begin_tenant_tx(pool, auth.tenant_id)`.
   - Gọi `auth.require_permission("<slug>:read" | "<slug>:write")?` và `auth.require_tenant(record.tenant_id)?` (chống BFLA/BOLA).
   - **Không** dùng `sqlx::query!`, `.unwrap()`, `.expect()`, `dbg!`, `todo!`, `unimplemented!`.
   - Viết test liên-tenant (Tenant B đọc record Tenant A phải trả `404`) trong `services/api/tests/`.
4. **Edge Gateway:**
   - Route `/api/v1/domain/<slug>*` tự động được ký HMAC-SHA256 và chuyển tiếp qua `ports.upstream.forward` — **không** cần thêm proxy route mới.
5. **Frontend (`apps/web/src/lib/features/<slug>/<Pascal>Workspace.svelte`):**
   - Dùng Svelte 5 runes (`$state`, `$props`, `Snippet`, `{@render}`).
   - Bắt buộc import shared primitives từ `#lib/ui/index.js` hoặc `../../ui/index.js`.
6. **Verify:** Chạy `pnpm test && pnpm run build:web:cf && pnpm run build:web:node`.

### Playbook B — Thêm Capability Hạ tầng mới (Cặp Cloudflare + Escape-Hatch)
1. Khai báo interface trung lập vendor trong `packages/platform-ports/src/index.ts` và gắn vào `RuntimePorts`.
2. Cài đặt adapter Cloudflare trong `packages/adapters-cloudflare/src/index.ts` (dùng binding trực tiếp, **không** gọi Cloudflare REST API, **không** destructure `ctx`).
3. Cập nhật `apps/edge-gateway/wrangler.jsonc` (comment/binding) và `infra/cloudflare/setup-cf.sh`.
4. Cài đặt adapter Escape-Hatch tương đương trong `packages/adapters-node/src/index.ts` (kèm bản InMemory cho dev/test zero-dependency).
5. Khai báo env var trong `.env.example`, `infra/docker/docker-compose.exit.yml`, và cập nhật bước chuyển đổi trong `docs/EXIT_CLOUDFLARE_RUNBOOK.md`.
6. Viết unit test cho cả hai adapter (`adapters-cloudflare.test.ts` và `adapters-node.test.ts`).

### Playbook C — Thêm Tính năng AI mới (Single AI Gateway)
1. Đăng ký `AiUseCaseDescriptor` (`id`, `module`, `description`, `maxTokens`, `redactPii: true`) trong `DEFAULT_AI_USE_CASES` hoặc qua `registry.register(...)`.
2. Mọi lệnh inference đi **duy nhất** qua `POST /api/v1/ai/complete` (`ports.ai.complete`).
3. **Không** bao giờ gọi `api.openai.com`, `api.anthropic.com`, `11434/api`, hay SDK LLM trực tiếp từ `services/api/src/modules/*` hoặc route khác.
4. Giữ `redactPii: true` trừ khi có yêu cầu rõ ràng; đảm bảo event audit `ai.completion.recorded` chạy qua `ports.runtime.waitUntil(...)`.

### Playbook D — Sửa đổi Auth / HMAC Trust giữa Edge Gateway ↔ Rust Domain
1. Giữ **canonical string khớp byte-for-byte** giữa:
   - `packages/security/src/index.ts` (`buildCanonicalGatewayString`)
   - `services/crates/foundation-crypto/src/lib.rs` (`build_canonical_gateway_string`)
   ```text
   {METHOD_UPPER}\n{PATH_AND_QUERY}\n{BODY_SHA256_LOWER_HEX}\n{TIMESTAMP}\n{NONCE}\n{TENANT_ID}\n{SUBJECT}\n{SORTED_DEDUPED_PERMISSIONS_CSV}
   ```
2. Cập nhật cùng một test vector cố định ở cả hai bộ unit test (`security.test.ts` và `foundation-crypto`).
3. Giữ fail-closed trên Rust (`verify_gateway_trust` từ chối `401` khi thiếu `GATEWAY_HMAC_SECRET` trừ khi bật rõ `ALLOW_INSECURE_DEV_BYPASS=true`).
4. Bắt buộc chạy **live E2E smoke test** giữa `edge-gateway` (`:18787`) và `foundation-api` (`:18080`).

### Playbook E — Thêm UI Primitive hoặc Màn hình SvelteKit
1. Thêm component tại `apps/web/src/lib/ui/<Name>.svelte` dùng Svelte 5 (`$props()`, `Snippet`, `{@render}`) + Tailwind v4 tokens (`src/app.css`).
2. Export component và types tại `apps/web/src/lib/ui/index.ts`.
3. Thêm unit test trong `apps/web/tests/primitives.test.ts`.
4. Kiểm tra cả hai bản build: `pnpm run build:web:cf` và `pnpm run build:web:node`.

---

## 3. Hard "NEVER DO" Table (Cưỡng chế bởi Guardrails)

| Cấm làm (Anti-pattern) | Bị chặn bởi | Cách làm đúng |
| --- | --- | --- |
| Import `cloudflare:*`, `KVNamespace`, `R2Bucket`, `Hyperdrive`, `MessageBatch` ngoài adapter | `test:arch` | Dùng port từ `@edge-foundation/platform-ports` |
| Import chéo giữa `services/api/src/modules/*` | `test:arch` | Dùng traits trong `services/api/src/ports/` hoặc outbox event |
| Gọi trực tiếp OpenAI / Anthropic / Ollama / Workers AI trong domain slice | `test:arch` | Đăng ký use case & gọi qua `AiPort` / `/api/v1/ai/complete` |
| Tạo `wrangler.toml`, thiếu `nodejs_compat` / `observability.enabled: true`, nhét secret vào `vars` | `test:arch` | Dùng `wrangler.jsonc` + `wrangler secret put` |
| Hand-roll `*Workspace.svelte` không dùng UI primitives | `test:arch` | Import từ `#lib/ui/index.js` hoặc `../../ui/index.js` |
| Trùng số prefix migration SQL (`0002_*.sql`) | `test:arch` | Dùng `pnpm slice:new` hoặc tăng số tuần tự 4 chữ số |
| Dùng `Math.random()` cho token/nonce/ID bảo mật | `test:sec` | Dùng `crypto.getRandomValues()` / `generateSecureToken()` |
| Dùng `ctx.passThroughOnException()` | `test:sec` | Xử lý `try/catch` / `app.onError` trả JSON có cấu trúc |
| Dùng `unsafe` Rust, `CorsLayer::permissive()`, `sqlx::query(format!(...))` | `test:sec` + `cargo clippy` | Giữ `unsafe_code = "forbid"`, query parameterized |
| Dockerfile chạy `root` hoặc thiếu `HEALTHCHECK` | `test:sec` | Thêm `USER` non-root + `HEALTHCHECK` |
| Publish port `5432`, `6379`, `4222`, `9000` trong `docker-compose.exit.yml` | `test:sec` | Đặt DB trong mạng `internal: true` (`data-net`) |

---

## 4. Toolchain Quirks & Pitfalls đã gặp thực tế

1. **Rust `1.83.0` MSRV:** `services/Cargo.lock` đã pin các crate transitive tránh `edition2024` (`home 0.5.11`, `base64ct 1.7.3`, `indexmap 2.13.1`, `hashbrown 0.16.1`, `icu_* 2.0.x`, `writeable 0.6.1`, `hyper-util 0.1.20`). Không chạy `cargo update` hàng loạt khi môi trường còn `rustc 1.83`.
2. **SQLx offline build:** Không bật feature `macros` / `sqlx::query!` để `cargo clippy` và `cargo test` chạy sạch không cần Postgres sống.
3. **Axum `0.8.9`:** Dùng cú pháp path param `/{id}` (không dùng `/:id`).
4. **Hono trên Node.js:** `c.executionCtx` ném exception ngoài Cloudflare Workers — luôn bọc `try/catch` như trong `apps/edge-gateway/src/app.ts`.
5. **SvelteKit `3.x` + `@cloudflare/vite-plugin` `v2`:**
   - Adapter cấu hình trong `apps/web/vite.config.ts` (không dùng `svelte.config.js`).
   - Alias nội bộ dùng `#lib/*` (khai báo trong `apps/web/package.json` `imports`), không dùng `$lib/*`.
   - Cloudflare adapter dùng `apps/web/cloudflare.config.ts` (object thuần không import type phantom `@cloudflare/vite-plugin`).
   - Thư mục `.cloudflare/` sinh ra sau khi build đã được ignore trong `.gitignore` và guardrail scripts.
6. **TypeScript `6` + Web Crypto / `fetch`:** Copy `Uint8Array` sang buffer backed bởi `ArrayBuffer` (hoặc dùng `ArrayBuffer`) khi truyền vào `crypto.subtle.digest` / `importKey` / `Request` body để tránh lỗi `Uint8Array<ArrayBufferLike>`.
7. **Cloudflare Runtime Gotchas:**
   - Không destructure `ctx` (`waitUntil: (p) => ctx.waitUntil(p)`).
   - Cloudflare KV ép `expirationTtl` tối thiểu `60` giây.
   - Cloudflare Queues luôn gửi `{ contentType: "json" }` để giữ portability.
   - `ExportedHandler<Env, QueueBody>` cần type param thứ 2 để khớp `MessageBatch<EventEnvelope<unknown>>`.
   - Không lưu request state ở biến mutable module-scope.

---

## 5. Definition of Done (Checklist trước khi trả kết quả)

- [ ] Đọc code gốc xác nhận tên env var, header, route, binding (Gate 1 — zero memory).
- [ ] Code nằm đúng tầng theo Decision Tree; không rò rỉ vendor lock-in.
- [ ] Có unit test cho hành vi mới + regression case (BOLA/tenant/PII/TTL nếu liên quan).
- [ ] Đã chạy và pass:
  ```bash
  pnpm test
  pnpm run build:web:cf
  pnpm run build:web:node
  ```
- [ ] Nếu sửa Auth / HMAC / Proxy / Compose: đã chạy live E2E smoke test TS Gateway ↔ Rust Axum.
- [ ] Nếu thêm env var / capability mới: đã cập nhật `.env.example`, `docs/EXIT_CLOUDFLARE_RUNBOOK.md`.
- [ ] Ghi rõ file đã đổi, lệnh đã verify và kết quả thực tế.

---

## 6. Prompt mẫu để giao việc cho AI Agent

```text
Read AGENTS.md and docs/AI_AGENT_PLAYBOOK.md first.
Task: <mô tả tính năng / bugfix ngắn gọn>.
Constraints:
- Stay Cloudflare-first + Exit-ready (use @edge-foundation/platform-ports; ship both CF & Node adapters if adding infra).
- Zero cross-module imports in services/api/src/modules/*.
- Route any AI call through Single AI Gateway (/api/v1/ai/complete).
- Use #lib/ui/index.js primitives for Svelte 5 UI.
- Verify with `pnpm test` and `pnpm run build:web:cf && pnpm run build:web:node` (plus live E2E smoke if touching HMAC/proxy/auth).
```
