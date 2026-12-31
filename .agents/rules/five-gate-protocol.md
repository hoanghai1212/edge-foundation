# 5-Gate Engineering Protocol (`edge-foundation`)

Distilled from production lessons building `erp-core`:

1. **Gate 1 — Zero-Memory Source Verification:**
   - Never write env var names, header formats, route paths, or binding shapes from memory. Always read the defining code (`packages/security`, `packages/platform-ports`, `services/crates/*`, `wrangler.jsonc`) first.
2. **Gate 2 — Clean-Room Build & Dual-Target Safety:**
   - Always test clean builds for BOTH deployment modes (`DEPLOY_TARGET=cloudflare` and `DEPLOY_TARGET=node`), run `svelte-kit sync` before Svelte builds, and keep `CARGO_PROFILE_RELEASE_LTO=off` + bounded `CARGO_BUILD_JOBS=2` in Rust Dockerfiles to prevent VM OOM.
3. **Gate 3 — Cross-Runtime E2E Smoke:**
   - Mocked unit tests do not catch TS Gateway ↔ Rust Domain HMAC drift or header normalization bugs. Run the live smoke check between `edge-gateway` and `services/api` whenever auth, HMAC headers, proxy routing, or Compose files change.
4. **Gate 4 — Small Green Milestones:**
   - Build one cohesive layer at a time (Ports → Security → Adapters → Gateway → Domain → Web → Infra), verify it passes gates, and commit locally before starting the next.
5. **Gate 5 — Turn Every Bug Into a Guardrail:**
   - Every cross-layer mismatch (lock-in import, env key typo, missing `nodejs_compat`, bypassed UI primitive) becomes a deterministic test in `scripts/arch-guardrails.test.ts` or `scripts/sec-guardrails.test.ts` wired into `pnpm test`.
