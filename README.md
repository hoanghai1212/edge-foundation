# Edge Foundation

A **Cloudflare-first, Exit-ready** hybrid full-stack starter template built around **Ports & Adapters** and automated architectural/security guardrails.  
Ship globally on Cloudflare today — exit to Docker / VPS / Kubernetes in **< 30 minutes** without rewriting a single domain handler.

- **Edge Gateway & BFF:** TypeScript + Hono (Web Standards) running natively on **Cloudflare Workers** or **Node.js / Docker**
- **Domain Services:** Rust + Axum (`unsafe_code = "forbid"`) running on **Cloudflare Containers**, **Tunnel/VPC**, or **Docker Compose + Traefik v3**
- **Frontend:** SvelteKit 3 (Svelte 5 + Tailwind v4) with dual adapter (`DEPLOY_TARGET=cloudflare` vs `DEPLOY_TARGET=node`)
- **Data:** PostgreSQL 16 (`FORCE ROW LEVEL SECURITY`, migrator/runtime role split, Transactional Outbox, append-only `audit_events` with `ERRCODE '42501'`) via **Cloudflare Hyperdrive** or direct TLS pool

---

## Architecture Matrix (Cloudflare ↔ Escape Hatch)

| Layer | Cloudflare Mode (Primary) | Escape-Hatch Mode (Exit) | Contract / Port |
| --- | --- | --- | --- |
| **Edge Gateway / BFF** | Cloudflare Workers (`entry.cloudflare.ts`) | Node.js + `@hono/node-server` (`entry.node.ts`) | Hono Web Standards + `RuntimePorts` |
| **Domain Services** | Cloudflare Containers (`wrangler.containers.jsonc`) or Tunnel/VPC | Docker Compose / K8s + Traefik v3 | Rust Axum + HMAC Trust Contract |
| **Frontend** | SvelteKit + `@sveltejs/adapter-cloudflare` | SvelteKit + `@sveltejs/adapter-node` | `DEPLOY_TARGET=cloudflare\|node` |
| **Relational DB** | PostgreSQL 16 via **Hyperdrive** | PostgreSQL 16 direct TLS pool | `FORCE RLS` + `event_outbox` + Migrator/Runtime role split |
| **KV / Rate Limit** | **Cloudflare KV** (`CfKvAdapter`) | **Valkey / Redis** ACL or InMemory (`RedisTcpKvAdapter`) | `KvPort` |
| **Object Storage** | **Cloudflare R2** (`CfR2Adapter`) | **S3-compatible** RustFS / MinIO / AWS S3 (`S3CompatibleBlobAdapter`) | `BlobPort` (streaming) |
| **Async Events** | **Cloudflare Queues** (`contentType: 'json'`) | **Webhook / NATS** + Postgres Transactional Outbox | `EventBusPort` (`EventEnvelope<T>`) |
| **AI Gateway** | **Workers AI / AI Gateway** (`CfAiAdapter`) | **OpenAI-compatible / Ollama / vLLM** (`OpenAiCompatibleAiAdapter`) | `AiPort` + `AiUseCaseRegistry` |

---

## Bootstrap a New Project with an AI Agent

Click **"Use this template"** on GitHub or paste this prompt into your AI coding agent (Antigravity, Claude Code, Codex, Cursor, or GitHub Copilot):

