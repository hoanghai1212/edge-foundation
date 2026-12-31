# AI Agent Playbook (`edge-foundation`)

Practical execution guide for **any AI coding agent** (Antigravity, Claude Code, Codex, Cursor, GitHub Copilot) working in `edge-foundation`. Read alongside [AGENTS.md](../AGENTS.md), [five-gate-protocol.md](../.agents/rules/five-gate-protocol.md), and [cloudflare-portability.md](../.agents/rules/cloudflare-portability.md).

---

## 1. Decision Tree — "Where Does This Code Go?"

| Task / Need | Place it in | Do NOT place it in |
| --- | --- | --- |
| New vendor-neutral port (`KvPort`, `BlobPort`, `AiPort`, `EventEnvelope`, ...) | `packages/platform-ports/src/` | Directly inside `apps/edge-gateway` or `adapters-*` |
| Crypto, HMAC, constant-time compare, CSP, PII redaction, rate limiter | `packages/security/src/` (pure Web Crypto) | Do not use `node:crypto` or `Math.random()` |
| Cloudflare bindings (`KVNamespace`, `R2Bucket`, `Queue`, `Ai`, `Hyperdrive`) | `packages/adapters-cloudflare/src/` & `apps/edge-gateway/src/entry.cloudflare.ts` | Anywhere else (blocked by `pnpm test:arch`) |
| Escape-hatch equivalents (Valkey/Redis, S3/RustFS, Webhook/NATS, OpenAI/Ollama) | `packages/adapters-node/src/` & `apps/edge-gateway/src/entry.node.ts` | Hardcoded inside Hono routes |
| Portable Edge middleware/routes (Web Standards `Request`/`Response`) | `apps/edge-gateway/src/app.ts` | No `cloudflare:*` or `node:*` imports |
| New domain business logic (API, DB queries, outbox events) | `services/api/src/modules/<slug>/` | No cross-imports `crate::modules::<other>` |
| PostgreSQL migration | `services/migrations/NNNN_<slug>.sql` (unique numeric prefix) | Do not edit already-applied migrations |
| Shared UI primitive (Svelte 5) | `apps/web/src/lib/ui/` + export in `index.ts` | Do not copy-paste raw controls into features |
| New feature screen | `apps/web/src/lib/features/<slug>/<Pascal>Workspace.svelte` | Import from `#lib/ui/index.js` or `../../ui/index.js` |
| Cloudflare / Escape-Hatch infrastructure | `infra/cloudflare/`, `infra/docker/`, `infra/postgres/`, `infra/traefik/` | No host DB ports in `docker-compose.exit.yml` |

---

## 2. Five Standard Playbooks (Step-by-Step)

### Playbook A — Add a New Vertical Slice End-to-End
1. **Scaffold:**
   ```bash
   pnpm slice:new -- <slug> --label "<Label>" --dry-run
   pnpm slice:new -- <slug> --label "<Label>"
   ```
2. **SQL Migration (`services/migrations/NNNN_<slug>_slice.sql`):**
   - Include `tenant_id uuid NOT NULL`, `ENABLE ROW LEVEL SECURITY`, `FORCE ROW LEVEL SECURITY`, and `tenant_isolation_policy`.
   - For async side effects, call `enqueue_outbox_event(&mut tx, ...)` inside the same transaction.
