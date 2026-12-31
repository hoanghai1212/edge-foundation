import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { CONTROL_BY_ID } from '../lib/controls-catalog.mjs';
import { safeReadText, stripJsonComments, walkRepoFiles } from '../lib/fs-walk.mjs';
import { createControlResult, createFinding } from '../lib/types.mjs';

function makeFinding(id, message, file) {
  const meta = CONTROL_BY_ID.get(id);
  return createFinding({
    controlId: id,
    pillar: 'infra',
    severity: meta?.severity ?? 'HIGH',
    title: meta?.title ?? id,
    message,
    file,
    cwe: meta?.cwe,
    remediation: meta?.remediation
  });
}

export async function runInfraScanner({ rootDir }) {
  const files = walkRepoFiles(rootDir);
  const findings = [];
  const controls = [];

  // SEC-DOCKER-001: every Dockerfile has non-root USER and HEALTHCHECK
  const dockerfiles = files.filter((f) => f.endsWith('Dockerfile') || /(?:^|\/)Dockerfile\./.test(f));
  let dockerFails = 0;
  for (const rel of dockerfiles) {
    const content = safeReadText(resolve(rootDir, rel)) ?? '';
    const userMatch = content.match(/^USER\s+(\S+)/m);
    if (!userMatch || userMatch[1] === 'root' || userMatch[1] === '0') {
      dockerFails += 1;
      findings.push(makeFinding('SEC-DOCKER-001', `${rel} must define a non-root USER`, rel));
    }
    if (!/^HEALTHCHECK\s+/m.test(content)) {
      dockerFails += 1;
      findings.push(makeFinding('SEC-DOCKER-001', `${rel} must define a HEALTHCHECK`, rel));
    }
  }
  controls.push(
    createControlResult({
      id: 'SEC-DOCKER-001',
      pillar: 'infra',
      status: dockerfiles.length > 0 && dockerFails === 0 ? 'PASS' : 'FAIL',
      detail: dockerFails === 0 ? `${dockerfiles.length} Dockerfile(s) enforce non-root USER & HEALTHCHECK` : `${dockerFails} violation(s)`,
      findingsCount: dockerFails
    })
  );

  // SEC-DOCKER-002, SEC-NET-001, SEC-NET-002: docker-compose.exit.yml
  const composeRel = 'infra/docker/docker-compose.exit.yml';
  const compose = safeReadText(resolve(rootDir, composeRel)) ?? '';
  if (!compose) {
    findings.push(makeFinding('SEC-DOCKER-002', 'Missing infra/docker/docker-compose.exit.yml', composeRel));
    controls.push(createControlResult({ id: 'SEC-DOCKER-002', pillar: 'infra', status: 'FAIL', detail: 'Missing compose file', findingsCount: 1 }));
    controls.push(createControlResult({ id: 'SEC-NET-001', pillar: 'infra', status: 'FAIL', detail: 'Missing compose file', findingsCount: 1 }));
    controls.push(createControlResult({ id: 'SEC-NET-002', pillar: 'infra', status: 'FAIL', detail: 'Missing compose file', findingsCount: 1 }));
  } else {
    const capDropCount = (compose.match(/cap_drop:/g) ?? []).length;
    const nnpCount = (compose.match(/no-new-privileges:true/g) ?? []).length;
    const docker2Ok = capDropCount >= 6 && nnpCount >= 6;
    if (!docker2Ok) {
      findings.push(makeFinding('SEC-DOCKER-002', `Expected >=6 cap_drop and no-new-privileges:true, found cap_drop=${capDropCount}, no-new-privileges=${nnpCount}`, composeRel));
    }
    controls.push(
      createControlResult({
        id: 'SEC-DOCKER-002',
        pillar: 'infra',
        status: docker2Ok ? 'PASS' : 'FAIL',
        detail: `cap_drop=${capDropCount}, no-new-privileges=${nnpCount}`,
        findingsCount: docker2Ok ? 0 : 1
      })
    );

    const hasMeshInternal = /mesh-net:\s*\n\s*internal:\s*true/.test(compose);
    const hasDataInternal = /data-net:\s*\n\s*internal:\s*true/.test(compose);
    const net1Ok = hasMeshInternal && hasDataInternal;
    if (!net1Ok) {
      findings.push(makeFinding('SEC-NET-001', 'mesh-net and data-net must both set internal: true', composeRel));
    }
    controls.push(
      createControlResult({
        id: 'SEC-NET-001',
        pillar: 'infra',
        status: net1Ok ? 'PASS' : 'FAIL',
        detail: net1Ok ? 'mesh-net and data-net marked internal: true' : 'Internal network flag missing',
        findingsCount: net1Ok ? 0 : 1
      })
    );

    const dbPortRe = /^\s*-\s*["']?[^"'\n]*:(?:5432|6379|4222|9000)(?:\/(?:tcp|udp))?["']?\s*$/m;
    const net2Ok = !dbPortRe.test(compose);
    if (!net2Ok) {
      findings.push(makeFinding('SEC-NET-002', 'Database/cache/queue/storage port exposed on host', composeRel));
    }
    controls.push(
      createControlResult({
        id: 'SEC-NET-002',
        pillar: 'infra',
        status: net2Ok ? 'PASS' : 'FAIL',
        detail: net2Ok ? '0 host DB/cache/queue/S3 ports published' : 'Exposed internal port found',
        findingsCount: net2Ok ? 0 : 1
      })
    );
  }

  // SEC-TRAEFIK-001: Traefik security headers & rate limiting
  const traefikRel = 'infra/traefik/dynamic.yml';
  const traefik = safeReadText(resolve(rootDir, traefikRel)) ?? '';
  const reqTraefik = [
    'frameDeny: true',
    'contentTypeNosniff: true',
    'stsSeconds:',
    'referrerPolicy:',
    'Cross-Origin-Opener-Policy:',
    'Cross-Origin-Resource-Policy:',
    'Permissions-Policy:',
    'rateLimit:'
  ];
  const missingTraefik = reqTraefik.filter((item) => !traefik.includes(item));
  const traefikOk = traefik.length > 0 && missingTraefik.length === 0;
  if (!traefikOk) {
    findings.push(
      makeFinding(
        'SEC-TRAEFIK-001',
        traefik.length === 0 ? 'Missing infra/traefik/dynamic.yml' : `Missing Traefik hardening keys: ${missingTraefik.join(', ')}`,
        traefikRel
      )
    );
  }
  controls.push(
    createControlResult({
      id: 'SEC-TRAEFIK-001',
      pillar: 'infra',
      status: traefikOk ? 'PASS' : 'FAIL',
      detail: traefikOk ? 'Headers + rateLimit middleware configured' : 'Missing Traefik hardening',
      findingsCount: traefikOk ? 0 : 1
    })
  );

  // SEC-WRANGLER-001: Wrangler JSONC hygiene
  const tomlConfigs = files.filter((f) => f.endsWith('wrangler.toml'));
  const jsoncConfigs = files.filter((f) => f.endsWith('wrangler.jsonc') || f.endsWith('wrangler.containers.jsonc'));
  let wranglerFails = 0;
  for (const rel of tomlConfigs) {
    wranglerFails += 1;
    findings.push(makeFinding('SEC-WRANGLER-001', 'Use wrangler.jsonc instead of wrangler.toml', rel));
  }
  const secretKeyRe = /(SECRET|PASSWORD|TOKEN|API_KEY|PRIVATE_KEY)/i;
  for (const rel of jsoncConfigs) {
    const raw = safeReadText(resolve(rootDir, rel)) ?? '';
    try {
      const parsed = JSON.parse(stripJsonComments(raw));
      if (!/^\d{4}-\d{2}-\d{2}$/.test(parsed.compatibility_date ?? '')) {
        wranglerFails += 1;
        findings.push(makeFinding('SEC-WRANGLER-001', 'Missing or invalid compatibility_date', rel));
      }
      if (!parsed.compatibility_flags?.includes('nodejs_compat')) {
        wranglerFails += 1;
        findings.push(makeFinding('SEC-WRANGLER-001', 'Missing compatibility_flags: ["nodejs_compat"]', rel));
      }
      if (parsed.observability?.enabled !== true) {
        wranglerFails += 1;
        findings.push(makeFinding('SEC-WRANGLER-001', 'observability.enabled must be true', rel));
      }
      for (const key of Object.keys(parsed.vars ?? {})) {
        if (secretKeyRe.test(key)) {
          wranglerFails += 1;
          findings.push(makeFinding('SEC-WRANGLER-001', `Secret-like key "${key}" found in vars; use wrangler secret put`, rel));
        }
      }
    } catch {
      wranglerFails += 1;
      findings.push(makeFinding('SEC-WRANGLER-001', 'Invalid JSONC syntax', rel));
    }
  }
  controls.push(
    createControlResult({
      id: 'SEC-WRANGLER-001',
      pillar: 'infra',
      status: jsoncConfigs.length > 0 && wranglerFails === 0 ? 'PASS' : 'FAIL',
      detail: wranglerFails === 0 ? `${jsoncConfigs.length} wrangler JSONC file(s) compliant` : `${wranglerFails} issue(s)`,
      findingsCount: wranglerFails
    })
  );

  // SEC-DB-ROLE-001: PostgreSQL role split & hardening
  const rolesSql = safeReadText(resolve(rootDir, 'infra/postgres/init-roles.sql')) ?? '';
  const hardenSql = safeReadText(resolve(rootDir, 'infra/postgres/apply-hardening.sql')) ?? '';
  const dbRoleOk =
    rolesSql.includes('app_migrator') &&
    rolesSql.includes('app_svc') &&
    rolesSql.includes('NOSUPERUSER') &&
    rolesSql.includes('statement_timeout') &&
    rolesSql.includes('lock_timeout') &&
    rolesSql.includes('idle_in_transaction_session_timeout') &&
    /REVOKE\s+CREATE\s+ON\s+SCHEMA\s+public\s+FROM\s+PUBLIC/i.test(rolesSql) &&
    /REVOKE\s+UPDATE,\s*DELETE,\s*TRUNCATE\s+ON\s+public\.audit_events\s+FROM\s+app_svc/i.test(hardenSql);
  if (!dbRoleOk) {
    findings.push(makeFinding('SEC-DB-ROLE-001', 'PostgreSQL role split, timeouts, or immutable audit grants incomplete', 'infra/postgres/init-roles.sql'));
  }
  controls.push(
    createControlResult({
      id: 'SEC-DB-ROLE-001',
      pillar: 'infra',
      status: dbRoleOk ? 'PASS' : 'FAIL',
      detail: dbRoleOk ? 'app_migrator/app_svc split + timeouts + audit revokes present' : 'Incomplete DB role hardening',
      findingsCount: dbRoleOk ? 0 : 1
    })
  );

  // SEC-CI-001: GitHub workflows present & least-privilege permissions
  const hasCi = existsSync(resolve(rootDir, '.github/workflows/ci.yml'));
  const secWfRel = '.github/workflows/security.yml';
  const secWf = safeReadText(resolve(rootDir, secWfRel)) ?? '';
  let ciFails = 0;
  if (!hasCi) {
    ciFails += 1;
    findings.push(makeFinding('SEC-CI-001', 'Missing .github/workflows/ci.yml', '.github/workflows/ci.yml'));
  }
  if (!secWf) {
    ciFails += 1;
    findings.push(makeFinding('SEC-CI-001', 'Missing .github/workflows/security.yml', secWfRel));
  } else {
    if (!/^permissions:/m.test(secWf)) {
      ciFails += 1;
      findings.push(makeFinding('SEC-CI-001', 'security.yml must declare explicit permissions', secWfRel));
    }
    if (/permissions:\s*write-all/i.test(secWf)) {
      ciFails += 1;
      findings.push(makeFinding('SEC-CI-001', 'security.yml must not use permissions: write-all', secWfRel));
    }
  }
  controls.push(
    createControlResult({
      id: 'SEC-CI-001',
      pillar: 'infra',
      status: ciFails === 0 ? 'PASS' : 'FAIL',
      detail: ciFails === 0 ? 'ci.yml & least-privilege security.yml present' : `${ciFails} CI workflow issue(s)`,
      findingsCount: ciFails
    })
  );

  return { pillar: 'infra', controls, findings, tools: [] };
}