```text
Bootstrap a new project from the edge-foundation template.

Project setup parameters (if any value is left as a placeholder, ask me before editing):
- PROJECT_NAME: <my-project>
- FIRST_SLICE: <slice-slug> (label: "<Slice Label>")
- UI_LANGUAGE: <English | Vietnamese | Japanese | Bilingual EN/VI | ...>
- DOCS_AND_TOOLS_LANGUAGE: <English | Vietnamese | Japanese | Bilingual EN/VI | ...>
- TASK_TRACKER: <builtin-board | github-issues>
- SETUP_MCP: <auto-check | skip>
- SETUP_UI_UX_SKILL: <auto-check | skip>

1. Clone https://github.com/hoanghai1212/edge-foundation.git into ./<PROJECT_NAME>
   (skip cloning if this repository was already created via "Use this template"),
   then reset Git history if cloned:
     rm -rf .git && git init -b main

2. Before editing any file, read:
   - AGENTS.md
   - docs/AI_AGENT_PLAYBOOK.md
   - .agents/rules/five-gate-protocol.md
   - .agents/rules/cloudflare-portability.md

3. Ask me to confirm any unfilled parameter above (especially UI_LANGUAGE and
   DOCS_AND_TOOLS_LANGUAGE), then apply the language policy:
   - Record UI_LANGUAGE and DOCS_AND_TOOLS_LANGUAGE in AGENTS.md so all future
     AI sessions follow the same choice automatically.
   - Localize user-facing UI copy (apps/web/src/lib/features/*, routes, labels,
     empty states, toasts, and user-visible API error messages) to UI_LANGUAGE
     — never expose raw crypto, database, or infrastructure jargon in the UI.
   - Localize developer docs and CLI/tooling messages (README.md, docs/*,
     AGENTS.md, .agents/*, console output/help in scripts/init-dev-env.mjs &
     scripts/scaffold-slice.mjs, generated docs/slices/*-checklist.md, and
     human-readable hints in scripts/*-guardrails.test.ts) to DOCS_AND_TOOLS_LANGUAGE.
   - ALWAYS keep code identifiers, file paths, env var names, SQL/API field names,
     HTTP/error codes, and Wrangler/Docker config keys in English.

4. Check MCP server availability before configuring anything (when SETUP_MCP is not "skip"):
   - Inspect already-active MCP tools/servers in your current environment for:
     Cloudflare, Svelte/SvelteKit, shadcn (shadcn/shadcn-svelte registries),
     Chrome DevTools, Rust docs.rs, and optional PostgreSQL/Supabase and GitHub.
   - Report a concise status table (Installed / Missing / Optional).
   - ONLY offer to install or configure MISSING MCP servers using official
     marketplace/plugin entries or verified official endpoints — ask before
     modifying user-level configs or starting OAuth/login flows.
   - Also check whether `ui-ux-pro-max` skill is installed (check
     `.agents/skills/ui-ux-pro-max`, `.claude/skills/ui-ux-pro-max`,
     `~/.agents/skills/ui-ux-pro-max`, or `command -v uipro`). If missing and
     SETUP_UI_UX_SKILL is not "skip", offer to install it via
     `npm install -g ui-ux-pro-max-cli` (requires Python 3.x) and run
     `uipro init --ai <antigravity|claude|cursor|codex|copilot|gemini|all>`
     (or Claude Code plugin: `/plugin marketplace add nextlevelbuilder/ui-ux-pro-max-skill`).
     Apply generated design tokens to `apps/web/src/app.css` and `apps/web/src/lib/ui/`
     without bypassing `#lib/ui/index.js`.
   - NEVER duplicate existing working MCP entries and NEVER commit API keys or
     tokens into repo files (.mcp.json, .cursor/mcp.json, etc.).
   - If an MCP server is unavailable or skipped, continue cleanly using local
     sources (@cloudflare/workers-types, wrangler config schema, Cargo.lock).

