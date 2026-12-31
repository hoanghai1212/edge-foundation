# Engineering Rules (`edge-foundation`)

This repository is a **Cloudflare-first, Exit-ready** hybrid foundation:
- **Edge Gateway & BFF (`apps/edge-gateway`):** TypeScript + Hono running on **Cloudflare Workers** (`entry.cloudflare.ts`) or **Node.js / Docker** (`entry.node.ts`).
- **Domain Services (`services/`):** Rust Axum workspace running on **Cloudflare Containers** or self-hosted **Docker Compose / Traefik v3 / K8s**.
- **Frontend (`apps/web`):** SvelteKit 3 (Svelte 5 + Tailwind v4) with dual adapter (`DEPLOY_TARGET=cloudflare` via `cloudflare.config.ts` vs `DEPLOY_TARGET=node`).

## Start Here (For AI Agents)
Read the relevant guide before making changes:
| Need | File |
| --- | --- |
| Full step-by-step playbooks, anti-patterns & toolchain quirks | [docs/AI_AGENT_PLAYBOOK.md](docs/AI_AGENT_PLAYBOOK.md) |
| 5-Gate engineering workflow | [.agents/rules/five-gate-protocol.md](.agents/rules/five-gate-protocol.md) |
| Cloudflare Workers & Escape-Hatch portability rules | [.agents/rules/cloudflare-portability.md](.agents/rules/cloudflare-portability.md) |
| Skill: Scaffold & wire a new vertical slice | [.agents/skills/build-vertical-slice/SKILL.md](.agents/skills/build-vertical-slice/SKILL.md) |
| Skill: Add a new CF + Exit dual adapter | [.agents/skills/add-portable-adapter/SKILL.md](.agents/skills/add-portable-adapter/SKILL.md) |
| Built-in Module Taskboard & CodeGraph index (`pnpm board`) | [.agents/rules/builtin-board.md](.agents/rules/builtin-board.md) |
| Architecture Health dashboard (`pnpm arch:open` / `pnpm arch:map`) | [scripts/arch/arch-map.mjs](scripts/arch/arch-map.mjs) |

## Mandatory Architectural Invariants (Enforced by `pnpm test:arch`)
1. **Zero Vendor Lock-In outside Adapters:**
   - Never import `cloudflare:*` or reference `KVNamespace`, `R2Bucket`, `Queue`, `Hyperdrive`, or `MessageBatch` outside `packages/adapters-cloudflare/` and `apps/edge-gateway/src/entry.cloudflare.ts`.
   - All Edge routes and middleware must consume `@edge-foundation/platform-ports`.
2. **Zero Cross-Module Imports:**
   - Domain modules under `services/api/src/modules/*` must never import each other directly. Use traits in `services/api/src/ports/` or Transactional Outbox events.
3. **Single AI Gateway:**
   - Domain slices (`services/api/src/modules/*` and non-AI routes in `apps/edge-gateway/src/app.ts`) must never call OpenAI, Anthropic, Ollama, or Workers AI directly. Register an `AiUseCaseDescriptor` and route through `AiPort` (`/api/v1/ai/complete`).
4. **Canonical UI Primitives:**
   - Every `*Workspace.svelte` under `apps/web/src/lib/features/` must import shared primitives from `#lib/ui/index.js` (or relative `../../ui/index.js`) instead of hand-rolling raw controls. Note: SvelteKit 3 uses `#lib/*` (NOT `$lib/*`).
   - Always pass `options={...}` to `<Select>` (custom accessible listbox) instead of raw `<option>` children so dropdowns never fall back to OS-native gray popups on Safari/Firefox/macOS WebViews.
5. **Wrangler Best Practices:**
   - Use `wrangler.jsonc` (never `wrangler.toml`) for Workers. Always set current `compatibility_date`, `"compatibility_flags": ["nodejs_compat"]`, and `"observability": { "enabled": true }`. Never commit secrets in `vars`.
   - For `apps/web`, SvelteKit 3 / `@cloudflare/vite-plugin` v2 reads `apps/web/cloudflare.config.ts`.

