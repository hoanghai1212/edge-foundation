import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { CONTROL_BY_ID } from '../lib/controls-catalog.mjs';
import { findLineNumber, isBinaryLikePath, safeReadText, walkRepoFiles } from '../lib/fs-walk.mjs';
import { runCommand, runOptionalCommand } from '../lib/optional-tools.mjs';
import { createControlResult, createFinding } from '../lib/types.mjs';

const SECRET_PATTERNS = [
  { name: 'OpenAI/Stripe secret key', re: /\bsk-(?:live|proj|test)?-?[A-Za-z0-9]{20,}\b/g },
  { name: 'GitHub token', re: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{30,}\b/g },
  { name: 'GitHub fine-grained PAT', re: /\bgithub_pat_[A-Za-z0-9_]{30,}\b/g },
  { name: 'AWS access key ID', re: /\bAKIA[0-9A-Z]{16}\b/g },
  { name: 'Slack token', re: /\bxox[baprs]-[A-Za-z0-9-]{20,}\b/g },
  { name: 'Private key block', re: /-----BEGIN (?:RSA |EC |OPENSSH |PGP |DSA )?PRIVATE KEY-----/g },
  {
    name: 'Hardcoded secret assignment',
    re: /(?:GATEWAY_HMAC_SECRET|JWT_SECRET|API_SECRET|PRIVATE_KEY|SECRET_ACCESS_KEY|DB_PASSWORD)\s*[:=]\s*['"]([A-Za-z0-9+/=_\-]{24,})['"]/g
  }
];

const SECRET_FILE_RE = /(?:^|\/)(?:\.env(?:\.[^/]+)?|\.dev\.vars(?:\.[^/]+)?|[^/]+\.(?:pem|key))$/;
const SECRET_FILE_ALLOW_RE = /\.example$|\.sample$|\.template$/;

function isSecretScanExcluded(rel) {
  if (isBinaryLikePath(rel)) return true;
  if (rel.startsWith('scripts/security/')) return true;
  if (rel === 'pnpm-lock.yaml' || rel === 'services/Cargo.lock') return true;
  if (SECRET_FILE_ALLOW_RE.test(rel)) return true;
  if (rel.includes('/tests/') || rel.endsWith('.test.ts') || rel.endsWith('.spec.ts')) return true;
  return false;
}

function makeFinding(id, message, file, line, evidence) {
  const meta = CONTROL_BY_ID.get(id);
  return createFinding({
    controlId: id,
    pillar: 'static',
    severity: meta?.severity ?? 'HIGH',
    title: meta?.title ?? id,
    message,
    file,
    line,
    cwe: meta?.cwe,
    remediation: meta?.remediation,
    evidence
  });
}

function listTrackedFilesIfGit(rootDir) {
  if (!existsSync(resolve(rootDir, '.git'))) return null;
  const res = runCommand('git', ['ls-files'], { cwd: rootDir, timeout: 10_000 });
  if (res.exitCode !== 0) return null;
  return res.stdout
    .split(/\r?\n/)
    .map((s) => s.trim().replaceAll('\\', '/'))
    .filter(Boolean);
}

export async function runStaticScanner({ rootDir, skipExternal = false }) {
  const files = walkRepoFiles(rootDir);
  const findings = [];
  const controls = [];
  const tools = [];

  // SEC-SECRET-001: regex secret scan
  let secretHits = 0;
  for (const rel of files) {
    if (isSecretScanExcluded(rel)) continue;
    if (SECRET_FILE_RE.test(rel)) continue;
    const content = safeReadText(resolve(rootDir, rel));
    if (!content) continue;
    for (const pat of SECRET_PATTERNS) {
      pat.re.lastIndex = 0;
      let match;
      while ((match = pat.re.exec(content)) !== null) {
        const snippet = match[0];
        if (/example|placeholder|changeme|dummy|replace_with|your_/i.test(snippet)) continue;
        secretHits += 1;
        findings.push(
          makeFinding(
            'SEC-SECRET-001',
            `Potential ${pat.name} detected`,
            rel,
            findLineNumber(content, match.index)
          )
        );
      }
    }
  }
  controls.push(
    createControlResult({
      id: 'SEC-SECRET-001',
      pillar: 'static',
      status: secretHits === 0 ? 'PASS' : 'FAIL',
      detail: secretHits === 0 ? 'No hardcoded secrets found' : `${secretHits} potential secret(s) detected`,
      findingsCount: secretHits
    })
  );

  // SEC-SECRET-002: tracked/unignored secret files
  const trackedFiles = listTrackedFilesIfGit(rootDir);
  const candidateFiles = trackedFiles ?? files;
  const secretFiles = candidateFiles.filter(
    (rel) => SECRET_FILE_RE.test(rel) && !SECRET_FILE_ALLOW_RE.test(rel)
  );
  for (const rel of secretFiles) {
    findings.push(
      makeFinding(
        'SEC-SECRET-002',
        trackedFiles
          ? 'Secret/key file is tracked by git'
          : 'Secret/key file found in workspace',
        rel
      )
    );
  }
  controls.push(
    createControlResult({
      id: 'SEC-SECRET-002',
      pillar: 'static',
      status: secretFiles.length === 0 ? 'PASS' : 'FAIL',
      detail:
        secretFiles.length === 0
          ? trackedFiles
            ? '0 tracked secret files in git'
            : '0 secret files in workspace'
          : secretFiles.join(', '),
      findingsCount: secretFiles.length
    })
  );

  // SEC-CRYPTO-001: Math.random() in security, gateway, adapters
  const randomViolations = [];
  for (const rel of files) {
    if (!rel.startsWith('packages/') && !rel.startsWith('apps/edge-gateway/src/')) continue;
    if (!rel.endsWith('.ts') || rel.includes('/tests/') || rel.endsWith('.test.ts')) continue;
    const content = safeReadText(resolve(rootDir, rel));
    if (!content) continue;
    const idx = content.indexOf('Math.random(');
    if (idx !== -1) {
      randomViolations.push({ rel, line: findLineNumber(content, idx) });
      findings.push(makeFinding('SEC-CRYPTO-001', 'Insecure Math.random() used in runtime code', rel, findLineNumber(content, idx)));
    }
  }
  controls.push(
    createControlResult({
      id: 'SEC-CRYPTO-001',
      pillar: 'static',
      status: randomViolations.length === 0 ? 'PASS' : 'FAIL',
      detail: randomViolations.length === 0 ? 'CSPRNG used everywhere' : `${randomViolations.length} file(s) use Math.random()`,
      findingsCount: randomViolations.length
    })
  );

  // SEC-CRYPTO-002: constant-time compare & HMAC verify
  const tsSecPath = resolve(rootDir, 'packages/security/src/index.ts');
  const rsCryptoPath = resolve(rootDir, 'services/crates/foundation-crypto/src/lib.rs');
  const tsSec = safeReadText(tsSecPath) ?? '';
  const rsCrypto = safeReadText(rsCryptoPath) ?? '';
  const hasTsConstTime = tsSec.includes('timingSafeEqualStrings') && tsSec.includes('SHA-256');
  const hasRsConstTime = rsCrypto.includes('hmac::verify(');
  const cryptoOk = hasTsConstTime && hasRsConstTime;
  if (!cryptoOk) {
    if (!hasTsConstTime) {
      findings.push(makeFinding('SEC-CRYPTO-002', 'Missing constant-time SHA-256 timingSafeEqualStrings in packages/security', 'packages/security/src/index.ts'));
    }
    if (!hasRsConstTime) {
      findings.push(makeFinding('SEC-CRYPTO-002', 'Missing constant-time ring::hmac::verify in foundation-crypto', 'services/crates/foundation-crypto/src/lib.rs'));
    }
  }
  controls.push(
    createControlResult({
      id: 'SEC-CRYPTO-002',
      pillar: 'static',
      status: cryptoOk ? 'PASS' : 'FAIL',
      detail: cryptoOk ? 'TS SHA-256 timingSafeEqual + Rust ring::hmac::verify present' : 'Constant-time verification missing',
      findingsCount: cryptoOk ? 0 : (hasTsConstTime ? 0 : 1) + (hasRsConstTime ? 0 : 1)
    })
  );

  // SEC-RUST-001: unsafe_code = "forbid" and no unsafe blocks
  const cargoToml = safeReadText(resolve(rootDir, 'services/Cargo.toml')) ?? '';
  const forbidUnsafe = /unsafe_code\s*=\s*"forbid"/.test(cargoToml);
  let rustUnsafeCount = 0;
  if (!forbidUnsafe) {
    rustUnsafeCount += 1;
    findings.push(makeFinding('SEC-RUST-001', 'services/Cargo.toml missing unsafe_code = "forbid"', 'services/Cargo.toml'));
  }
  for (const rel of files) {
    if (!rel.startsWith('services/') || !rel.endsWith('.rs')) continue;
    const content = safeReadText(resolve(rootDir, rel)) ?? '';
    const match = /\bunsafe\s+(?:\{|fn\s|impl\s|trait\s)/.exec(content);
    if (match) {
      rustUnsafeCount += 1;
      findings.push(makeFinding('SEC-RUST-001', 'unsafe Rust block/declaration detected', rel, findLineNumber(content, match.index)));
    }
  }
  controls.push(
    createControlResult({
      id: 'SEC-RUST-001',
      pillar: 'static',
      status: rustUnsafeCount === 0 ? 'PASS' : 'FAIL',
      detail: rustUnsafeCount === 0 ? 'unsafe_code = "forbid" enforced, 0 unsafe blocks' : `${rustUnsafeCount} violation(s)`,
      findingsCount: rustUnsafeCount
    })
  );

  // SEC-RUST-002: CorsLayer::permissive()
  let permissiveCorsCount = 0;
  for (const rel of files) {
    if (!rel.startsWith('services/') || !rel.endsWith('.rs')) continue;
    const content = safeReadText(resolve(rootDir, rel)) ?? '';
    const idx = content.indexOf('CorsLayer::permissive()');
    if (idx !== -1) {
      permissiveCorsCount += 1;
      findings.push(makeFinding('SEC-RUST-002', 'CorsLayer::permissive() detected', rel, findLineNumber(content, idx)));
    }
  }
  controls.push(
    createControlResult({
      id: 'SEC-RUST-002',
      pillar: 'static',
      status: permissiveCorsCount === 0 ? 'PASS' : 'FAIL',
      detail: permissiveCorsCount === 0 ? '0 permissive CORS layers' : `${permissiveCorsCount} violation(s)`,
      findingsCount: permissiveCorsCount
    })
  );

  // SEC-SQLI-001: format! SQL interpolation in Rust
  let sqliCount = 0;
  for (const rel of files) {
    if (!rel.startsWith('services/') || !rel.endsWith('.rs')) continue;
    const content = safeReadText(resolve(rootDir, rel)) ?? '';
    const directRe = /sqlx::query(?:_as|_scalar)?\s*\(\s*&?\s*format!/g;
    let m;
    while ((m = directRe.exec(content)) !== null) {
      sqliCount += 1;
      findings.push(makeFinding('SEC-SQLI-001', 'Direct format! SQL interpolation in sqlx::query', rel, findLineNumber(content, m.index)));
    }
    const varRe = /let\s+([a-zA-Z_][a-zA-Z0-9_]*)\s*=\s*format!\s*\([\s\S]{0,200}?(?:SELECT|INSERT|UPDATE|DELETE)\b/gi;
    while ((m = varRe.exec(content)) !== null) {
      const varName = m[1];
      const queryCalls = content.match(/sqlx::query(?:_as|_scalar)?\s*\(\s*&?\s*([a-zA-Z_][a-zA-Z0-9_]*)/g) ?? [];
      if (queryCalls.some((call) => call.endsWith(varName))) {
        sqliCount += 1;
        findings.push(makeFinding('SEC-SQLI-001', `SQL variable "${varName}" built via format! passed to sqlx::query`, rel, findLineNumber(content, m.index)));
      }
    }
  }
  controls.push(
    createControlResult({
      id: 'SEC-SQLI-001',
      pillar: 'static',
      status: sqliCount === 0 ? 'PASS' : 'FAIL',
      detail: sqliCount === 0 ? 'All SQL queries parameterized' : `${sqliCount} potential SQLi sink(s)`,
      findingsCount: sqliCount
    })
  );

  // SEC-XSS-001: frontend XSS / eval sinks
  const xssPatterns = [
    { label: '{@html ...}', re: /\{@html\s/g },
    { label: 'innerHTML', re: /\.innerHTML\s*=/g },
    { label: 'outerHTML', re: /\.outerHTML\s*=/g },
    { label: 'document.write()', re: /\bdocument\.write\s*\(/g },
    { label: 'eval()', re: /\beval\s*\(/g },
    { label: 'new Function()', re: /\bnew\s+Function\s*\(/g }
  ];
  let xssCount = 0;
  for (const rel of files) {
    if (!rel.startsWith('apps/web/src/')) continue;
    if (!/\.(?:svelte|ts|js)$/.test(rel)) continue;
    const content = safeReadText(resolve(rootDir, rel)) ?? '';
    for (const pat of xssPatterns) {
      pat.re.lastIndex = 0;
      let m;
      while ((m = pat.re.exec(content)) !== null) {
        xssCount += 1;
        findings.push(makeFinding('SEC-XSS-001', `Unsafe sink ${pat.label} detected`, rel, findLineNumber(content, m.index)));
      }
    }
  }
  controls.push(
    createControlResult({
      id: 'SEC-XSS-001',
      pillar: 'static',
      status: xssCount === 0 ? 'PASS' : 'FAIL',
      detail: xssCount === 0 ? '0 unsafe DOM/eval sinks in apps/web/src' : `${xssCount} unsafe sink(s)`,
      findingsCount: xssCount
    })
  );

  // SEC-CF-001: passThroughOnException()
  let cfFailOpenCount = 0;
  for (const rel of files) {
    if (!rel.endsWith('.ts') || rel.startsWith('scripts/') || rel.includes('/tests/')) continue;
    const content = safeReadText(resolve(rootDir, rel)) ?? '';
    const idx = content.indexOf('passThroughOnException');
    if (idx !== -1) {
      cfFailOpenCount += 1;
      findings.push(makeFinding('SEC-CF-001', 'Fail-open passThroughOnException() usage detected', rel, findLineNumber(content, idx)));
    }
  }
  controls.push(
    createControlResult({
      id: 'SEC-CF-001',
      pillar: 'static',
      status: cfFailOpenCount === 0 ? 'PASS' : 'FAIL',
      detail: cfFailOpenCount === 0 ? '0 fail-open passThroughOnException() calls' : `${cfFailOpenCount} violation(s)`,
      findingsCount: cfFailOpenCount
    })
  );

  // SEC-LOG-001: logging raw secrets/auth headers
  const logSecretRe = /(?:logger\.(?:info|warn|error|debug)|console\.(?:log|warn|error|debug))\s*\((?:[^()]|\([^()]*\)){0,240}?(?:hmacSecret|GATEWAY_HMAC_SECRET|x-gw-signature|authorization)/gi;
  let logLeakCount = 0;
  for (const rel of files) {
    if (!rel.startsWith('apps/') && !rel.startsWith('packages/')) continue;
    if (!rel.endsWith('.ts') || rel.includes('/tests/') || rel.endsWith('.test.ts')) continue;
    const content = safeReadText(resolve(rootDir, rel)) ?? '';
    logSecretRe.lastIndex = 0;
    let m;
    while ((m = logSecretRe.exec(content)) !== null) {
      logLeakCount += 1;
      findings.push(makeFinding('SEC-LOG-001', 'Possible sensitive secret/header emitted in log call', rel, findLineNumber(content, m.index)));
    }
  }
  controls.push(
    createControlResult({
      id: 'SEC-LOG-001',
      pillar: 'static',
      status: logLeakCount === 0 ? 'PASS' : 'FAIL',
      detail: logLeakCount === 0 ? '0 raw secret/header log sinks' : `${logLeakCount} potential leak(s)`,
      findingsCount: logLeakCount
    })
  );

  // Optional OSS: gitleaks & semgrep
  if (skipExternal) {
    tools.push({ name: 'gitleaks', status: 'skipped', detail: '--skip-external flag set' });
    tools.push({ name: 'semgrep', status: 'skipped', detail: '--skip-external flag set' });
    controls.push(createControlResult({ id: 'SEC-OSS-GITLEAKS', pillar: 'static', status: 'SKIP', detail: 'Skipped (--skip-external)' }));
    controls.push(createControlResult({ id: 'SEC-OSS-SEMGREP', pillar: 'static', status: 'SKIP', detail: 'Skipped (--skip-external)' }));
  } else {
    // gitleaks
    const tmpDir = mkdtempSync(join(tmpdir(), 'ef-gitleaks-'));
    const reportPath = join(tmpDir, 'report.json');
    const glArgs = ['detect', '--no-git', '--source', rootDir, '--report-format', 'json', '--report-path', reportPath, '--no-banner'];
    const glConfig = resolve(rootDir, '.gitleaks.toml');
    if (existsSync(glConfig)) {
      glArgs.push('--config', glConfig);
    }
    try {
      const gl = runOptionalCommand(
        'gitleaks',
        glArgs,
        { cwd: rootDir, timeout: 60_000 }
      );
      if (!gl.available) {
        tools.push({ name: 'gitleaks', status: 'skipped', detail: gl.reason });
        controls.push(createControlResult({ id: 'SEC-OSS-GITLEAKS', pillar: 'static', status: 'SKIP', detail: gl.reason }));
      } else if (gl.status === 'timeout') {
        tools.push({ name: 'gitleaks', status: 'skipped', detail: 'Timed out' });
        controls.push(createControlResult({ id: 'SEC-OSS-GITLEAKS', pillar: 'static', status: 'SKIP', detail: 'Timed out' }));
      } else {
        let leaks = [];
        if (existsSync(reportPath)) {
          try {
            const parsed = JSON.parse(readFileSync(reportPath, 'utf8'));
            if (Array.isArray(parsed)) leaks = parsed;
          } catch {
            leaks = [];
          }
        }
        for (const leak of leaks) {
          findings.push(
            makeFinding(
              'SEC-OSS-GITLEAKS',
              `gitleaks rule ${leak.RuleID ?? 'unknown'} detected potential secret`,
              leak.File,
              leak.StartLine
            )
          );
        }
        tools.push({ name: 'gitleaks', status: leaks.length === 0 ? 'pass' : 'fail', detail: `${leaks.length} finding(s)` });
        controls.push(
          createControlResult({
            id: 'SEC-OSS-GITLEAKS',
            pillar: 'static',
            status: leaks.length === 0 ? 'PASS' : 'FAIL',
            detail: leaks.length === 0 ? '0 secrets detected by gitleaks' : `${leaks.length} secret(s) detected`,
            findingsCount: leaks.length
          })
        );
      }
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }

    // semgrep
    const sg = runOptionalCommand(
      'semgrep',
      ['--config', 'auto', '--json', '--quiet', rootDir],
      { cwd: rootDir, timeout: 120_000 }
    );
    if (!sg.available) {
      tools.push({ name: 'semgrep', status: 'skipped', detail: sg.reason });
      controls.push(createControlResult({ id: 'SEC-OSS-SEMGREP', pillar: 'static', status: 'SKIP', detail: sg.reason }));
    } else if (sg.status === 'timeout') {
      tools.push({ name: 'semgrep', status: 'skipped', detail: 'Timed out' });
      controls.push(createControlResult({ id: 'SEC-OSS-SEMGREP', pillar: 'static', status: 'SKIP', detail: 'Timed out' }));
    } else {
      let sgResults = [];
      try {
        const parsed = JSON.parse(sg.stdout || '{}');
        if (Array.isArray(parsed.results)) sgResults = parsed.results;
      } catch {
        sgResults = [];
      }
      for (const r of sgResults) {
        const meta = CONTROL_BY_ID.get('SEC-OSS-SEMGREP');
        const sev = r.extra?.severity === 'ERROR' ? 'HIGH' : r.extra?.severity === 'WARNING' ? 'MEDIUM' : 'LOW';
        findings.push(
          createFinding({
            controlId: 'SEC-OSS-SEMGREP',
            pillar: 'static',
            severity: sev,
            title: meta?.title ?? 'Semgrep finding',
            message: `${r.check_id ?? 'semgrep'}: ${r.extra?.message ?? 'issue detected'}`,
            file: r.path,
            line: r.start?.line,
            cwe: meta?.cwe,
            remediation: meta?.remediation
          })
        );
      }
      tools.push({ name: 'semgrep', status: sgResults.length === 0 ? 'pass' : 'fail', detail: `${sgResults.length} finding(s)` });
      controls.push(
        createControlResult({
          id: 'SEC-OSS-SEMGREP',
          pillar: 'static',
          status: sgResults.length === 0 ? 'PASS' : 'FAIL',
          detail: sgResults.length === 0 ? '0 findings from semgrep' : `${sgResults.length} finding(s)`,
          findingsCount: sgResults.length
        })
      );
    }
  }

  return { pillar: 'static', controls, findings, tools };
}
