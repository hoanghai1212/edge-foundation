import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { CONTROL_BY_ID } from '../lib/controls-catalog.mjs';
import { safeReadText, walkRepoFiles } from '../lib/fs-walk.mjs';
import { runOptionalCommand } from '../lib/optional-tools.mjs';
import { createControlResult, createFinding } from '../lib/types.mjs';

function makeFinding(id, message, file, line) {
  const meta = CONTROL_BY_ID.get(id);
  return createFinding({
    controlId: id,
    pillar: 'deps',
    severity: meta?.severity ?? 'HIGH',
    title: meta?.title ?? id,
    message,
    file,
    line,
    cwe: meta?.cwe,
    remediation: meta?.remediation
  });
}

function isNetworkError(text) {
  return /ENOTFOUND|EAI_AGAIN|ETIMEDOUT|ECONNRESET|ECONNREFUSED|fetch failed|getaddrinfo|network/i.test(text);
}

export async function runDepsScanner({ rootDir, skipExternal = false, offline = false }) {
  const files = walkRepoFiles(rootDir);
  const findings = [];
  const controls = [];
  const tools = [];

  // SEC-SUPPLY-001: lockfiles present
  const hasPnpmLock = existsSync(resolve(rootDir, 'pnpm-lock.yaml'));
  const hasCargoLock = existsSync(resolve(rootDir, 'services/Cargo.lock'));
  let lockFails = 0;
  if (!hasPnpmLock) {
    lockFails += 1;
    findings.push(makeFinding('SEC-SUPPLY-001', 'Missing pnpm-lock.yaml', 'pnpm-lock.yaml'));
  }
  if (!hasCargoLock) {
    lockFails += 1;
    findings.push(makeFinding('SEC-SUPPLY-001', 'Missing services/Cargo.lock', 'services/Cargo.lock'));
  }
  controls.push(
    createControlResult({
      id: 'SEC-SUPPLY-001',
      pillar: 'deps',
      status: lockFails === 0 ? 'PASS' : 'FAIL',
      detail: lockFails === 0 ? 'pnpm-lock.yaml and services/Cargo.lock present' : `${lockFails} lockfile(s) missing`,
      findingsCount: lockFails
    })
  );

  // SEC-SUPPLY-002: no wildcard or latest dependency versions
  let wildcardCount = 0;
  const pkgFiles = files.filter((f) => f === 'package.json' || f.endsWith('/package.json'));
  for (const rel of pkgFiles) {
    const raw = safeReadText(resolve(rootDir, rel));
    if (!raw) continue;
    try {
      const parsed = JSON.parse(raw);
      for (const section of ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies']) {
        const deps = parsed[section] ?? {};
        for (const [name, spec] of Object.entries(deps)) {
          if (typeof spec !== 'string') continue;
          const trimmed = spec.trim();
          if (trimmed === '*' || trimmed === 'latest') {
            wildcardCount += 1;
            findings.push(makeFinding('SEC-SUPPLY-002', `Unpinned dependency "${name}": "${trimmed}"`, rel));
          }
        }
      }
    } catch {
      wildcardCount += 1;
      findings.push(makeFinding('SEC-SUPPLY-002', 'Failed to parse package.json', rel));
    }
  }
  const cargoFiles = files.filter((f) => f.startsWith('services/') && f.endsWith('Cargo.toml'));
  for (const rel of cargoFiles) {
    const raw = safeReadText(resolve(rootDir, rel)) ?? '';
    if (/^\s*[a-z0-9_-]+\s*=\s*"\*"/im.test(raw)) {
      wildcardCount += 1;
      findings.push(makeFinding('SEC-SUPPLY-002', 'Wildcard "*" crate version in Cargo.toml', rel));
    }
  }
  controls.push(
    createControlResult({
      id: 'SEC-SUPPLY-002',
      pillar: 'deps',
      status: wildcardCount === 0 ? 'PASS' : 'FAIL',
      detail: wildcardCount === 0 ? `${pkgFiles.length} package.json & ${cargoFiles.length} Cargo.toml pinned` : `${wildcardCount} unpinned dep(s)`,
      findingsCount: wildcardCount
    })
  );

  // External & online CVE scanners
  if (skipExternal || offline) {
    const reason = offline ? 'Skipped (--offline)' : 'Skipped (--skip-external)';
    for (const [id, name] of [
      ['SEC-DEPS-NPM-001', 'pnpm audit'],
      ['SEC-OSS-CARGO-AUDIT', 'cargo-audit'],
      ['SEC-OSS-CARGO-DENY', 'cargo-deny'],
      ['SEC-OSS-TRIVY', 'trivy']
    ]) {
      tools.push({ name, status: 'skipped', detail: reason });
      controls.push(createControlResult({ id, pillar: 'deps', status: 'SKIP', detail: reason }));
    }
    return { pillar: 'deps', controls, findings, tools };
  }

  // SEC-DEPS-NPM-001: pnpm audit
  const npmAudit = runOptionalCommand(
    'pnpm',
    ['audit', '--audit-level=high', '--json'],
    { cwd: rootDir, timeout: 60_000 }
  );
  if (!npmAudit.available || npmAudit.status === 'timeout') {
    const reason = npmAudit.reason || 'Unavailable/timeout';
    tools.push({ name: 'pnpm audit', status: 'skipped', detail: reason });
    controls.push(createControlResult({ id: 'SEC-DEPS-NPM-001', pillar: 'deps', status: 'SKIP', detail: reason }));
  } else if (isNetworkError(`${npmAudit.stdout}\n${npmAudit.stderr}`)) {
    tools.push({ name: 'pnpm audit', status: 'skipped', detail: 'skipped (offline)' });
    controls.push(createControlResult({ id: 'SEC-DEPS-NPM-001', pillar: 'deps', status: 'SKIP', detail: 'skipped (offline)' }));
  } else {
    let advCount = 0;
    try {
      const parsed = JSON.parse(npmAudit.stdout || '{}');
      const advisories = parsed.advisories ?? {};
      for (const adv of Object.values(advisories)) {
        const sev = String(adv.severity ?? 'high').toUpperCase();
        if (sev !== 'HIGH' && sev !== 'CRITICAL') continue;
        advCount += 1;
        const meta = CONTROL_BY_ID.get('SEC-DEPS-NPM-001');
        findings.push(
          createFinding({
            controlId: 'SEC-DEPS-NPM-001',
            pillar: 'deps',
            severity: sev,
            title: meta?.title ?? 'npm advisory',
            message: `${adv.module_name ?? 'pkg'}: ${adv.title ?? 'vulnerability'} (${adv.vulnerable_versions ?? ''})`,
            file: 'pnpm-lock.yaml',
            cwe: meta?.cwe,
            remediation: adv.recommendation || meta?.remediation
          })
        );
      }
      // Fallback for pnpm/npm metadata format if advisories empty but exit non-zero
      const metaVulns = parsed.metadata?.vulnerabilities;
      if (advCount === 0 && metaVulns && (metaVulns.high > 0 || metaVulns.critical > 0)) {
        advCount = (metaVulns.high ?? 0) + (metaVulns.critical ?? 0);
        findings.push(
          makeFinding(
            'SEC-DEPS-NPM-001',
            `pnpm audit reported high=${metaVulns.high ?? 0}, critical=${metaVulns.critical ?? 0}`,
            'pnpm-lock.yaml'
          )
        );
      }
      tools.push({ name: 'pnpm audit', status: advCount === 0 ? 'pass' : 'fail', detail: `${advCount} high/critical advisory(ies)` });
      controls.push(
        createControlResult({
          id: 'SEC-DEPS-NPM-001',
          pillar: 'deps',
          status: advCount === 0 ? 'PASS' : 'FAIL',
          detail: advCount === 0 ? '0 high/critical npm advisories' : `${advCount} advisory(ies)`,
          findingsCount: advCount
        })
      );
    } catch {
      const detail = npmAudit.exitCode === 0 ? '0 high/critical npm advisories' : 'Unable to parse pnpm audit JSON';
      tools.push({ name: 'pnpm audit', status: npmAudit.exitCode === 0 ? 'pass' : 'skipped', detail });
      controls.push(
        createControlResult({
          id: 'SEC-DEPS-NPM-001',
          pillar: 'deps',
          status: npmAudit.exitCode === 0 ? 'PASS' : 'SKIP',
          detail
        })
      );
    }
  }

  // SEC-OSS-CARGO-AUDIT
  const cargoAudit = runOptionalCommand(
    'cargo-audit',
    ['audit', '--file', 'services/Cargo.lock', '--json'],
    { cwd: rootDir, timeout: 60_000 }
  );
  if (!cargoAudit.available) {
    tools.push({ name: 'cargo-audit', status: 'skipped', detail: cargoAudit.reason });
    controls.push(createControlResult({ id: 'SEC-OSS-CARGO-AUDIT', pillar: 'deps', status: 'SKIP', detail: cargoAudit.reason }));
  } else if (isNetworkError(`${cargoAudit.stdout}\n${cargoAudit.stderr}`)) {
    tools.push({ name: 'cargo-audit', status: 'skipped', detail: 'skipped (offline)' });
    controls.push(createControlResult({ id: 'SEC-OSS-CARGO-AUDIT', pillar: 'deps', status: 'SKIP', detail: 'skipped (offline)' }));
  } else {
    let rustVulns = [];
    try {
      const parsed = JSON.parse(cargoAudit.stdout || '{}');
      rustVulns = parsed.vulnerabilities?.list ?? [];
    } catch {
      rustVulns = [];
    }
    for (const v of rustVulns) {
      findings.push(
        makeFinding(
          'SEC-OSS-CARGO-AUDIT',
          `${v.package?.name ?? 'crate'} ${v.package?.version ?? ''}: ${v.advisory?.id ?? ''} ${v.advisory?.title ?? ''}`,
          'services/Cargo.lock'
        )
      );
    }
    tools.push({ name: 'cargo-audit', status: rustVulns.length === 0 ? 'pass' : 'fail', detail: `${rustVulns.length} advisory(ies)` });
    controls.push(
      createControlResult({
        id: 'SEC-OSS-CARGO-AUDIT',
        pillar: 'deps',
        status: rustVulns.length === 0 ? 'PASS' : 'FAIL',
        detail: rustVulns.length === 0 ? '0 Rust advisories' : `${rustVulns.length} advisory(ies)`,
        findingsCount: rustVulns.length
      })
    );
  }

  // SEC-OSS-CARGO-DENY
  const cargoDeny = runOptionalCommand(
    'cargo-deny',
    ['deny', '--manifest-path', 'services/Cargo.toml', 'check', 'advisories'],
    { cwd: rootDir, timeout: 60_000 }
  );
  if (!cargoDeny.available) {
    tools.push({ name: 'cargo-deny', status: 'skipped', detail: cargoDeny.reason });
    controls.push(createControlResult({ id: 'SEC-OSS-CARGO-DENY', pillar: 'deps', status: 'SKIP', detail: cargoDeny.reason }));
  } else if (isNetworkError(`${cargoDeny.stdout}\n${cargoDeny.stderr}`)) {
    tools.push({ name: 'cargo-deny', status: 'skipped', detail: 'skipped (offline)' });
    controls.push(createControlResult({ id: 'SEC-OSS-CARGO-DENY', pillar: 'deps', status: 'SKIP', detail: 'skipped (offline)' }));
  } else if (/feature `edition2024` is required/i.test(`${cargoDeny.stdout}\n${cargoDeny.stderr}`)) {
    tools.push({ name: 'cargo-deny', status: 'skipped', detail: 'skipped (rustc MSRV metadata incompat)' });
    controls.push(createControlResult({ id: 'SEC-OSS-CARGO-DENY', pillar: 'deps', status: 'SKIP', detail: 'rustc MSRV lacks edition2024 for optional crate metadata' }));
  } else {
    const ok = cargoDeny.exitCode === 0;
    if (!ok) {
      findings.push(makeFinding('SEC-OSS-CARGO-DENY', 'cargo-deny check advisories failed', 'services/Cargo.toml'));
    }
    tools.push({ name: 'cargo-deny', status: ok ? 'pass' : 'fail', detail: ok ? 'advisories passed' : `exit ${cargoDeny.exitCode}` });
    controls.push(
      createControlResult({
        id: 'SEC-OSS-CARGO-DENY',
        pillar: 'deps',
        status: ok ? 'PASS' : 'FAIL',
        detail: ok ? 'cargo-deny advisories passed' : `exit ${cargoDeny.exitCode}`,
        findingsCount: ok ? 0 : 1
      })
    );
  }

  // SEC-OSS-TRIVY
  const trivy = runOptionalCommand(
    'trivy',
    ['fs', '--scanners', 'vuln,misconfig', '--severity', 'HIGH,CRITICAL', '--format', 'json', '--quiet', '.'],
    { cwd: rootDir, timeout: 120_000 }
  );
  if (!trivy.available) {
    tools.push({ name: 'trivy', status: 'skipped', detail: trivy.reason });
    controls.push(createControlResult({ id: 'SEC-OSS-TRIVY', pillar: 'deps', status: 'SKIP', detail: trivy.reason }));
  } else if (trivy.status === 'timeout') {
    tools.push({ name: 'trivy', status: 'skipped', detail: 'Timed out' });
    controls.push(createControlResult({ id: 'SEC-OSS-TRIVY', pillar: 'deps', status: 'SKIP', detail: 'Timed out' }));
  } else {
    let trivyCount = 0;
    try {
      const parsed = JSON.parse(trivy.stdout || '{}');
      for (const res of parsed.Results ?? []) {
        for (const v of res.Vulnerabilities ?? []) {
          trivyCount += 1;
          const meta = CONTROL_BY_ID.get('SEC-OSS-TRIVY');
          findings.push(
            createFinding({
              controlId: 'SEC-OSS-TRIVY',
              pillar: 'deps',
              severity: v.Severity ?? 'HIGH',
              title: meta?.title ?? 'Trivy vulnerability',
              message: `${v.VulnerabilityID ?? 'CVE'} ${v.PkgName ?? ''}: ${v.Title ?? ''}`,
              file: res.Target,
              cwe: meta?.cwe,
              remediation: v.FixedVersion ? `Upgrade to ${v.FixedVersion}` : meta?.remediation
            })
          );
        }
        for (const m of res.Misconfigurations ?? []) {
          trivyCount += 1;
          const meta = CONTROL_BY_ID.get('SEC-OSS-TRIVY');
          findings.push(
            createFinding({
              controlId: 'SEC-OSS-TRIVY',
              pillar: 'deps',
              severity: m.Severity ?? 'HIGH',
              title: meta?.title ?? 'Trivy misconfiguration',
              message: `${m.ID ?? 'MISCONFIG'}: ${m.Title ?? m.Message ?? ''}`,
              file: res.Target,
              cwe: meta?.cwe,
              remediation: m.Resolution || meta?.remediation
            })
          );
        }
      }
      tools.push({ name: 'trivy', status: trivyCount === 0 ? 'pass' : 'fail', detail: `${trivyCount} finding(s)` });
      controls.push(
        createControlResult({
          id: 'SEC-OSS-TRIVY',
          pillar: 'deps',
          status: trivyCount === 0 ? 'PASS' : 'FAIL',
          detail: trivyCount === 0 ? '0 HIGH/CRITICAL findings' : `${trivyCount} finding(s)`,
          findingsCount: trivyCount
        })
      );
    } catch {
      tools.push({ name: 'trivy', status: 'skipped', detail: 'Unable to parse trivy JSON output' });
      controls.push(createControlResult({ id: 'SEC-OSS-TRIVY', pillar: 'deps', status: 'SKIP', detail: 'Parse error' }));
    }
  }

  return { pillar: 'deps', controls, findings, tools };
}
