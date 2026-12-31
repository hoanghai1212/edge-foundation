---
name: add-portable-adapter
description: Add a new infrastructure capability to edge-foundation following the mandatory Cloudflare-first + Node/Self-hosted Escape-Hatch dual-adapter pattern.
---

# Add Portable Adapter Skill

Never add a Cloudflare binding directly to routes or domain code. Ship both sides together:

1. **Define the port (`packages/platform-ports/src/index.ts`):**
   - Add a vendor-neutral TypeScript interface (pure Web Standards — no `cloudflare:*` or `node:*` imports).
   - Add the field to `RuntimePorts`.
2. **Implement Cloudflare adapter (`packages/adapters-cloudflare/src/index.ts`):**
   - Use direct bindings (`env.<BINDING>`), never the Cloudflare REST API.
   - Stream large payloads (`ReadableStream`); never destructure `ctx`.
   - Wire into `createCloudflarePorts(env, ctx)` and add binding comments to `apps/edge-gateway/wrangler.jsonc` + `infra/cloudflare/setup-cf.sh`.
3. **Implement Escape-Hatch adapter (`packages/adapters-node/src/index.ts`):**
   - Provide an `InMemory*` implementation (for zero-dependency dev/test) AND a real self-hosted implementation (S3/Valkey/HTTP/OpenAI-compat).
   - Wire into `createNodePorts(env)` and document env vars in `.env.example` + `infra/docker/docker-compose.exit.yml`.
4. **Update Exit Runbook & Tests:**
   - Add cutover steps in `docs/EXIT_CLOUDFLARE_RUNBOOK.md`.
   - Add unit tests in both `packages/adapters-cloudflare/tests/` and `packages/adapters-node/tests/`.
5. **Verify:**
   ```bash
   pnpm test
   ```
   Ensure `test:arch` confirms zero Cloudflare lock-in leaked outside `adapters-cloudflare/` and `entry.cloudflare.ts`.
