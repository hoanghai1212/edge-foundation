#!/usr/bin/env node
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { safeReadText, walkRepoFiles } from './lib/fs-walk.mjs';
import { runOptionalCommand } from './lib/optional-tools.mjs';

const DEFAULT_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

function main() {
  const args = process.argv.slice(2);
  let outDir = '.sec-reports';
  let rootDir = DEFAULT_ROOT;
  const images = [];

  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === '--out' && args[i + 1]) outDir = args[++i];
    else if (args[i] === '--root' && args[i + 1]) rootDir = resolve(args[++i]);
    else if (args[i] === '--image' && args[i + 1]) images.push(args[++i]);
  }

  const files = walkRepoFiles(rootDir);
  const dockerfiles = files.filter((f) => f.endsWith('Dockerfile') || /(?:^|\/)Dockerfile\./.test(f));
  const targets = [...dockerfiles];
  if (files.includes('infra/docker/docker-compose.exit.yml')) {
    targets.push('infra/docker/docker-compose.exit.yml');
  }

  const checks = [];
  let failures = 0;

  // Built-in CIS Docker static checks (always run)
  for (const rel of dockerfiles) {
    const content = safeReadText(resolve(rootDir, rel)) ?? '';
    const userMatch = content.match(/^USER\s+(\S+)/m);
    const hasNonRoot = Boolean(userMatch && userMatch[1] !== 'root' && userMatch[1] !== '0');
    const hasHealthcheck = /^HEALTHCHECK\s+/m.test(content);
    const hasLatestFrom = /^FROM\s+\S+:latest\b/m.test(content);
    if (!hasNonRoot || !hasHealthcheck) failures += 1;
    checks.push({
      target: rel,
      engine: 'builtin-cis-static',
      status: hasNonRoot && hasHealthcheck ? 'PASS' : 'FAIL',
      details: {
        nonRootUser: hasNonRoot ? userMatch[1] : null,
        healthcheck: hasHealthcheck,
        usesLatestTagWarning: hasLatestFrom
      }
    });
  }

  if (files.includes('infra/docker/docker-compose.exit.yml')) {
    const rel = 'infra/docker/docker-compose.exit.yml';
    const content = safeReadText(resolve(rootDir, rel)) ?? '';
    const capDrop = (content.match(/cap_drop:/g) ?? []).length;
    const nnp = (content.match(/no-new-privileges:true/g) ?? []).length;
    const ok = capDrop >= 6 && nnp >= 6;
    if (!ok) failures += 1;
    checks.push({
      target: rel,
      engine: 'builtin-cis-static',
      status: ok ? 'PASS' : 'FAIL',
      details: { capDropCount: capDrop, noNewPrivilegesCount: nnp }
    });
  }

  // Optional Trivy config scan (trivy config expects a single directory path)
  const trivyConfig = runOptionalCommand(
    'trivy',
    [
      'config',
      '--severity', 'HIGH,CRITICAL',
      '--format', 'json',
      '--quiet',
      '--skip-dirs', 'node_modules',
      '--skip-dirs', 'services/target',
      '--skip-dirs', '.sec-reports',
      '--skip-dirs', '.codegraph',
      '--skip-dirs', '.svelte-kit',
      '--skip-dirs', '.wrangler',
      '--skip-dirs', '.cloudflare',
      '.'
    ],
    { cwd: rootDir, timeout: 120_000 }
  );

  let trivySummary = { available: trivyConfig.available, status: 'skipped', findings: 0 };
  if (trivyConfig.available && trivyConfig.status === 'ran') {
    try {
      const parsed = JSON.parse(trivyConfig.stdout || '{}');
      let count = 0;
      for (const r of parsed.Results ?? []) {
        count += (r.Misconfigurations ?? []).length;
      }
      if (count > 0) failures += 1;
      trivySummary = { available: true, status: count === 0 ? 'pass' : 'fail', findings: count };
    } catch {
      trivySummary = { available: true, status: 'parse-error', findings: 0 };
    }
  }

  // Optional Trivy image scans when --image <ref> is passed
  const imageScans = [];
  for (const img of images) {
    const res = runOptionalCommand(
      'trivy',
      ['image', '--severity', 'HIGH,CRITICAL', '--format', 'json', '--quiet', img],
      { cwd: rootDir, timeout: 180_000 }
    );
    if (!res.available) {
      imageScans.push({ image: img, status: 'skipped', detail: res.reason });
      continue;
    }
    try {
      const parsed = JSON.parse(res.stdout || '{}');
      let count = 0;
      for (const r of parsed.Results ?? []) {
        count += (r.Vulnerabilities ?? []).length;
      }
      if (count > 0) failures += 1;
      imageScans.push({ image: img, status: count === 0 ? 'pass' : 'fail', findings: count });
    } catch {
      imageScans.push({ image: img, status: 'parse-error', findings: 0 });
    }
  }

  const outAbs = resolve(rootDir, outDir);
  mkdirSync(outAbs, { recursive: true });
  const report = {
    generatedAt: new Date().toISOString(),
    targets,
    trivyConfig: trivySummary,
    imageScans,
    checks,
    status: failures === 0 ? 'PASS' : 'FAIL',
    failures
  };
  writeFileSync(resolve(outAbs, 'images-report.json'), `${JSON.stringify(report, null, 2)}\n`, 'utf8');
  console.log(`Image/IaC scan ${report.status} (${checks.length} static checks, trivy=${trivySummary.status}) -> ${outDir}/images-report.json`);
  if (failures > 0) {
    process.exit(1);
  }
}

main();
