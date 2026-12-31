# Vertical Slice Guide

Add a new isolated business module across Rust, SQL, and SvelteKit in one command:

```bash
pnpm slice:new -- orders --label "Orders" --dry-run
pnpm slice:new -- orders --label "Orders"
```

Generated layout:
- `services/api/src/modules/<slug>/{mod,domain,service,routes}.rs`
- `services/migrations/<next>_<slug>_slice.sql` (`FORCE ROW LEVEL SECURITY`)
- `apps/web/src/lib/features/<slug>/<Pascal>Workspace.svelte` (uses canonical `$lib/ui` primitives)
- `docs/slices/<slug>-checklist.md`

Rules:
1. Never import another module directly (`services/api/src/modules/<other>`).
2. Always scope database transactions with `begin_tenant_tx(pool, auth.tenant_id)`.
3. Route AI calls through `AiUseCaseRegistry` + `/api/v1/ai/complete`.
4. Run `pnpm test` to verify all guardrails before committing.
