import { resolve } from 'node:path';
import { CONTROL_BY_ID } from '../lib/controls-catalog.mjs';
import { findLineNumber, safeReadText, walkRepoFiles } from '../lib/fs-walk.mjs';
import { createControlResult, createFinding } from '../lib/types.mjs';

function makeFinding(id, message, file, line) {
  const meta = CONTROL_BY_ID.get(id);
  return createFinding({
    controlId: id,
    pillar: 'owasp',
    severity: meta?.severity ?? 'HIGH',
    title: meta?.title ?? id,
    message,
    file,
    line,
    cwe: meta?.cwe,
    remediation: meta?.remediation
  });
}

function parseSqlTablesWithTenantId(sql) {
  const tables = [];
  const createRe = /CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?(?:public\.)?([a-z_][a-z0-9_]*)\s*\(([\s\S]*?)\);/gi;
  let m;
  while ((m = createRe.exec(sql)) !== null) {
    const name = m[1];
    const body = m[2];
    if (/\btenant_id\b/i.test(body)) {
      tables.push(name);
    }
  }
  return tables;
}

export async function runOwaspDeepScanner({ rootDir }) {
  const files = walkRepoFiles(rootDir);
  const findings = [];
  const controls = [];

  // SEC-OWASP-API1-001: every route handler in services/api/src/modules/*/routes.rs extracts VerifiedAuthContext
  const routeFiles = files.filter((f) => /^services\/api\/src\/modules\/[^/]+\/routes\.rs$/.test(f));
  let api1RouteFails = 0;
  for (const rel of routeFiles) {
    const content = safeReadText(resolve(rootDir, rel)) ?? '';
    const fnRe = /async\s+fn\s+([a-z0-9_]+)\s*\(([\s\S]*?)\)\s*->/g;
    let m;
    while ((m = fnRe.exec(content)) !== null) {
      const fnName = m[1];
      const params = m[2];
      if (!params.includes('VerifiedAuthContext')) {
        api1RouteFails += 1;
        findings.push(
          makeFinding('SEC-OWASP-API1-001', `Handler "${fnName}" does not extract VerifiedAuthContext`, rel, findLineNumber(content, m.index))
        );
      }
    }
  }
  controls.push(
    createControlResult({
      id: 'SEC-OWASP-API1-001',
      pillar: 'owasp',
      status: api1RouteFails === 0 && routeFiles.length > 0 ? 'PASS' : 'FAIL',
      detail: api1RouteFails === 0 ? `${routeFiles.length} route module(s) enforce VerifiedAuthContext` : `${api1RouteFails} unprotected handler(s)`,
      findingsCount: api1RouteFails
    })
  );

  // SEC-OWASP-API1-002: tenant-scoped SQL tables enforce ENABLE + FORCE ROW LEVEL SECURITY
  const kernelExempt = new Set(['event_outbox', 'audit_events']);
  const sqlFiles = files.filter((f) => f.startsWith('services/migrations/') && f.endsWith('.sql'));
  const combinedSql = sqlFiles.map((rel) => safeReadText(resolve(rootDir, rel)) ?? '').join('\n');
  let rlsFails = 0;
  let tenantTableCount = 0;
  for (const rel of sqlFiles) {
    const sql = safeReadText(resolve(rootDir, rel)) ?? '';
    const tables = parseSqlTablesWithTenantId(sql);
    for (const table of tables) {
      if (kernelExempt.has(table)) continue;
      tenantTableCount += 1;
      const sqlLower = combinedSql.toLowerCase();
      const tblLower = table.toLowerCase();
      const hasEnable =
        sqlLower.includes(`alter table public.${tblLower} enable row level security`) ||
        sqlLower.includes(`alter table ${tblLower} enable row level security`);
      const hasForce =
        sqlLower.includes(`alter table public.${tblLower} force row level security`) ||
        sqlLower.includes(`alter table ${tblLower} force row level security`);
      const hasPolicy =
        (sqlLower.includes(`on public.${tblLower}`) || sqlLower.includes(`on ${tblLower}`)) &&
        sqlLower.includes('create policy') &&
        sqlLower.includes('app.tenant_id');
      if (!hasEnable || !hasForce || !hasPolicy) {
        rlsFails += 1;
        findings.push(
          makeFinding('SEC-OWASP-API1-002', `Tenant table "${table}" missing ENABLE/FORCE ROW LEVEL SECURITY or app.tenant_id policy`, rel)
        );
      }
    }
  }
  controls.push(
    createControlResult({
      id: 'SEC-OWASP-API1-002',
      pillar: 'owasp',
      status: rlsFails === 0 ? 'PASS' : 'FAIL',
      detail: rlsFails === 0 ? `${tenantTableCount} tenant table(s) enforce FORCE RLS` : `${rlsFails} table(s) missing FORCE RLS`,
      findingsCount: rlsFails
    })
  );

  // SEC-OWASP-API2-001: Rust API verifies gateway trust & fail-closed
  const apiLib = safeReadText(resolve(rootDir, 'services/api/src/lib.rs')) ?? '';
  const gwTrust = safeReadText(resolve(rootDir, 'services/api/src/middleware/gateway_trust.rs')) ?? '';
  const apiMain = safeReadText(resolve(rootDir, 'services/api/src/main.rs')) ?? '';
  const hasRouteLayer = apiLib.includes('route_layer(') && apiLib.includes('verify_gateway_trust');
  const hasFailClosed = gwTrust.includes('fail-closed') || gwTrust.includes('AppError::Unauthorized');
  const insecureDefault = /ALLOW_INSECURE_DEV_BYPASS.*unwrap_or\(\s*"true"/i.test(apiMain + gwTrust);
  const api2RsOk = hasRouteLayer && hasFailClosed && !insecureDefault;
  if (!api2RsOk) {
    findings.push(makeFinding('SEC-OWASP-API2-001', 'Rust API missing verify_gateway_trust route_layer, fail-closed branch, or defaults dev bypass to true', 'services/api/src/lib.rs'));
  }
  controls.push(
    createControlResult({
      id: 'SEC-OWASP-API2-001',
      pillar: 'owasp',
      status: api2RsOk ? 'PASS' : 'FAIL',
      detail: api2RsOk ? 'verify_gateway_trust enforced fail-closed' : 'Gateway trust check incomplete',
      findingsCount: api2RsOk ? 0 : 1
    })
  );

  // SEC-OWASP-API2-002: Edge Gateway signs upstream & fails closed when secret missing
  const gwApp = safeReadText(resolve(rootDir, 'apps/edge-gateway/src/app.ts')) ?? '';
  const api2TsOk = gwApp.includes('GATEWAY_MISCONFIGURED') && gwApp.includes('signGatewayHeaders(');
  if (!api2TsOk) {
    findings.push(makeFinding('SEC-OWASP-API2-002', 'Edge Gateway missing fail-closed secret check or signGatewayHeaders', 'apps/edge-gateway/src/app.ts'));
  }
  controls.push(
    createControlResult({
      id: 'SEC-OWASP-API2-002',
      pillar: 'owasp',
      status: api2TsOk ? 'PASS' : 'FAIL',
      detail: api2TsOk ? 'Fail-closed secret check + HMAC signing active' : 'Missing fail-closed HMAC check',
      findingsCount: api2TsOk ? 0 : 1
    })
  );

  // SEC-OWASP-API4-001: body limit, rate limiter, circuit breaker
  const hasBodyLimit = apiLib.includes('DefaultBodyLimit::max(');
  const hasRateLimiter = gwApp.includes('FixedWindowRateLimiter');
  const hasCircuitBreaker = gwApp.includes('CircuitBreaker') && gwApp.includes('breaker.canExecute()');
  const api4Ok = hasBodyLimit && hasRateLimiter && hasCircuitBreaker;
  if (!api4Ok) {
    findings.push(makeFinding('SEC-OWASP-API4-001', 'Missing DefaultBodyLimit, FixedWindowRateLimiter, or CircuitBreaker', 'apps/edge-gateway/src/app.ts'));
  }
  controls.push(
    createControlResult({
      id: 'SEC-OWASP-API4-001',
      pillar: 'owasp',
      status: api4Ok ? 'PASS' : 'FAIL',
      detail: api4Ok ? 'Body limit + rate limiter + circuit breaker active' : 'Missing DoS/rate protection',
      findingsCount: api4Ok ? 0 : 1
    })
  );

  // SEC-OWASP-API8-001: security headers + strict CORS allowlist + Cache-Control: no-store
  const secPkg = safeReadText(resolve(rootDir, 'packages/security/src/index.ts')) ?? '';
  const requiredHeaders = [
    'Content-Security-Policy',
    'frame-ancestors',
    "object-src 'none'",
    'X-Content-Type-Options',
    'Referrer-Policy',
    'Cross-Origin-Opener-Policy',
    'Cross-Origin-Resource-Policy',
    'Permissions-Policy',
    'Strict-Transport-Security'
  ];
  const missingHeaders = requiredHeaders.filter((h) => !secPkg.includes(h));
  const hasAllowlistCors = gwApp.includes('resolveCorsOrigin(');
  const hasNoStore = gwApp.includes('"Cache-Control", "no-store"') || gwApp.includes("'Cache-Control', 'no-store'");
  const api8Ok = missingHeaders.length === 0 && hasAllowlistCors && hasNoStore;
  if (!api8Ok) {
    if (missingHeaders.length > 0) {
      findings.push(makeFinding('SEC-OWASP-API8-001', `Missing security headers in createSecurityHeaders: ${missingHeaders.join(', ')}`, 'packages/security/src/index.ts'));
    }
    if (!hasAllowlistCors) {
      findings.push(makeFinding('SEC-OWASP-API8-001', 'Edge Gateway missing strict CORS allowlist', 'apps/edge-gateway/src/app.ts'));
    }
    if (!hasNoStore) {
      findings.push(makeFinding('SEC-OWASP-API8-001', 'Edge Gateway missing Cache-Control: no-store on /api/* responses', 'apps/edge-gateway/src/app.ts'));
    }
  }
  controls.push(
    createControlResult({
      id: 'SEC-OWASP-API8-001',
      pillar: 'owasp',
      status: api8Ok ? 'PASS' : 'FAIL',
      detail: api8Ok ? 'All security headers, CORS allowlist & no-store enforced' : 'Header/CORS/cache misconfig',
      findingsCount: api8Ok ? 0 : (missingHeaders.length > 0 ? 1 : 0) + (hasAllowlistCors ? 0 : 1) + (hasNoStore ? 0 : 1)
    })
  );

  // SEC-OWASP-A01-001: storage key path traversal validation
  const traversalOk =
    gwApp.includes('isSafeStorageKey(') &&
    gwApp.includes('".."') &&
    gwApp.includes('"/"') &&
    gwApp.includes('"\\\\"');
  if (!traversalOk) {
    findings.push(makeFinding('SEC-OWASP-A01-001', 'Storage routes missing path traversal validation', 'apps/edge-gateway/src/app.ts'));
  }
  controls.push(
    createControlResult({
      id: 'SEC-OWASP-A01-001',
      pillar: 'owasp',
      status: traversalOk ? 'PASS' : 'FAIL',
      detail: traversalOk ? 'isSafeStorageKey blocks .., /, and \\' : 'Missing path traversal guard',
      findingsCount: traversalOk ? 0 : 1
    })
  );

  // SEC-OWASP-A02-001: Postgres TLS & timeouts
  const dbLib = safeReadText(resolve(rootDir, 'services/crates/foundation-db/src/lib.rs')) ?? '';
  const dbTlsOk =
    dbLib.includes('PgSslMode::Require') &&
    dbLib.includes('PgSslMode::VerifyCa') &&
    dbLib.includes('acquire_timeout(') &&
    dbLib.includes('idle_timeout(') &&
    dbLib.includes('max_lifetime(');
  if (!dbTlsOk) {
    findings.push(makeFinding('SEC-OWASP-A02-001', 'foundation-db missing TLS mode enforcement or pool timeouts', 'services/crates/foundation-db/src/lib.rs'));
  }
  controls.push(
    createControlResult({
      id: 'SEC-OWASP-A02-001',
      pillar: 'owasp',
      status: dbTlsOk ? 'PASS' : 'FAIL',
      detail: dbTlsOk ? 'PgSslMode::Require/VerifyCa and pool timeouts configured' : 'DB TLS/timeout gap',
      findingsCount: dbTlsOk ? 0 : 1
    })
  );

  // SEC-OWASP-A03-001: Zod validation & zero child_process in runtime apps/packages
  let a03Fails = 0;
  if (!gwApp.includes('safeParse(')) {
    a03Fails += 1;
    findings.push(makeFinding('SEC-OWASP-A03-001', 'Edge Gateway missing Zod safeParse validation', 'apps/edge-gateway/src/app.ts'));
  }
  for (const rel of files) {
    if (!rel.startsWith('apps/') && !rel.startsWith('packages/')) continue;
    if (!/\.(?:ts|js|mjs)$/.test(rel) || rel.includes('/tests/') || rel.endsWith('.test.ts')) continue;
    const content = safeReadText(resolve(rootDir, rel)) ?? '';
    const match = /(?:node:)?child_process|\b(?:execSync|spawnSync)\s*\(/.exec(content);
    if (match) {
      a03Fails += 1;
      findings.push(makeFinding('SEC-OWASP-A03-001', 'child_process usage in runtime app/package code', rel, findLineNumber(content, match.index)));
    }
  }
  controls.push(
    createControlResult({
      id: 'SEC-OWASP-A03-001',
      pillar: 'owasp',
      status: a03Fails === 0 ? 'PASS' : 'FAIL',
      detail: a03Fails === 0 ? 'Zod validation active, 0 child_process calls in runtime' : `${a03Fails} violation(s)`,
      findingsCount: a03Fails
    })
  );

  // SEC-OWASP-A09-001: immutable audit_events trigger (ERRCODE 42501)
  const kernelSql = safeReadText(resolve(rootDir, 'services/migrations/0001_foundation_kernel.sql')) ?? '';
  const auditImmutableOk =
    kernelSql.includes('prevent_audit_mutation') &&
    /ERRCODE\s*=\s*'42501'/.test(kernelSql) &&
    /BEFORE\s+UPDATE\s+OR\s+DELETE\s+ON\s+public\.audit_events/i.test(kernelSql);
  if (!auditImmutableOk) {
    findings.push(makeFinding('SEC-OWASP-A09-001', 'Missing immutable audit_events trigger raising ERRCODE 42501', 'services/migrations/0001_foundation_kernel.sql'));
  }
  controls.push(
    createControlResult({
      id: 'SEC-OWASP-A09-001',
      pillar: 'owasp',
      status: auditImmutableOk ? 'PASS' : 'FAIL',
      detail: auditImmutableOk ? 'audit_events trigger enforces append-only (42501)' : 'Missing immutability trigger',
      findingsCount: auditImmutableOk ? 0 : 1
    })
  );

  // SEC-OWASP-A10-001: SSRF check (no fetch directly using raw query/body url)
  const ssrfRe = /\bfetch\s*\(\s*(?:c\.req\.query|url\.searchParams\.get|rawBody\??\.url|body\??\.url|parsed\.data\.url)/g;
  let ssrfFails = 0;
  for (const rel of files) {
    if (!rel.startsWith('apps/edge-gateway/src/') && !rel.startsWith('apps/web/src/')) continue;
    if (!/\.(?:ts|js|svelte)$/.test(rel)) continue;
    const content = safeReadText(resolve(rootDir, rel)) ?? '';
    ssrfRe.lastIndex = 0;
    let m;
    while ((m = ssrfRe.exec(content)) !== null) {
      ssrfFails += 1;
      findings.push(makeFinding('SEC-OWASP-A10-001', 'Potential SSRF: fetch() consumes unvalidated request URL', rel, findLineNumber(content, m.index)));
    }
  }
  controls.push(
    createControlResult({
      id: 'SEC-OWASP-A10-001',
      pillar: 'owasp',
      status: ssrfFails === 0 ? 'PASS' : 'FAIL',
      detail: ssrfFails === 0 ? '0 unvalidated outbound fetch URL sinks' : `${ssrfFails} potential SSRF sink(s)`,
      findingsCount: ssrfFails
    })
  );

  // SEC-OWASP-LLM01-001: Single AI Gateway with use-case allowlist and token/prompt caps
  const directAiRe = /(?:api\.openai\.com|api\.anthropic\.com|11434\/api|from\s+['"](?:openai|@anthropic-ai\/sdk)['"])/;
  let llm1Fails = 0;
  for (const rel of files) {
    if (!rel.startsWith('services/api/src/modules/') && rel !== 'apps/edge-gateway/src/app.ts') continue;
    const content = safeReadText(resolve(rootDir, rel)) ?? '';
    if (directAiRe.test(content)) {
      llm1Fails += 1;
      findings.push(makeFinding('SEC-OWASP-LLM01-001', 'Direct LLM SDK or provider endpoint bypassed Single AI Gateway', rel));
    }
  }
  if (!gwApp.includes('ports.ai.getUseCase(') || !gwApp.includes('max(16_000)') || !gwApp.includes('max(4096)')) {
    llm1Fails += 1;
    findings.push(makeFinding('SEC-OWASP-LLM01-001', 'AI gateway missing use-case allowlist or prompt/maxTokens caps', 'apps/edge-gateway/src/app.ts'));
  }
  controls.push(
    createControlResult({
      id: 'SEC-OWASP-LLM01-001',
      pillar: 'owasp',
      status: llm1Fails === 0 ? 'PASS' : 'FAIL',
      detail: llm1Fails === 0 ? 'Single AI Gateway + allowlist + caps enforced' : `${llm1Fails} violation(s)`,
      findingsCount: llm1Fails
    })
  );

  // SEC-OWASP-LLM02-001: PII/token redaction in AI adapters
  const cfAdapter = safeReadText(resolve(rootDir, 'packages/adapters-cloudflare/src/index.ts')) ?? '';
  const nodeAdapter = safeReadText(resolve(rootDir, 'packages/adapters-node/src/index.ts')) ?? '';
  const hasRedactionFn =
    secPkg.includes('redactSensitiveText') &&
    secPkg.includes('REDACTED_TOKEN') &&
    secPkg.includes('REDACTED_API_KEY') &&
    secPkg.includes('REDACTED_EMAIL') &&
    secPkg.includes('REDACTED_CARD');
  const llm2Ok = hasRedactionFn && cfAdapter.includes('redactSensitiveText(') && nodeAdapter.includes('redactSensitiveText(');
  if (!llm2Ok) {
    findings.push(makeFinding('SEC-OWASP-LLM02-001', 'AI adapters or security package missing PII/token redaction', 'packages/security/src/index.ts'));
  }
  controls.push(
    createControlResult({
      id: 'SEC-OWASP-LLM02-001',
      pillar: 'owasp',
      status: llm2Ok ? 'PASS' : 'FAIL',
      detail: llm2Ok ? 'PII/token redaction active in both CF & Node AI adapters' : 'Redaction gap detected',
      findingsCount: llm2Ok ? 0 : 1
    })
  );

  // SEC-OWASP-LLM06-001: AI completion audit event logs metadata only (no raw prompt)
  const eventMatch = /type:\s*"ai\.completion\.recorded"[\s\S]{0,400}?payload:\s*\{([\s\S]*?)\}/.exec(gwApp);
  const llm6Ok = Boolean(eventMatch && !/\bprompt\b|\bsystemPrompt\b/.test(eventMatch[1]));
  if (!llm6Ok) {
    findings.push(makeFinding('SEC-OWASP-LLM06-001', 'ai.completion.recorded audit event missing or leaks raw prompt', 'apps/edge-gateway/src/app.ts'));
  }
  controls.push(
    createControlResult({
      id: 'SEC-OWASP-LLM06-001',
      pillar: 'owasp',
      status: llm6Ok ? 'PASS' : 'FAIL',
      detail: llm6Ok ? 'ai.completion.recorded emits metadata only' : 'Audit payload may include raw prompt',
      findingsCount: llm6Ok ? 0 : 1
    })
  );

  return { pillar: 'owasp', controls, findings, tools: [] };
}