5. Customize project metadata while keeping ALL guardrails intact:
   - Rename the root package and Worker names in:
     - package.json
     - apps/edge-gateway/wrangler.jsonc
     - apps/edge-gateway/wrangler.containers.jsonc
     - apps/web/cloudflare.config.ts
     - .env.example (and infra/cloudflare/setup-cf.sh resource names)
   - Optionally rename the @edge-foundation/* workspace scope consistently across packages/* and apps/*.

6. Install dependencies, generate local dev secrets, and verify a green baseline:
     pnpm install
     pnpm env:init
     pnpm test
     pnpm run build:web:cf && pnpm run build:web:node

7. Scaffold my first business vertical slice using:
     pnpm slice:new -- <FIRST_SLICE> --label "<Slice Label>"
   Wire it into services/api/src/modules/mod.rs and services/api/src/lib.rs,
   keep PostgreSQL FORCE ROW LEVEL SECURITY + HMAC gateway trust intact,
   build the UI using #lib/ui/index.js Svelte 5 primitives, and add tests
   verifying RBAC (403) and cross-tenant isolation (404).

8. Enforce Cloudflare-first + Exit-ready portability throughout:
   - Never import cloudflare:* or raw Cloudflare bindings outside
     packages/adapters-cloudflare/ and apps/edge-gateway/src/entry.cloudflare.ts.
   - Never cross-import between services/api/src/modules/*.
   - Route every AI call through the Single AI Gateway (/api/v1/ai/complete).
   - Report all changed files, MCP status, and exact verification results when finished.
```

---

## Repository Structure

```text
edge-foundation/
├── packages/
│   ├── platform-ports/       # Zero-dep Web-standard interfaces, EventEnvelope, AiUseCaseRegistry
│   ├── security/             # Web Crypto HMAC-SHA256 gateway trust, constant-time compare, PII redaction, CSP, rate limiter
│   ├── adapters-cloudflare/  # KV, R2, Queues, Workers AI, Hyperdrive/Container helpers
│   └── adapters-node/        # InMemory + Redis/Valkey RESP2, S3 SigV4, Webhook/NATS, OpenAI-compatible AI
├── apps/
│   ├── edge-gateway/         # Portable Hono Edge Gateway (entry.cloudflare.ts + entry.node.ts + wrangler.jsonc)
│   └── web/                  # SvelteKit 3 + Svelte 5 + Tailwind v4 dual-adapter UI + canonical primitives
├── services/
│   ├── crates/               # foundation-error, foundation-crypto, foundation-auth, foundation-db, foundation-bus
│   ├── migrations/           # Outbox, immutable audit_events (42501), tenant RLS items slice
│   ├── api/                  # Reference Rust Axum domain service (zero cross-module imports)
│   └── Dockerfile.service    # Multi-stage non-root Rust build (Cloudflare Containers & Docker)
├── infra/
│   ├── cloudflare/           # setup-cf.sh provisioning helper
│   ├── docker/               # docker-compose.dev.yml & hardened docker-compose.exit.yml (4 networks, 0 DB ports)
│   ├── postgres/             # init-roles.sql & apply-hardening.sql
│   └── traefik/              # traefik.yml & dynamic.yml (HTTP/3, security headers, rate limit)
├── scripts/
│   ├── arch-guardrails.test.ts   # Blocks CF lock-in, cross-module imports, direct AI calls, wrangler anti-patterns
│   ├── sec-guardrails.test.ts    # Blocks secrets, Math.random, passThroughOnException, unsafe Rust, weak Docker/Compose
│   ├── security/                 # 6-pillar Security Scan Toolkit (SARIF/JSON/MD, pre-commit hook, SBOM, images, live probe)
│   ├── scaffold-slice.mjs        # Generate a new isolated vertical slice (Rust + SQL + Svelte + checklist)
│   └── init-dev-env.mjs          # Generate cryptographically random .env & .dev.vars
└── docs/
    ├── AI_AGENT_PLAYBOOK.md
    ├── ARCHITECTURE.md
    ├── EXIT_CLOUDFLARE_RUNBOOK.md
    ├── SECURITY_BASELINE.md
    └── VERTICAL_SLICE_GUIDE.md
```

---

## Quickstart (Zero-Dependency Local Mode)

```bash
# 1. Install dependencies & generate local secrets
pnpm install
pnpm env:init

# 2. Run ALL guardrails, typechecks, unit tests, and Rust lints
pnpm test

# 3. Verify both SvelteKit deployment builds
pnpm run build:web:cf
pnpm run build:web:node

# 4. Run locally (Node Escape-Hatch mode — works without Postgres/Docker/CF account)
# Terminal A (Rust Axum Domain API on :8080)
GATEWAY_HMAC_SECRET=$(grep GATEWAY_HMAC_SECRET .env | cut -d= -f2) pnpm dev:api
# Terminal B (Portable Hono Edge Gateway on :8787)
set -a && source .env && set +a && pnpm dev:gateway
# Terminal C (SvelteKit Frontend on :5173)
pnpm dev:web
```

## Full Local Stack or Escape-Hatch Deployment

```bash
# Local infra (Postgres 16 + Valkey + NATS + RustFS S3)
pnpm docker:dev:up

# Full hardened self-hosted Exit stack (Traefik + Node Gateway + Web + Rust API + DBs)
pnpm docker:exit:up
```

## Security Scan Toolkit (6 Pillars + SARIF)

Ship with automated shift-left security scanning mapped to **OWASP Top 10:2021**, **API Top 10:2023**, **ASVS 4.0.3**, **LLM Top 10:2025**, **CWE**, **CIS Docker**, and **SARIF 2.1.0**. Runs with zero external npm dependencies and auto-augments with `gitleaks`, `semgrep`, `cargo-audit`, `cargo-deny`, and `trivy` when installed.

```bash
pnpm run sec:install-hook                                     # Install pre-commit hook (blocks secrets, XSS, SQLi, unsafe Rust)
pnpm run sec:report                                           # Generate .sec-reports/security-report.{json,md,sarif}
pnpm run sec:all -- --fail-on high                            # Enforce threshold gate locally
pnpm run sec:sbom                                             # Generate CycloneDX 1.5 SBOM (Trivy or lockfile fallback)
pnpm run sec:images                                           # Scan Dockerfiles & Compose IaC
pnpm run sec:probe -- --require-live                          # Live defensive probe against running Gateway + Rust API
```

CI runs `.github/workflows/security.yml` on PRs, pushes to `main`, and weekly cron, uploading `security-report.sarif` to GitHub Code Scanning. See [Security Baseline & Toolkit](docs/SECURITY_BASELINE.md).

## Built-in Module Taskboard (CodeGraph-Native, Zero Docker)

Track tasks **inside Git**, grouped by module with a live visual UI — no external database needed, and **CodeGraph** natively indexes every link between `Task ID ↔ Module ↔ File ↔ Symbol` via `tasks/codegraph-index.ts`.

```bash
pnpm arch:open                                                # Architecture Health dashboard (SVG graph + 7 checks -> .codegraph/arch-map.html)
pnpm arch:map                                                 # Generate dashboard & print health summary in terminal
pnpm board                                                    # Interactive visual UI at http://127.0.0.1:4310
pnpm task:list --module items --json                          # Fast agent/CLI lookup
pnpm task:new --module items --title "Add search" --files "services/api/src/modules/items/routes.rs"
pnpm task:move ITEMS-002 in_progress
pnpm board:sync                                               # Regenerate tasks/codegraph-index.ts, index.json & board.html
```

## Scaffold a New Vertical Slice

```bash
pnpm slice:new -- orders --label "Orders" --dry-run
pnpm slice:new -- orders --label "Orders"
```

## AI Agent Guide

This template ships with ready-to-use instructions so AI agents (Antigravity, Claude Code, Codex, Cursor, GitHub Copilot) follow the architecture and guardrails automatically:
- [AGENTS.md](AGENTS.md) — Canonical rules, invariants & verification gate
- [docs/AI_AGENT_PLAYBOOK.md](docs/AI_AGENT_PLAYBOOK.md) — Decision tree, 5 step-by-step playbooks, anti-patterns, toolchain quirks & kickoff prompt template
- [CLAUDE.md](CLAUDE.md), [.github/copilot-instructions.md](.github/copilot-instructions.md), [.cursor/rules/edge-foundation.mdc](.cursor/rules/edge-foundation.mdc) — Tool-specific entrypoints
- [.agents/skills/](.agents/skills/build-vertical-slice/SKILL.md) — Workspace skills (`build-vertical-slice`, `add-portable-adapter`)
- [.agents/rules/builtin-board.md](.agents/rules/builtin-board.md) — Built-in Git-backed Module Taskboard, visual UI & CodeGraph index (`tasks/codegraph-index.ts`)

## Deep-Dive Docs

- [Architecture & Trust Contract](docs/ARCHITECTURE.md)
- [Exit Cloudflare Runbook (< 30 Minutes)](docs/EXIT_CLOUDFLARE_RUNBOOK.md)
- [Security Baseline](docs/SECURITY_BASELINE.md)
- [Vertical Slice Guide](docs/VERTICAL_SLICE_GUIDE.md)
