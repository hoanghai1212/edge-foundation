export const PILLARS = ['static', 'infra', 'deps', 'owasp', 'verify', 'probe'];

export const PILLAR_LABELS = {
  static: 'Static, Secret & SAST',
  infra: 'Infra, Docker & DB Hardening',
  deps: 'Supply Chain & CVE Audit',
  owasp: 'Deep OWASP (API / ASVS / LLM)',
  verify: 'Verify Harness Integration',
  probe: 'Live Defensive Probe'
};

export const CONTROLS_CATALOG = [
  // Pillar 1: Static, Secret & SAST
  {
    id: 'SEC-SECRET-001',
    pillar: 'static',
    title: 'No hardcoded secrets, API tokens, or private keys in source',
    severity: 'CRITICAL',
    cwe: 'CWE-798',
    standards: { owaspTop10: ['A07:2021'], asvs: ['V2.10', 'V14.2'] },
    remediation: 'Remove hardcoded credentials, rotate exposed keys, and inject secrets via runtime secret stores.'
  },
  {
    id: 'SEC-SECRET-002',
    pillar: 'static',
    title: 'No local secret files (.env, .dev.vars, *.pem, *.key) present in repo workspace',
    severity: 'HIGH',
    cwe: 'CWE-540',
    standards: { owaspTop10: ['A05:2021'], asvs: ['V14.2'] },
    remediation: 'Keep secret files gitignored and out of tracked commits; commit only *.example templates.'
  },
  {
    id: 'SEC-CRYPTO-001',
    pillar: 'static',
    title: 'No Math.random() in security, gateway, or adapter code',
    severity: 'HIGH',
    cwe: 'CWE-338',
    standards: { owaspTop10: ['A02:2021'], asvs: ['V6.3'] },
    remediation: 'Use Web Crypto globalThis.crypto.getRandomValues() or generateSecureToken().'
  },
  {
    id: 'SEC-CRYPTO-002',
    pillar: 'static',
    title: 'Constant-time secret and HMAC signature verification',
    severity: 'HIGH',
    cwe: 'CWE-208',
    standards: { owaspTop10: ['A02:2021'], owaspApi: ['API2:2023'], asvs: ['V6.2'] },
    remediation: 'Use SHA-256 + timingSafeEqual in TS and ring::hmac::verify in Rust.'
  },
  {
    id: 'SEC-RUST-001',
    pillar: 'static',
    title: 'Rust workspace forbids unsafe code',
    severity: 'HIGH',
    cwe: 'CWE-242',
    standards: { owaspTop10: ['A06:2021'], asvs: ['V14.2'] },
    remediation: 'Keep unsafe_code = "forbid" in services/Cargo.toml and avoid unsafe blocks.'
  },
  {
    id: 'SEC-RUST-002',
    pillar: 'static',
    title: 'No permissive CORS wildcard layer in Rust services',
    severity: 'HIGH',
    cwe: 'CWE-942',
    standards: { owaspTop10: ['A05:2021'], owaspApi: ['API8:2023'], asvs: ['V14.5'] },
    remediation: 'Avoid CorsLayer::permissive(); enforce explicit origin allowlists at Edge Gateway.'
  },
  {
    id: 'SEC-SQLI-001',
    pillar: 'static',
    title: 'No format!-interpolated SQL queries in Rust services',
    severity: 'CRITICAL',
    cwe: 'CWE-89',
    standards: { owaspTop10: ['A03:2021'], asvs: ['V5.3'] },
    remediation: 'Use parameterized sqlx::query(...).bind(...) statements exclusively.'
  },
  {
    id: 'SEC-XSS-001',
    pillar: 'static',
    title: 'No unsafe DOM injection or dynamic eval sinks in frontend',
    severity: 'HIGH',
    cwe: 'CWE-79',
    standards: { owaspTop10: ['A03:2021'], asvs: ['V5.3'] },
    remediation: 'Avoid {@html}, innerHTML, outerHTML, document.write, eval, and new Function.'
  },
  {
    id: 'SEC-CF-001',
    pillar: 'static',
    title: 'No fail-open passThroughOnException() usage in Edge Workers',
    severity: 'HIGH',
    cwe: 'CWE-636',
    standards: { owaspTop10: ['A05:2021'], asvs: ['V7.4'] },
    remediation: 'Use explicit app.onError handlers returning structured JSON errors.'
  },
  {
    id: 'SEC-LOG-001',
    pillar: 'static',
    title: 'No logging of raw HMAC secrets, signatures, or Authorization headers',
    severity: 'HIGH',
    cwe: 'CWE-532',
    standards: { owaspTop10: ['A09:2021'], asvs: ['V7.1'] },
    remediation: 'Redact tokens, signatures, and credentials before emitting structured logs.'
  },
  {
    id: 'SEC-OSS-GITLEAKS',
    pillar: 'static',
    title: 'External secret scan via gitleaks (optional OSS)',
    severity: 'CRITICAL',
    cwe: 'CWE-798',
    standards: { owaspTop10: ['A07:2021'], asvs: ['V14.2'] },
    remediation: 'Remove and rotate any secrets detected by gitleaks.'
  },
  {
    id: 'SEC-OSS-SEMGREP',
    pillar: 'static',
    title: 'External SAST scan via semgrep (optional OSS)',
    severity: 'HIGH',
    cwe: 'CWE-1021',
    standards: { owaspTop10: ['A03:2021'], asvs: ['V14.2'] },
    remediation: 'Review and remediate Semgrep findings.'
  },

  // Pillar 2: Infra, Docker & DB Hardening
  {
    id: 'SEC-DOCKER-001',
    pillar: 'infra',
    title: 'Every Dockerfile sets a non-root USER and defines HEALTHCHECK',
    severity: 'HIGH',
    cwe: 'CWE-250',
    standards: { owaspTop10: ['A05:2021'], cisDocker: ['CIS-4.1', 'CIS-4.6'] },
    remediation: 'Add a non-root USER instruction and HEALTHCHECK probe to every Dockerfile.'
  },
  {
    id: 'SEC-DOCKER-002',
    pillar: 'infra',
    title: 'Escape-hatch Compose drops all capabilities and sets no-new-privileges',
    severity: 'HIGH',
    cwe: 'CWE-250',
    standards: { owaspTop10: ['A05:2021'], cisDocker: ['CIS-5.3', 'CIS-5.25'] },
    remediation: 'Set cap_drop: [ALL] and security_opt: [no-new-privileges:true] on services.'
  },
  {
    id: 'SEC-NET-001',
    pillar: 'infra',
    title: 'Docker mesh-net and data-net are isolated internal networks',
    severity: 'HIGH',
    cwe: 'CWE-284',
    standards: { owaspTop10: ['A05:2021'], asvs: ['V14.4'], cisDocker: ['CIS-2.1'] },
    remediation: 'Set internal: true on mesh-net and data-net in docker-compose.exit.yml.'
  },
  {
    id: 'SEC-NET-002',
    pillar: 'infra',
    title: 'No database, cache, queue, or object-storage ports published on host',
    severity: 'CRITICAL',
    cwe: 'CWE-668',
    standards: { owaspTop10: ['A05:2021'], owaspApi: ['API8:2023'], cisDocker: ['CIS-5.13'] },
    remediation: 'Keep 5432, 6379, 4222, and 9000 internal to data-net in production compose.'
  },
  {
    id: 'SEC-TRAEFIK-001',
    pillar: 'infra',
    title: 'Traefik dynamic config enforces security headers and API rate limiting',
    severity: 'MEDIUM',
    cwe: 'CWE-693',
    standards: { owaspTop10: ['A05:2021'], owaspApi: ['API4:2023', 'API8:2023'], asvs: ['V14.4'] },
    remediation: 'Enable security-headers (frameDeny, nosniff, HSTS, Referrer, COOP, CORP, Permissions-Policy) and rateLimit.'
  },
  {
    id: 'SEC-WRANGLER-001',
    pillar: 'infra',
    title: 'Wrangler JSONC hygiene (no TOML, nodejs_compat, observability, no secret vars)',
    severity: 'HIGH',
    cwe: 'CWE-16',
    standards: { owaspTop10: ['A05:2021'], asvs: ['V14.2'] },
    remediation: 'Use wrangler.jsonc with compatibility_date, nodejs_compat, observability.enabled=true, and wrangler secret put.'
  },
  {
    id: 'SEC-DB-ROLE-001',
    pillar: 'infra',
    title: 'PostgreSQL migrator/runtime role split, timeouts, and immutable audit privileges',
    severity: 'HIGH',
    cwe: 'CWE-250',
    standards: { owaspTop10: ['A01:2021', 'A09:2021'], asvs: ['V4.1', 'V7.3'] },
    remediation: 'Separate app_migrator and DML-only app_svc, configure timeouts, and revoke UPDATE/DELETE/TRUNCATE on audit_events.'
  },
  {
    id: 'SEC-CI-001',
    pillar: 'infra',
    title: 'GitHub CI and Security workflows exist with least-privilege permissions',
    severity: 'MEDIUM',
    cwe: 'CWE-276',
    standards: { owaspTop10: ['A08:2021'], asvs: ['V14.1'] },
    remediation: 'Define explicit workflow permissions (no write-all) in .github/workflows/security.yml.'
  },

  // Pillar 3: Supply Chain & CVE Audit
  {
    id: 'SEC-SUPPLY-001',
    pillar: 'deps',
    title: 'Deterministic lockfiles present (pnpm-lock.yaml & services/Cargo.lock)',
    severity: 'HIGH',
    cwe: 'CWE-829',
    standards: { owaspTop10: ['A06:2021', 'A08:2021'], asvs: ['V14.2'] },
    remediation: 'Commit both pnpm-lock.yaml and services/Cargo.lock for reproducible builds.'
  },
  {
    id: 'SEC-SUPPLY-002',
    pillar: 'deps',
    title: 'No wildcard (*) or floating latest dependency versions',
    severity: 'MEDIUM',
    cwe: 'CWE-1104',
    standards: { owaspTop10: ['A06:2021'], asvs: ['V14.2'] },
    remediation: 'Pin all npm and Cargo dependency version ranges explicitly.'
  },
  {
    id: 'SEC-DEPS-NPM-001',
    pillar: 'deps',
    title: 'npm dependency vulnerability audit (pnpm audit --audit-level=high)',
    severity: 'HIGH',
    cwe: 'CWE-1395',
    standards: { owaspTop10: ['A06:2021'], asvs: ['V14.2'] },
    remediation: 'Upgrade vulnerable npm packages reported by pnpm audit.'
  },
  {
    id: 'SEC-OSS-CARGO-AUDIT',
    pillar: 'deps',
    title: 'Rust crate advisory audit via cargo-audit (optional OSS)',
    severity: 'HIGH',
    cwe: 'CWE-1395',
    standards: { owaspTop10: ['A06:2021'], asvs: ['V14.2'] },
    remediation: 'Upgrade affected crates reported by cargo audit.'
  },
  {
    id: 'SEC-OSS-CARGO-DENY',
    pillar: 'deps',
    title: 'Rust advisory policy check via cargo-deny (optional OSS)',
    severity: 'HIGH',
    cwe: 'CWE-1395',
    standards: { owaspTop10: ['A06:2021'], asvs: ['V14.2'] },
    remediation: 'Resolve advisories reported by cargo deny check advisories.'
  },
  {
    id: 'SEC-OSS-TRIVY',
    pillar: 'deps',
    title: 'Filesystem vulnerability & misconfig scan via trivy (optional OSS)',
    severity: 'HIGH',
    cwe: 'CWE-1395',
    standards: { owaspTop10: ['A05:2021', 'A06:2021'], cisDocker: ['CIS-4.5'] },
    remediation: 'Address HIGH/CRITICAL vulnerabilities and misconfigurations flagged by Trivy.'
  },

  // Pillar 4: Deep OWASP (Top 10 / API Top 10 / ASVS / LLM Top 10)
  {
    id: 'SEC-OWASP-API1-001',
    pillar: 'owasp',
    title: 'Every domain route handler extracts VerifiedAuthContext (BOLA/BFLA)',
    severity: 'CRITICAL',
    cwe: 'CWE-639',
    standards: { owaspTop10: ['A01:2021'], owaspApi: ['API1:2023', 'API5:2023'], asvs: ['V4.1', 'V4.2'] },
    remediation: 'Extract Extension<VerifiedAuthContext> and check tenant/permission in every domain route.'
  },
  {
    id: 'SEC-OWASP-API1-002',
    pillar: 'owasp',
    title: 'Tenant-scoped SQL tables enforce ENABLE + FORCE ROW LEVEL SECURITY',
    severity: 'CRITICAL',
    cwe: 'CWE-284',
    standards: { owaspTop10: ['A01:2021'], owaspApi: ['API1:2023'], asvs: ['V4.1'] },
    remediation: 'Add ENABLE/FORCE ROW LEVEL SECURITY and tenant policy referencing app.tenant_id.'
  },
  {
    id: 'SEC-OWASP-API2-001',
    pillar: 'owasp',
    title: 'Rust API enforces verify_gateway_trust and fails closed without bypass default',
    severity: 'CRITICAL',
    cwe: 'CWE-306',
    standards: { owaspTop10: ['A07:2021'], owaspApi: ['API2:2023'], asvs: ['V2.1', 'V4.1'] },
    remediation: 'Keep protected routes behind verify_gateway_trust and never default ALLOW_INSECURE_DEV_BYPASS=true.'
  },
  {
    id: 'SEC-OWASP-API2-002',
    pillar: 'owasp',
    title: 'Edge Gateway signs upstream domain requests and fails closed if secret missing',
    severity: 'CRITICAL',
    cwe: 'CWE-345',
    standards: { owaspTop10: ['A07:2021'], owaspApi: ['API2:2023'], asvs: ['V3.5', 'V6.2'] },
    remediation: 'Return GATEWAY_MISCONFIGURED (500) when hmacSecret is empty and sign every call with signGatewayHeaders.'
  },
  {
    id: 'SEC-OWASP-API4-001',
    pillar: 'owasp',
    title: 'Body size limits, rate limiting, and circuit breaker protect APIs',
    severity: 'HIGH',
    cwe: 'CWE-770',
    standards: { owaspTop10: ['A04:2021'], owaspApi: ['API4:2023'], asvs: ['V13.1'] },
    remediation: 'Enforce DefaultBodyLimit in Rust, FixedWindowRateLimiter on AI routes, and CircuitBreaker on upstream proxy.'
  },
  {
    id: 'SEC-OWASP-API8-001',
    pillar: 'owasp',
    title: 'Edge security headers, strict CORS allowlist, and API Cache-Control: no-store',
    severity: 'HIGH',
    cwe: 'CWE-693',
    standards: { owaspTop10: ['A05:2021'], owaspApi: ['API8:2023'], asvs: ['V14.4', 'V14.5'] },
    remediation: 'Apply CSP, nosniff, Referrer-Policy, COOP, CORP, Permissions-Policy, HSTS, allowlist CORS, and no-store on /api/*.'
  },
  {
    id: 'SEC-OWASP-A01-001',
    pillar: 'owasp',
    title: 'Object storage routes validate keys against path traversal',
    severity: 'HIGH',
    cwe: 'CWE-22',
    standards: { owaspTop10: ['A01:2021'], asvs: ['V12.3'] },
    remediation: 'Keep isSafeStorageKey validation blocking "..", leading "/", and backslashes.'
  },
  {
    id: 'SEC-OWASP-A02-001',
    pillar: 'owasp',
    title: 'PostgreSQL pool enforces TLS on remote prod hosts and bounded timeouts',
    severity: 'HIGH',
    cwe: 'CWE-319',
    standards: { owaspTop10: ['A02:2021'], asvs: ['V9.1', 'V9.2'] },
    remediation: 'Maintain PgSslMode::Require/VerifyCa and acquire/idle/max_lifetime timeouts in foundation-db.'
  },
  {
    id: 'SEC-OWASP-A03-001',
    pillar: 'owasp',
    title: 'Strict Zod validation at gateway and zero child_process exec/spawn in runtime',
    severity: 'HIGH',
    cwe: 'CWE-78',
    standards: { owaspTop10: ['A03:2021'], asvs: ['V5.1', 'V5.2'] },
    remediation: 'Validate request payloads with Zod safeParse and avoid shell/process execution in runtime code.'
  },
  {
    id: 'SEC-OWASP-A09-001',
    pillar: 'owasp',
    title: 'Immutable append-only audit_events trigger (ERRCODE 42501)',
    severity: 'HIGH',
    cwe: 'CWE-778',
    standards: { owaspTop10: ['A09:2021'], asvs: ['V7.3'] },
    remediation: 'Keep prevent_audit_mutation trigger active for BEFORE UPDATE OR DELETE on public.audit_events.'
  },
  {
    id: 'SEC-OWASP-A10-001',
    pillar: 'owasp',
    title: 'No direct SSRF fetch from unvalidated request query or body URLs',
    severity: 'HIGH',
    cwe: 'CWE-918',
    standards: { owaspTop10: ['A10:2021'], owaspApi: ['API7:2023'], asvs: ['V12.6'] },
    remediation: 'Restrict outbound fetch calls to configured internal upstreams or validated allowlists.'
  },
  {
    id: 'SEC-OWASP-LLM01-001',
    pillar: 'owasp',
    title: 'Single AI Gateway with use-case allowlist and prompt/token caps',
    severity: 'HIGH',
    cwe: 'CWE-20',
    standards: { owaspTop10: ['A04:2021'], owaspLlm: ['LLM01:2025', 'LLM10:2025'], asvs: ['V5.1'] },
    remediation: 'Route all AI traffic via /api/v1/ai/complete with AiUseCaseRegistry validation and length/token caps.'
  },
  {
    id: 'SEC-OWASP-LLM02-001',
    pillar: 'owasp',
    title: 'AI adapters redact PII, Bearer tokens, API keys, and card numbers',
    severity: 'HIGH',
    cwe: 'CWE-359',
    standards: { owaspTop10: ['A02:2021'], owaspLlm: ['LLM02:2025'], asvs: ['V8.3'] },
    remediation: 'Apply redactSensitiveText before sending prompts through Cloudflare or Node AI adapters.'
  },
  {
    id: 'SEC-OWASP-LLM06-001',
    pillar: 'owasp',
    title: 'AI completion audit events store metadata only (no raw prompt)',
    severity: 'MEDIUM',
    cwe: 'CWE-532',
    standards: { owaspTop10: ['A09:2021'], owaspLlm: ['LLM02:2025', 'LLM06:2025'], asvs: ['V7.1'] },
    remediation: 'Emit only useCaseId, provider, model, redacted flag, and latencyMs in ai.completion.recorded.'
  },

  // Pillar 5: Verify Harness Integration
  {
    id: 'SEC-VERIFY-001',
    pillar: 'verify',
    title: 'Security guardrails test suite passes (scripts/sec-guardrails.test.ts)',
    severity: 'HIGH',
    cwe: 'CWE-693',
    standards: { owaspTop10: ['A05:2021'], asvs: ['V14.1'] },
    remediation: 'Fix failing assertions in node --test scripts/sec-guardrails.test.ts.'
  },
  {
    id: 'SEC-VERIFY-002',
    pillar: 'verify',
    title: 'Architecture guardrails test suite passes (scripts/arch-guardrails.test.ts)',
    severity: 'HIGH',
    cwe: 'CWE-1059',
    standards: { owaspTop10: ['A04:2021'], asvs: ['V1.1'] },
    remediation: 'Fix failing assertions in node --test scripts/arch-guardrails.test.ts.'
  },
  {
    id: 'SEC-VERIFY-003',
    pillar: 'verify',
    title: 'Web Crypto security unit tests pass (@edge-foundation/security)',
    severity: 'HIGH',
    cwe: 'CWE-327',
    standards: { owaspTop10: ['A02:2021'], asvs: ['V6.2'] },
    remediation: 'Fix failing tests in pnpm --filter @edge-foundation/security run test.'
  },
  {
    id: 'SEC-VERIFY-004',
    pillar: 'verify',
    title: 'Rust crypto, auth, RBAC/BOLA & interop workspace tests pass',
    severity: 'HIGH',
    cwe: 'CWE-863',
    standards: { owaspTop10: ['A01:2021', 'A02:2021'], owaspApi: ['API1:2023', 'API5:2023'], asvs: ['V4.1', 'V6.2'] },
    remediation: 'Fix failing tests in cargo test --manifest-path services/Cargo.toml --workspace.'
  },

  // Pillar 6: Live Defensive Probe
  {
    id: 'SEC-PROBE-001',
    pillar: 'probe',
    title: 'Live Edge Gateway serves required security headers',
    severity: 'HIGH',
    cwe: 'CWE-693',
    standards: { owaspTop10: ['A05:2021'], owaspApi: ['API8:2023'], asvs: ['V14.4'] },
    remediation: 'Ensure CSP, X-Content-Type-Options, Referrer-Policy, COOP, CORP, and Permissions-Policy are returned.'
  },
  {
    id: 'SEC-PROBE-002',
    pillar: 'probe',
    title: 'Live API endpoints send Cache-Control: no-store',
    severity: 'MEDIUM',
    cwe: 'CWE-525',
    standards: { owaspTop10: ['A05:2021'], asvs: ['V8.2'] },
    remediation: 'Set Cache-Control: no-store on /api/* responses.'
  },
  {
    id: 'SEC-PROBE-003',
    pillar: 'probe',
    title: 'Live CORS policy rejects untrusted Origin reflection',
    severity: 'HIGH',
    cwe: 'CWE-942',
    standards: { owaspTop10: ['A05:2021'], owaspApi: ['API8:2023'], asvs: ['V14.5'] },
    remediation: 'Never echo unknown Origin headers in Access-Control-Allow-Origin.'
  },
  {
    id: 'SEC-PROBE-004',
    pillar: 'probe',
    title: 'Live storage endpoint rejects encoded path traversal',
    severity: 'HIGH',
    cwe: 'CWE-22',
    standards: { owaspTop10: ['A01:2021'], asvs: ['V12.3'] },
    remediation: 'Ensure traversal payloads return 400 or 404 (never 200).'
  },
  {
    id: 'SEC-PROBE-005',
    pillar: 'probe',
    title: 'Live AI Gateway rejects unregistered useCaseId without error leaks',
    severity: 'MEDIUM',
    cwe: 'CWE-209',
    standards: { owaspTop10: ['A05:2021'], owaspLlm: ['LLM01:2025'], asvs: ['V7.4'] },
    remediation: 'Return 400 JSON error without stack traces or secrets.'
  },
  {
    id: 'SEC-PROBE-006',
    pillar: 'probe',
    title: 'Live error responses do not disclose stack traces or internal URLs',
    severity: 'MEDIUM',
    cwe: 'CWE-209',
    standards: { owaspTop10: ['A05:2021'], asvs: ['V7.4'] },
    remediation: 'Return generic JSON errors on 404/500 responses.'
  },
  {
    id: 'SEC-PROBE-007',
    pillar: 'probe',
    title: 'Live Rust API rejects unsigned, forged, and expired HMAC requests (401)',
    severity: 'CRITICAL',
    cwe: 'CWE-345',
    standards: { owaspTop10: ['A07:2021'], owaspApi: ['API2:2023'], asvs: ['V2.1', 'V3.5'] },
    remediation: 'Ensure GATEWAY_HMAC_SECRET is set and verify_gateway_trust fails closed with 401.'
  }
];

export const CONTROL_BY_ID = new Map(CONTROLS_CATALOG.map((c) => [c.id, c]));
