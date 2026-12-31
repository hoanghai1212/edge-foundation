# Security Baseline & 6-Pillar Scan Toolkit

Every security invariant is enforced automatically across both fast unit guardrails (`pnpm test`) and the standalone **6-Pillar Security Scan Toolkit** (`scripts/security/` + `.github/workflows/security.yml`), mapped to **OWASP Top 10:2021**, **OWASP API Security Top 10:2023**, **OWASP ASVS 4.0.3 (L2/L3)**, **OWASP LLM Top 10:2025**, **CWE**, **CIS Docker**, and **SARIF 2.1.0**.

## 1. Core Architectural Invariants

1. **Zero-Trust Edge <-> Domain HMAC:** Every proxied request carries `x-gw-signature` over method, path+query, body SHA-256, timestamp, nonce, tenant ID, subject, and sorted permissions. Fail-closed on missing secret or expired timestamp (>60s).
2. **Constant-Time Secret Comparison & CSPRNG:** `timingSafeEqualStrings` hashes both inputs to SHA-256 before constant-time comparison; tokens/nonces use Web Crypto `getRandomValues`. Zero `Math.random()`.
3. **PostgreSQL Defense-in-Depth:** Separate `app_migrator` vs DML-only `app_svc` roles, statement/lock/idle timeouts, `FORCE ROW LEVEL SECURITY` (`begin_tenant_tx`), append-only `audit_events` (`ERRCODE '42501'`), and TLS enforced on non-loopback production hosts.
4. **Edge Hardening:** Strict CSP, HSTS, `X-Content-Type-Options: nosniff`, `COOP`/`CORP`, `Permissions-Policy`, `Cache-Control: no-store` on `/api/*`, allowlist CORS, fixed-window rate limiter on AI routes, circuit breaker on domain proxy, explicit `onError` JSON responses (never `passThroughOnException`), and path-traversal checks on `/api/v1/storage/*`.
5. **Single AI Gateway & PII Redaction:** All AI traffic passes through `AiPort` with registered use cases, length/token caps, regex PII/token redaction before leaving the trust boundary, and metadata-only audit events (`ai.completion.recorded`).
6. **Container & Network Isolation:** Non-root `USER` and `HEALTHCHECK` in every Dockerfile; `cap_drop: [ALL]`, `no-new-privileges:true`, internal `mesh-net`/`data-net`, and zero host database ports in `docker-compose.exit.yml`.

## 2. Six-Pillar Security Scan Toolkit

The toolkit runs with **zero required external npm dependencies** and automatically augments itself when optional OSS binaries (`gitleaks`, `semgrep`, `cargo-audit`, `cargo-deny`, `trivy`) are installed on `PATH`.

| Pillar | Command | Scope |
| --- | --- | --- |
| **Static, Secret & SAST** (`static`) | `pnpm run sec:static` | Regex secret scan, tracked secret files, `Math.random()`, constant-time crypto, `unsafe` Rust, `CorsLayer::permissive()`, `format!` SQLi, frontend XSS/eval sinks, `passThroughOnException()`, secret logging, plus optional **`gitleaks`** & **`semgrep`**. |
| **Infra, Docker & DB** (`infra`) | `pnpm run sec:infra` | Non-root `USER` + `HEALTHCHECK`, `cap_drop: [ALL]` + `no-new-privileges:true`, internal `mesh-net`/`data-net`, zero host DB ports, Traefik headers/rate-limit, Wrangler JSONC hygiene, Postgres role split, least-privilege CI workflow. |
| **Supply Chain & CVE** (`deps`) | `pnpm run sec:deps` | Lockfile presence (`pnpm-lock.yaml`, `services/Cargo.lock`), zero wildcard/`latest` versions, `pnpm audit --audit-level=high` (auto-skips offline), plus optional **`cargo-audit`**, **`cargo-deny`**, & **`trivy`**. |
| **Deep OWASP** (`owasp`) | `pnpm run sec:owasp` | `VerifiedAuthContext` on domain routes, `FORCE ROW LEVEL SECURITY` on tenant tables, fail-closed HMAC, body limit/rate limit/circuit breaker, headers/CORS/`no-store`, path traversal, Postgres TLS & timeouts, Zod validation, zero runtime `child_process`, immutable `audit_events` (`42501`), SSRF guard, Single AI Gateway, PII redaction, metadata-only AI audit events. |
| **Verify Harness** (`verify`) | `pnpm run sec:verify` | Runs `sec-guardrails.test.ts`, `arch-guardrails.test.ts`, `@edge-foundation/security` tests, and `cargo test --workspace`. |
| **Live Defensive Probe** (`probe`) | `pnpm run sec:probe` | Loopback-safe probe verifying live security headers, `Cache-Control: no-store`, CORS origin rejection, path traversal `400`/`404`, AI rejection without disclosure leaks, 404 hygiene, and Rust API `401` on unsigned/forged/expired HMAC. |

## 3. Commands & Shift-Left Workflow

```bash
# Install shift-left Git pre-commit hook (blocks secrets, XSS, SQLi, unsafe Rust, Math.random)
pnpm run sec:install-hook

# Run full 6-pillar report -> .sec-reports/security-report.{json,md,sarif}
pnpm run sec:report

# Enforce threshold gate in CI or locally (default: --fail-on high)
pnpm run sec:all -- --fail-on high

# Fast zero-external secret & static check
pnpm run sec:secrets

# Generate CycloneDX 1.5 SBOM (uses Trivy when available, falls back to lockfile parser)
pnpm run sec:sbom

# Scan Dockerfiles & Compose IaC (and optional image ref with Trivy)
pnpm run sec:images
node scripts/security/sec-images.mjs --image my-app:latest

# Run live defensive probe against local Edge Gateway + Rust API
pnpm run sec:probe -- --require-live --base-url http://127.0.0.1:8787 --api-url http://127.0.0.1:8080
```

## 4. CLI Flags (`scripts/security/sec-cli.mjs`)

- `--pillars <csv|all>`: select pillars (`static,infra,deps,owasp,verify,probe`, default `all`).
- `--format <json|md|sarif|all>`: output format(s) (default `all`).
- `--out <dir>`: output directory (default `.sec-reports`, gitignored).
- `--fail-on <critical|high|medium|low|none>`: exit code `1` threshold (default `high`).
- `--base-url <url>` / `--api-url <url>`: live probe targets (default `http://127.0.0.1:8787` and `http://127.0.0.1:8080`).
- `--require-live`: fail `HIGH` if probe target is offline.
- `--allow-remote`: allow probing non-loopback hosts (authorized staging only).
- `--skip-external`: skip optional OSS binaries and network audits.
- `--skip-verify`: skip `verify` harness commands.
- `--offline`: skip network-bound CVE audits.

## 5. GitHub Code Scanning Integration

`.github/workflows/security.yml` runs on every push to `main`, pull request, weekly cron (`0 2 * * 1`), and manual dispatch:
1. Runs `pnpm run test:sec` (static guardrails + toolkit self-tests).
2. Generates `.sec-reports/security-report.{json,md,sarif}`, CycloneDX SBOM (`sbom.cdx.json`), and `images-report.json`.
3. Uploads `.sec-reports/` as a build artifact and submits `security-report.sarif` to **GitHub Code Scanning (Security tab)**.
4. Enforces the configurable `--fail-on` severity threshold gate.
