---
name: build-vertical-slice
description: Scaffold and wire a new isolated full-stack vertical slice (Rust Axum + PostgreSQL FORCE RLS + Transactional Outbox + Edge HMAC proxy + Svelte 5 Workspace) in edge-foundation.
---

# Build Vertical Slice Skill

Follow these steps strictly in order:

1. **Read source of truth first (Gate 1):**
   - Inspect `services/api/src/modules/items/` and `services/api/src/lib.rs`.
   - Confirm next SQL migration prefix in `services/migrations/`.
2. **Scaffold the slice:**
   ```bash
   pnpm slice:new -- <slug> --label "<Label>" --dry-run
   pnpm slice:new -- <slug> --label "<Label>"
   ```
3. **Wire backend:**
   - Export `pub mod <slug>;` in `services/api/src/modules/mod.rs`.
   - Merge `.merge(modules::<slug>::routes::router())` inside the `protected` router in `services/api/src/lib.rs`.
   - Use Axum 0.8 route syntax (`/{id}`), `begin_tenant_tx(pool, auth.tenant_id)`, `auth.require_permission(...)`, `auth.require_tenant(...)`, and `enqueue_outbox_event(&mut tx, ...)` for side effects.
   - Never import another `crate::modules::<other>` directly; never call LLMs directly (use `AiUseCaseRegistry`).
   - Add Rust tests covering missing permission (`403`) and cross-tenant isolation (`404`).
4. **Wire frontend:**
   - Build UI inside `apps/web/src/lib/features/<slug>/<Pascal>Workspace.svelte` using Svelte 5 runes (`$state`, `$props`, `Snippet`, `{@render}`) and canonical primitives from `#lib/ui/index.js` or `../../ui/index.js`.
   - Add typed API helpers in `apps/web/src/lib/api/client.ts` pointing at `/api/v1/domain/<slug>`.
5. **Verify:**
   ```bash
   pnpm test
   pnpm run build:web:cf
   pnpm run build:web:node
   ```
   Report every modified file and exact test result.
