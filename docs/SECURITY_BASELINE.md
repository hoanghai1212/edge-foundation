# Security Baseline

Every invariant below is enforced automatically by `pnpm test` (`scripts/arch-guardrails.test.ts`, `scripts/sec-guardrails.test.ts`, and `cargo clippy -- -D warnings`):

1. **Zero-Trust Edge <-> Domain HMAC:** Every proxied request carries `x-gw-signature` over method, path+query, body SHA-256, timestamp, nonce, tenant ID, subject, and sorted permissions. Fail-closed on missing secret or expired timestamp (>60s).
2. **Constant-Time Secret Comparison & CSPRNG:** `timingSafeEqualStrings` hashes both inputs to SHA-256 before constant-time comparison; tokens/nonces use Web Crypto `getRandomValues`. Zero `Math.random()`.
3. **PostgreSQL Defense-in-Depth:** Separate `app_migrator` vs DML-only `app_svc` roles, statement/lock/idle timeouts, `FORCE ROW LEVEL SECURITY` (`begin_tenant_tx`), append-only `audit_events` (`ERRCODE '42501'`), and TLS enforced on non-loopback production hosts.
4. **Edge Hardening:** Strict CSP, HSTS, `X-Content-Type-Options: nosniff`, `COOP`/`CORP`, fixed-window rate limiter on AI routes, explicit `onError` JSON responses (never `passThroughOnException`), and path-traversal checks on `/api/v1/storage/*`.
5. **Single AI Gateway & PII Redaction:** All AI traffic passes through `AiPort` with registered use cases and regex PII/token redaction before leaving the trust boundary.
6. **Container & Network Isolation:** Non-root `USER` and `HEALTHCHECK` in every Dockerfile; `cap_drop: [ALL]`, `no-new-privileges:true`, internal `mesh-net`/`data-net`, and zero host database ports in `docker-compose.exit.yml`.