## Security & Rust Hygiene (Enforced by `pnpm test:sec` & `pnpm lint:rust`)
- **Zero-Trust Gateway <-> Domain HMAC:** Every request from Edge Gateway to Rust domain services is signed with HMAC-SHA256 (`x-gw-timestamp`, `x-gw-nonce`, `x-gw-signature`, `x-tenant-id`, `x-auth-subject`, `x-auth-permissions`) with a 60s replay window. Domain services fail closed unless `ALLOW_INSECURE_DEV_BYPASS=true` is explicitly set in local dev.
- **PostgreSQL Defense-in-Depth:** Separate migrator vs runtime DML-only roles, enforce TLS for non-loopback hosts, always query tenant tables inside `begin_tenant_tx` (`FORCE ROW LEVEL SECURITY`), keep `audit_events` append-only (`ERRCODE '42501'`), and write events atomically to `event_outbox`.
- **Web Crypto & Constant-Time Checks:** Never use `Math.random()` for tokens/nonces; always compare secrets via constant-time SHA-256 + `timingSafeEqual`. Never use `ctx.passThroughOnException()`.
- **Rust:** `unsafe_code = "forbid"`, clippy `-D warnings`, zero `dbg!`, `todo!`, `unimplemented!`, avoid `.unwrap()`/`.expect()` in production `src/`, and respect `rustc 1.83` pinned lockfile versions + Axum 0.8 `/{id}` routes.
- **Containers:** Every `Dockerfile*` must run as a non-root `USER` and define a `HEALTHCHECK`.

## Language & Localization Policy
- **Configured languages (set during bootstrap):** `UI_LANGUAGE: English`, `DOCS_AND_TOOLS_LANGUAGE: English` (update these two values when bootstrapping a project in another language, e.g., Vietnamese, Japanese, or Bilingual EN/VI).
- Localize user-facing UI copy (`apps/web/src/lib/features/*`, routes, empty states, toasts, user-visible API messages) to `UI_LANGUAGE` without exposing raw crypto/DB/infra jargon.
- Localize docs, AI guides, CLI output/help (`scripts/*.mjs`), generated checklists, and guardrail hints to `DOCS_AND_TOOLS_LANGUAGE`.
- Always keep code identifiers, file paths, env var names, SQL/API field names, HTTP/error codes, and Wrangler/Docker config keys in English.

## MCP & UI Skill Policy (Check Before Setup)
- **Always audit first:** Before proposing or installing any MCP server or UI skill, check what is already active in the current agent session/client config and report `Installed` / `Missing` / `Optional`. Never duplicate or overwrite working entries, never modify user-level config without confirmation, and never commit API keys/tokens into repo files (`.mcp.json`, `.cursor/mcp.json`, etc.).
- **Use when already installed:**
  - `cloudflare` MCP: retrieve latest Workers, Hyperdrive, KV, R2, Queues, Containers, and Wrangler docs/config.
  - `svelte` MCP: call `list-sections` → `get-documentation` for Svelte 5 / SvelteKit 3 APIs, then `svelte-autofixer` on newly edited `.svelte` files.
  - `shadcn` MCP (`npx shadcn@latest mcp`): browse/install accessible Tailwind or Svelte registry components (e.g., `shadcn-svelte`) into `apps/web/src/lib/ui/` and re-export from `index.ts`.
  - `ui-ux-pro-max` skill (`nextlevelbuilder/ui-ux-pro-max-skill`): generate tailored design systems, palettes, typography, spacing, and pre-delivery checklists — apply tokens in `apps/web/src/app.css` and `apps/web/src/lib/ui/`, never bypass `#lib/ui/index.js`.
  - `chrome-devtools` MCP: live UI/DOM, console/network, accessibility (a11y), and Core Web Vitals checks against `apps/web`.
  - `docsrs` MCP: verify exact Rust crate APIs and trait bounds matching `services/Cargo.lock`.
  - Optional: `postgres` / `supabase` MCP (schema/RLS checks), `github` MCP (PRs/CI checks).
- **Fallback:** If an MCP server or skill is unavailable or skipped, verify against local sources (`node_modules/@cloudflare/workers-types`, `node_modules/wrangler/config-schema.json`, `services/Cargo.lock`, and `apps/web/src/app.css`). Full protocol: [docs/AI_AGENT_PLAYBOOK.md](docs/AI_AGENT_PLAYBOOK.md).

## Verification Gate
Before finishing any change, run:
```bash
pnpm test
pnpm run build:web:cf && pnpm run build:web:node
```
For security-sensitive changes (Auth, HMAC headers, proxy routing, SQL migrations, Docker/Compose, or AI adapters), also run:
```bash
pnpm run sec:all -- --fail-on high --skip-verify
pnpm run sec:probe -- --require-live --base-url http://127.0.0.1:8787 --api-url http://127.0.0.1:8080
```
