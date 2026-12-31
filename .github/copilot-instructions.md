# GitHub Copilot Instructions (`edge-foundation`)

Follow [AGENTS.md](../AGENTS.md) and [docs/AI_AGENT_PLAYBOOK.md](../docs/AI_AGENT_PLAYBOOK.md) as the single source of truth:
- Keep business logic vendor-neutral: never import `cloudflare:*`, `KVNamespace`, `R2Bucket`, `Hyperdrive`, or `MessageBatch` outside `packages/adapters-cloudflare/` and `apps/edge-gateway/src/entry.cloudflare.ts`.
- Never cross-import between `services/api/src/modules/*`; route all AI calls through `AiPort` (`/api/v1/ai/complete`).
- Use `#lib/ui/index.js` (or `../../ui/index.js`) primitives in Svelte 5 `*Workspace.svelte` files (`#lib/*`, not `$lib/*`).
- Verify changes with `pnpm test` and `pnpm run build:web:cf && pnpm run build:web:node`.