3. **Rust Axum Domain Module (`services/api/src/modules/<slug>/`):**
   - Export `pub mod <slug>;` in `services/api/src/modules/mod.rs`.
   - Merge `.merge(modules::<slug>::routes::router())` into the `protected` router in `services/api/src/lib.rs` (inherits `verify_gateway_trust` automatically).
   - Use **Axum 0.8** path syntax (`/items/{id}`, **not** `/:id`).
   - Open every tenant DB query with `begin_tenant_tx(pool, auth.tenant_id)`.
   - Enforce `auth.require_permission("<slug>:read" | "<slug>:write")?` and `auth.require_tenant(record.tenant_id)?` (prevents BFLA/BOLA).
   - **Never** use `sqlx::query!`, `.unwrap()`, `.expect()`, `dbg!`, `todo!`, or `unimplemented!`.
   - Add cross-tenant tests (Tenant B reading Tenant A's record MUST return `404`) in `services/api/tests/`.
4. **Edge Gateway:**
   - `/api/v1/domain/<slug>*` is automatically HMAC-SHA256 signed and forwarded via `ports.upstream.forward` — no extra proxy route needed.
5. **Frontend (`apps/web/src/lib/features/<slug>/<Pascal>Workspace.svelte`):**
   - Use Svelte 5 runes (`$state`, `$props`, `Snippet`, `{@render}`).
   - Always import shared primitives from `#lib/ui/index.js` or `../../ui/index.js`.
6. **Verify:** Run `pnpm test && pnpm run build:web:cf && pnpm run build:web:node`.

### Playbook B — Add a New Infrastructure Capability (Cloudflare + Escape-Hatch Pair)
1. Add a vendor-neutral interface in `packages/platform-ports/src/index.ts` and attach it to `RuntimePorts`.
2. Implement the Cloudflare adapter in `packages/adapters-cloudflare/src/index.ts` (use direct bindings, **never** the Cloudflare REST API, **never** destructure `ctx`).
3. Update `apps/edge-gateway/wrangler.jsonc` (binding/comment) and `infra/cloudflare/setup-cf.sh`.
4. Implement the matching Escape-Hatch adapter in `packages/adapters-node/src/index.ts` (plus an `InMemory*` version for zero-dependency dev/test).
5. Document env vars in `.env.example`, `infra/docker/docker-compose.exit.yml`, and cutover steps in `docs/EXIT_CLOUDFLARE_RUNBOOK.md`.
6. Add unit tests for both adapters (`adapters-cloudflare.test.ts` and `adapters-node.test.ts`).

### Playbook C — Add a New AI Feature (Single AI Gateway)
1. Register an `AiUseCaseDescriptor` (`id`, `module`, `description`, `maxTokens`, `redactPii: true`) in `DEFAULT_AI_USE_CASES` or via `registry.register(...)`.
2. Route **all** inference exclusively through `POST /api/v1/ai/complete` (`ports.ai.complete`).
3. **Never** call `api.openai.com`, `api.anthropic.com`, `11434/api`, or LLM SDKs directly from `services/api/src/modules/*` or non-AI routes.
4. Keep `redactPii: true` unless explicitly opted out; emit `ai.completion.recorded` asynchronously via `ports.runtime.waitUntil(...)`.

### Playbook D — Modify Edge Gateway ↔ Rust Domain Auth / HMAC Trust
1. Keep the **canonical string byte-for-byte identical** between:
   - `packages/security/src/index.ts` (`buildCanonicalGatewayString`)
   - `services/crates/foundation-crypto/src/lib.rs` (`build_canonical_gateway_string`)
   ```text
   {METHOD_UPPER}\n{PATH_AND_QUERY}\n{BODY_SHA256_LOWER_HEX}\n{TIMESTAMP}\n{NONCE}\n{TENANT_ID}\n{SUBJECT}\n{SORTED_DEDUPED_PERMISSIONS_CSV}
   ```
2. Update the shared fixed test vector in both `security.test.ts` and `foundation-crypto`.
3. Keep fail-closed behavior in Rust (`verify_gateway_trust` returns `401` when `GATEWAY_HMAC_SECRET` is unset unless `ALLOW_INSECURE_DEV_BYPASS=true` is explicitly enabled for local dev).
4. Run a **live E2E smoke test** between `edge-gateway` (`:18787`) and `foundation-api` (`:18080`).

### Playbook E — Add UI Primitives or SvelteKit Screens
1. If `ui-ux-pro-max` skill is installed, generate/check the design system, contrast, spacing, typography, and pre-delivery checklist first, and map tokens into `apps/web/src/app.css`.
2. Create `apps/web/src/lib/ui/<Name>.svelte` with Svelte 5 (`$props()`, `Snippet`, `{@render}`) and Tailwind v4 tokens (`src/app.css`). For dropdowns, always use `<Select options={...} />` from `#lib/ui/index.js` (accessible custom listbox — avoids OS-native gray popups across browsers).
3. Export the component and types from `apps/web/src/lib/ui/index.ts`.
4. Add unit tests in `apps/web/tests/primitives.test.ts`.
5. Verify both builds: `pnpm run build:web:cf` and `pnpm run build:web:node`.

---

## 3. Language & Localization Policy (`UI_LANGUAGE` & `DOCS_AND_TOOLS_LANGUAGE`)

When bootstrapping a project from this template, users can select separate languages for end-user UI and developer tooling/docs:

| Target | Follows | Examples |
| --- | --- | --- |
| User-facing UI copy | `UI_LANGUAGE` | `apps/web/src/lib/features/*`, routes, labels, empty states, toasts, user-visible API error messages |
| Developer docs & AI guides | `DOCS_AND_TOOLS_LANGUAGE` | `README.md`, `docs/*`, `AGENTS.md`, `.agents/*`, generated `docs/slices/*-checklist.md` |
| CLI & guardrail output | `DOCS_AND_TOOLS_LANGUAGE` | Console help/logs in `scripts/init-dev-env.mjs`, `scripts/scaffold-slice.mjs`, human-readable assertion hints in `scripts/*-guardrails.test.ts` |
| Code & wire contracts | **Always English** | Identifiers, types, file paths, env var names, SQL tables/columns, JSON DTO fields, HTTP/error codes, Wrangler/Docker keys |

Rules:
- Persist the chosen `UI_LANGUAGE` and `DOCS_AND_TOOLS_LANGUAGE` in `AGENTS.md` during initial setup so future AI sessions stay consistent.
- Never leak internal crypto, database, or infrastructure jargon (e.g., `HMAC-SHA256`, `FORCE RLS`, `Hyperdrive`, `env var` names) into end-user UI copy.

---

## 4. MCP Server Audit & Setup Protocol (Check Before Setup)

Before installing or configuring any MCP server, **always check what is already present** in the user's agent environment. Never blindly overwrite configs, never install duplicates, and never commit secrets into repo MCP files.

### Step 1 — Detect Active MCP Servers
Inspect the active tool list in your current session and, if needed, check the client's native plugin/marketplace catalog or local config (without printing secrets):
- **Antigravity:** inspect active MCP servers and plugin marketplace entries.
- **Claude Code:** check configured servers via `claude mcp list` or `.mcp.json` (keys/names only).
- **Cursor / VS Code / Codex:** check existing server names in `.cursor/mcp.json`, `.vscode/mcp.json`, or client settings (names only — never dump tokens).

### Step 2 — Print a Concise Status Table & Configure Only What Is Missing

| Tool / Stack | Priority | When Installed — How to Use | Fallback When Missing |
| --- | --- | --- | --- |
| **Cloudflare** (`cloudflare`) | Recommended | Retrieve latest Workers, Hyperdrive, KV, R2, Queues, Containers, and Wrangler config docs before editing bindings. | Check `node_modules/@cloudflare/workers-types` and `node_modules/wrangler/config-schema.json`. |
| **Svelte / SvelteKit** (`svelte`) | Recommended | Run `list-sections` → `get-documentation` for Svelte 5 / SvelteKit 3 runes & routing, then `svelte-autofixer` on edited `.svelte` files. | Inspect installed `@sveltejs/kit` / `svelte` types & `pnpm --filter @edge-foundation/web check`. |
| **shadcn / Registry UI** (`shadcn`) | Recommended (UI) | Run via `npx shadcn@latest mcp` (configured with `components.json` / `shadcn-svelte` registry) to browse and install accessible Tailwind/Svelte primitives; re-export canonical wrappers from `apps/web/src/lib/ui/index.ts`. | Reuse or extend canonical Svelte 5 primitives in `apps/web/src/lib/ui/` directly. |
| **`ui-ux-pro-max` Skill** (`nextlevelbuilder/ui-ux-pro-max-skill`) | Recommended (UI) | Design-system intelligence (styles, palettes, typography, anti-patterns, WCAG contrast & responsive checklists). Apply generated tokens to `apps/web/src/app.css` and `apps/web/src/lib/ui/`. | Follow existing tokens in `apps/web/src/app.css` + standard WCAG 4.5:1 contrast & focus-visible rules. |
| **Chrome DevTools** (`chrome-devtools`) | Recommended (UI) | Visual/DOM checks, console/network inspection, a11y & LCP audits against running `apps/web`. | Verify build + Vitest component tests and request manual browser QA. |
| **Rust `docs.rs`** (`docsrs`) | Recommended | Verify exact crate APIs, signatures, and trait bounds matching `services/Cargo.lock`. | Inspect crate source in Cargo cache & validate with `cargo clippy -- -D warnings`. |
| **PostgreSQL / Supabase** (`postgres` / `supabase`) | Optional | Inspect schemas, RLS policies (`FORCE ROW LEVEL SECURITY`), migrations, and query plans. | Use `psql` against local Docker Postgres (`infra/docker/docker-compose.dev.yml`). |
| **GitHub** (`github`) | Optional | Manage template repos, PRs, reviews, and CI workflow logs. | Use local `gh` CLI when authenticated. |
| **Built-in Module Board** (`tasks/`) | **Default** | Zero-dependency, CodeGraph-native tracker grouped by module. Query `tasks/codegraph-index.ts` (`MODULE_TASKS`, `TASKS_BY_FILE`, `TASKS_BY_SYMBOL`), manage with `pnpm task:list\|new\|move` + `pnpm board:sync`, or launch visual UI via `pnpm board`. | Built right into the repo — always available offline. |

Setup rules when a server is **Missing**:
1. Present the status table and ask the user which missing servers they want enabled.
2. Prefer **official plugin/marketplace entries** or **verified official server docs/endpoints** — never guess unverified third-party packages.
3. Ask before modifying user-level config files or triggering OAuth/login flows.
4. Use OAuth or environment-variable references (`${ENV_VAR}`), **never** hardcoded tokens or API keys in committed files.

### UI/UX Pro Max Skill Setup (Check Before Install)
Check if `ui-ux-pro-max` already exists (`.agents/skills/ui-ux-pro-max`, `.claude/skills/ui-ux-pro-max`, `~/.agents/skills/ui-ux-pro-max`, or `command -v uipro`) before installing:

```bash
# Requires Python 3.x (check with: python3 --version)
npm install -g ui-ux-pro-max-cli

# Inside your project directory — pick your AI client:
uipro init --ai antigravity  # Antigravity
uipro init --ai claude       # Claude Code
uipro init --ai cursor       # Cursor
uipro init --ai copilot      # GitHub Copilot
uipro init --ai codex        # Codex CLI
uipro init --ai gemini       # Gemini CLI
uipro init --ai all          # All supported assistants
```

Alternative for **Claude Code Marketplace**:
```text
/plugin marketplace add nextlevelbuilder/ui-ux-pro-max-skill
/plugin install ui-ux-pro-max@ui-ux-pro-max-skill
```

Source: https://github.com/nextlevelbuilder/ui-ux-pro-max-skill

Integration rule: map generated color/type/spacing tokens into `apps/web/src/app.css`, implement reusable components in `apps/web/src/lib/ui/`, validate Svelte syntax with `svelte` MCP (`svelte-autofixer`), and run final visual/a11y QA with `chrome-devtools` MCP. Always keep the canonical `#lib/ui/index.js` guardrail passing (`pnpm test:arch`).

---

## 5. Hard "NEVER DO" Table (Enforced by Guardrails)

| Forbidden Pattern | Blocked By | Compliant Alternative |
| --- | --- | --- |
| Importing `cloudflare:*`, `KVNamespace`, `R2Bucket`, `Hyperdrive`, `MessageBatch` outside adapters | `test:arch` | Consume ports from `@edge-foundation/platform-ports` |
| Cross-importing between `services/api/src/modules/*` | `test:arch` | Use traits in `services/api/src/ports/` or outbox events |
| Calling OpenAI / Anthropic / Ollama / Workers AI directly from domain slices | `test:arch` | Register a use case & call `AiPort` / `/api/v1/ai/complete` |
| Adding `wrangler.toml`, omitting `nodejs_compat` / `observability.enabled: true`, or putting secrets in `vars` | `test:arch` | Use `wrangler.jsonc` + `wrangler secret put` |
| Hand-rolling `*Workspace.svelte` without UI primitives | `test:arch` | Import from `#lib/ui/index.js` or `../../ui/index.js` |
| Duplicate SQL migration prefixes (`0002_*.sql`) | `test:arch` | Use `pnpm slice:new` or increment 4-digit prefix |
| Using `Math.random()` for tokens/nonces/security IDs | `test:sec` | Use `crypto.getRandomValues()` / `generateSecureToken()` |
| Using `ctx.passThroughOnException()` | `test:sec` | Explicit `try/catch` / `app.onError` returning structured JSON |
| `unsafe` Rust, `CorsLayer::permissive()`, `sqlx::query(format!(...))` | `test:sec` + `cargo clippy` | Keep `unsafe_code = "forbid"` and parameterized queries |
| Running Dockerfile as `root` or missing `HEALTHCHECK` | `test:sec` | Add non-root `USER` + `HEALTHCHECK` |
| Publishing `5432`, `6379`, `4222`, or `9000` in `docker-compose.exit.yml` | `test:sec` | Keep databases on `internal: true` (`data-net`) |

---

## 6. Known Toolchain Quirks & Pitfalls

1. **Rust `1.83.0` MSRV:** `services/Cargo.lock` pins transitive crates away from `edition2024` (`home 0.5.11`, `base64ct 1.7.3`, `indexmap 2.13.1`, `hashbrown 0.16.1`, `icu_* 2.0.x`, `writeable 0.6.1`, `hyper-util 0.1.20`). Avoid blanket `cargo update` while targeting `rustc 1.83`.
2. **Offline SQLx builds:** Do not enable the `macros` feature or `sqlx::query!` so `cargo clippy` and `cargo test` run cleanly without a live Postgres instance.
3. **Axum `0.8.9`:** Use `/{id}` path parameter syntax (not `/:id`).
4. **Hono on Node.js:** Accessing `c.executionCtx` throws outside Cloudflare Workers — always wrap it in `try/catch` as in `apps/edge-gateway/src/app.ts`.
5. **SvelteKit `3.x` + `@cloudflare/vite-plugin` `v2`:**
   - Adapter selection lives in `apps/web/vite.config.ts` (not `svelte.config.js`).
   - Internal alias is `#lib/*` (via `apps/web/package.json` `imports`), not `$lib/*`.
   - Cloudflare builds read `apps/web/cloudflare.config.ts` (plain JS object export — avoid phantom type imports).
   - Generated `.cloudflare/` output is ignored in `.gitignore` and guardrail scripts.
6. **TypeScript `6` + Web Crypto / `fetch`:** Copy `Uint8Array` into an `ArrayBuffer`-backed view (or pass `ArrayBuffer`) to `crypto.subtle.digest` / `importKey` / `Request` body to satisfy `Uint8Array<ArrayBufferLike>` strictness.
7. **Cloudflare Runtime Gotchas:**
   - Never destructure `ctx` (`waitUntil: (p) => ctx.waitUntil(p)`).
   - Cloudflare KV enforces a minimum `expirationTtl` of `60` seconds.
   - Always send Cloudflare Queue messages with `{ contentType: "json" }` for portability.
   - Use `ExportedHandler<Env, QueueBody>` (second generic parameter) so `queue()` matches `MessageBatch<EventEnvelope<unknown>>`.
   - Never store request-scoped state in mutable module-level variables.

---

## 7. Definition of Done Checklist

- [ ] Inspected canonical source files for env vars, headers, routes, and bindings (Gate 1 — zero memory).
- [ ] Audited available MCP servers before proposing any MCP setup (no duplicates, no hardcoded secrets).
- [ ] Placed code in the right layer per the Decision Tree with zero leaked vendor lock-in.
- [ ] Respected `UI_LANGUAGE` and `DOCS_AND_TOOLS_LANGUAGE` from `AGENTS.md` (with code/schemas kept in English).
- [ ] Added unit/integration tests for new behavior and regressions (RBAC/BOLA/PII/TTL where applicable).
- [ ] Ran and passed:
  ```bash
  pnpm test
  pnpm arch:map
  pnpm run sec:all -- --fail-on high --skip-verify
  pnpm run build:web:cf
  pnpm run build:web:node
  ```
- [ ] If touching Auth / HMAC / Proxy / Compose: ran the live defensive probe (`pnpm run sec:probe -- --require-live --base-url http://127.0.0.1:8787 --api-url http://127.0.0.1:8080`) between TS Gateway and Rust Axum.
- [ ] If adding env vars or infra capabilities: updated `.env.example` and `docs/EXIT_CLOUDFLARE_RUNBOOK.md`.
- [ ] Summarized changed files, commands run, and exact verification outcomes.

---

## 8. Quick Task Prompt Template

```text
Read AGENTS.md and docs/AI_AGENT_PLAYBOOK.md first.
Task: <describe feature or bugfix>.
Constraints:
- Check available MCP servers first (cloudflare, svelte, docsrs, etc.) and use installed ones; ask before setting up missing ones.
- Respect UI_LANGUAGE and DOCS_AND_TOOLS_LANGUAGE configured in AGENTS.md (keep code identifiers & schemas in English).
- Stay Cloudflare-first + Exit-ready (use @edge-foundation/platform-ports; ship both CF & Node adapters when adding infra).
- Zero cross-module imports in services/api/src/modules/*.
- Route any AI call through Single AI Gateway (/api/v1/ai/complete).
- Use #lib/ui/index.js primitives for Svelte 5 UI.
- Verify with `pnpm test` and `pnpm run build:web:cf && pnpm run build:web:node` (plus live E2E smoke if touching HMAC/proxy/auth).
```
