#!/usr/bin/env node
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PILLARS } from './lib/controls-catalog.mjs';
import {
  buildSummaryObject,
  renderJsonReport,
  renderMarkdownReport,
  renderSarifReport
} from './lib/report.mjs';
import { VALID_THRESHOLDS, meetsThreshold } from './lib/types.mjs';
import { runDepsScanner } from './scanners/deps-scanner.mjs';
import { runInfraScanner } from './scanners/infra-scanner.mjs';
import { runLiveProbeScanner } from './scanners/live-probe.mjs';
import { runOwaspDeepScanner } from './scanners/owasp-deep-scanner.mjs';
import { runStaticScanner } from './scanners/static-scanner.mjs';
import { runVerifySuiteScanner } from './scanners/verify-suite-scanner.mjs';

const DEFAULT_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

function parseArgs(argv) {
  const opts = {
    rootDir: DEFAULT_ROOT,
    pillars: [...PILLARS],
    format: 'all',
    outDir: '.sec-reports',
    failOn: 'high',
    baseUrl: 'http://127.0.0.1:8787',
    apiUrl: 'http://127.0.0.1:8080',
    requireLive: false,
    allowRemote: false,
    skipExternal: false,
    skipVerify: false,
    offline: false,
    writeReports: true
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--pillars' && argv[i + 1]) {
      const val = argv[++i];
      if (val !== 'all') {
        opts.pillars = val
          .split(',')
          .map((s) => s.trim().toLowerCase())
          .filter((p) => PILLARS.includes(p));
      }
    } else if (arg === '--format' && argv[i + 1]) {
      opts.format = argv[++i].toLowerCase();
    } else if (arg === '--out' && argv[i + 1]) {
      opts.outDir = argv[++i];
    } else if (arg === '--fail-on' && argv[i + 1]) {
      const threshold = argv[++i].toLowerCase();
      if (!VALID_THRESHOLDS.includes(threshold)) {
        throw new Error(`Invalid --fail-on value "${threshold}". Expected one of: ${VALID_THRESHOLDS.join(', ')}`);
      }
      opts.failOn = threshold;
    } else if (arg === '--base-url' && argv[i + 1]) {
      opts.baseUrl = argv[++i];
    } else if (arg === '--api-url' && argv[i + 1]) {
      opts.apiUrl = argv[++i];
    } else if (arg === '--root' && argv[i + 1]) {
      opts.rootDir = resolve(argv[++i]);
    } else if (arg === '--require-live') {
      opts.requireLive = true;
    } else if (arg === '--allow-remote') {
      opts.allowRemote = true;
    } else if (arg === '--skip-external') {
      opts.skipExternal = true;
    } else if (arg === '--skip-verify') {
      opts.skipVerify = true;
    } else if (arg === '--offline') {
      opts.offline = true;
    } else if (arg === '--no-write') {
      opts.writeReports = false;
    } else if (arg === '--help' || arg === '-h') {
      console.log(`Usage: node scripts/security/sec-cli.mjs [options]

Options:
  --pillars <csv|all>     Pillars: ${PILLARS.join(',')} (default: all)
  --format <fmt>          json | md | sarif | all (default: all)
  --out <dir>             Output directory (default: .sec-reports)
  --fail-on <level>       critical | high | medium | low | none (default: high)
  --base-url <url>        Edge Gateway URL for probe (default: http://127.0.0.1:8787)
  --api-url <url>         Rust API URL for probe (default: http://127.0.0.1:8080)
  --require-live          Fail if probe target is offline
  --allow-remote          Allow probing non-loopback URLs
  --skip-external         Skip external OSS binaries (gitleaks/semgrep/cargo-audit/trivy/pnpm audit)
  --skip-verify           Skip verify harness test commands
  --offline               Skip network-bound CVE audits
  --no-write              Do not write report files to disk
`);
      process.exit(0);
    }
  }
  return opts;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const started = performance.now();

  const controlResults = [];
  const findings = [];
  const tools = [];

  for (const pillar of opts.pillars) {
    let res;
    if (pillar === 'static') {
      res = await runStaticScanner({ rootDir: opts.rootDir, skipExternal: opts.skipExternal });
    } else if (pillar === 'infra') {
      res = await runInfraScanner({ rootDir: opts.rootDir });
    } else if (pillar === 'deps') {
      res = await runDepsScanner({
        rootDir: opts.rootDir,
        skipExternal: opts.skipExternal,
        offline: opts.offline
      });
    } else if (pillar === 'owasp') {
      res = await runOwaspDeepScanner({ rootDir: opts.rootDir });
    } else if (pillar === 'verify') {
      res = await runVerifySuiteScanner({ rootDir: opts.rootDir, skipVerify: opts.skipVerify });
    } else if (pillar === 'probe') {
      res = await runLiveProbeScanner({
        baseUrl: opts.baseUrl,
        apiUrl: opts.apiUrl,
        requireLive: opts.requireLive,
        allowRemote: opts.allowRemote
      });
    }
    if (!res) continue;
    controlResults.push(...res.controls);
    findings.push(...res.findings);
    tools.push(...(res.tools ?? []));
  }

  const report = buildSummaryObject({
    generatedAt: new Date().toISOString(),
    elapsedMs: Math.round(performance.now() - started),
    pillarsRun: opts.pillars,
    controlResults,
    findings,
    tools
  });

  if (opts.writeReports) {
    const outAbs = resolve(opts.rootDir, opts.outDir);
    mkdirSync(outAbs, { recursive: true });
    if (opts.format === 'json' || opts.format === 'all') {
      writeFileSync(resolve(outAbs, 'security-report.json'), renderJsonReport(report), 'utf8');
    }
    if (opts.format === 'md' || opts.format === 'all') {
      writeFileSync(resolve(outAbs, 'security-report.md'), renderMarkdownReport(report), 'utf8');
    }
    if (opts.format === 'sarif' || opts.format === 'all') {
      writeFileSync(resolve(outAbs, 'security-report.sarif'), renderSarifReport(report), 'utf8');
    }
  }

  const s = report.summary;
  console.log(`\nSecurity Scan Summary (${opts.pillars.join(', ')}) — ${report.elapsedMs}ms`);
  console.log(`Controls: ${s.passed} PASS / ${s.failed} FAIL / ${s.skipped} SKIP (${s.totalControls} total)`);
  console.log(
    `Findings: CRITICAL=${s.severities.CRITICAL} HIGH=${s.severities.HIGH} MEDIUM=${s.severities.MEDIUM} LOW=${s.severities.LOW} INFO=${s.severities.INFO}`
  );
  for (const [key, card] of Object.entries(report.scorecards)) {
    if (card.evaluated > 0) {
      console.log(`  - ${card.label}: ${card.compliancePercent}% (${card.passed}/${card.evaluated})`);
    } else {
      void key;
    }
  }
  if (tools.length > 0) {
    console.log('Tools:');
    for (const t of tools) {
      console.log(`  - ${t.name}: ${t.status} (${t.detail})`);
    }
  }
  if (opts.writeReports) {
    console.log(`Reports written to: ${opts.outDir}/`);
  }

  const breaches = findings.filter((f) => meetsThreshold(f.severity, opts.failOn));
  if (breaches.length > 0) {
    console.error(`\nFAIL: ${breaches.length} finding(s) meet threshold --fail-on ${opts.failOn}:`);
    for (const b of breaches.slice(0, 20)) {
      console.error(`  [${b.severity}] ${b.controlId}${b.file ? ` (${b.file}${b.line ? `:${b.line}` : ''})` : ''}: ${b.message}`);
    }
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
