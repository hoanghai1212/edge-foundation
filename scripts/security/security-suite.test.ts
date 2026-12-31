import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  buildSummaryObject,
  renderMarkdownReport,
  renderSarifReport
} from './lib/report.mjs';
import { runInfraScanner } from './scanners/infra-scanner.mjs';
import { runOwaspDeepScanner } from './scanners/owasp-deep-scanner.mjs';
import { runStaticScanner } from './scanners/static-scanner.mjs';
import { generateFallbackCycloneDx } from './sec-sbom.mjs';

const ROOT_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

function writeFixtureFile(root: string, rel: string, content: string): void {
  const full = join(root, rel);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, content, 'utf8');
}

describe('security scan toolkit', () => {
  it('passes static, infra, and owasp pillars on edge-foundation with 0 HIGH/CRITICAL findings', async () => {
    const [st, inf, ow] = await Promise.all([
      runStaticScanner({ rootDir: ROOT_DIR, skipExternal: true }),
      runInfraScanner({ rootDir: ROOT_DIR }),
      runOwaspDeepScanner({ rootDir: ROOT_DIR })
    ]);

    const highOrCrit = [...st.findings, ...inf.findings, ...ow.findings].filter(
      (f) => f.severity === 'HIGH' || f.severity === 'CRITICAL'
    );
    assert.deepEqual(highOrCrit, []);
  });

  it('detects synthetic vulnerabilities in isolated fixtures', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ef-sec-test-'));
    try {
      // Construct fake token via join so secret scanners never flag this test source file.
      const fakeOpenAiKey = ['sk', 'live', 'AbCdEfGhIjKlMnOpQrStUvWxYz12'].join('-');
      writeFixtureFile(dir, 'apps/edge-gateway/src/bad.ts', `export const k = "${fakeOpenAiKey}";\nexport const n = Math.random();\n`);
      writeFixtureFile(dir, 'apps/web/src/routes/+page.svelte', `<div>{@html rawHtml}</div>\n`);
      writeFixtureFile(dir, 'services/Cargo.toml', `[workspace]\n`);
      writeFixtureFile(
        dir,
        'services/api/src/modules/bad/routes.rs',
        `pub async fn get_x() -> String { let q = format!("SELECT * FROM t WHERE id={}", 1); sqlx::query(&q); String::new() }\n`
      );
      writeFixtureFile(
        dir,
        'services/migrations/0001_bad.sql',
        `CREATE TABLE public.orders (id uuid PRIMARY KEY, tenant_id uuid NOT NULL);\n`
      );
      writeFixtureFile(dir, 'Dockerfile', `FROM node:22-alpine\nUSER root\nCMD ["node"]\n`);

      const [st, inf, ow] = await Promise.all([
        runStaticScanner({ rootDir: dir, skipExternal: true }),
        runInfraScanner({ rootDir: dir }),
        runOwaspDeepScanner({ rootDir: dir })
      ]);

      const staticIds = new Set(st.findings.map((f) => f.controlId));
      assert.ok(staticIds.has('SEC-SECRET-001'), 'must flag hardcoded secret');
      assert.ok(staticIds.has('SEC-CRYPTO-001'), 'must flag Math.random()');
      assert.ok(staticIds.has('SEC-XSS-001'), 'must flag {@html}');
      assert.ok(staticIds.has('SEC-SQLI-001'), 'must flag format! SQL query');
      assert.ok(staticIds.has('SEC-RUST-001'), 'must flag missing unsafe_code = forbid');

      const infraIds = new Set(inf.findings.map((f) => f.controlId));
      assert.ok(infraIds.has('SEC-DOCKER-001'), 'must flag root USER and missing HEALTHCHECK');

      const owaspIds = new Set(ow.findings.map((f) => f.controlId));
      assert.ok(owaspIds.has('SEC-OWASP-API1-002'), 'must flag tenant table missing FORCE RLS');
      assert.ok(owaspIds.has('SEC-OWASP-API1-001'), 'must flag handler missing VerifiedAuthContext');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('renders valid SARIF 2.1.0 and Markdown with all four OWASP scorecards', async () => {
    const [st, inf, ow] = await Promise.all([
      runStaticScanner({ rootDir: ROOT_DIR, skipExternal: true }),
      runInfraScanner({ rootDir: ROOT_DIR }),
      runOwaspDeepScanner({ rootDir: ROOT_DIR })
    ]);

    const report = buildSummaryObject({
      generatedAt: '2026-12-31T00:00:00.000Z',
      elapsedMs: 12,
      pillarsRun: ['static', 'infra', 'owasp'],
      controlResults: [...st.controls, ...inf.controls, ...ow.controls],
      findings: [...st.findings, ...inf.findings, ...ow.findings],
      tools: [...st.tools]
    });

    const md = renderMarkdownReport(report);
    assert.ok(md.includes('OWASP Top 10:2021'));
    assert.ok(md.includes('OWASP API Security Top 10:2023'));
    assert.ok(md.includes('OWASP ASVS 4.0.3 (L2/L3)'));
    assert.ok(md.includes('OWASP LLM Top 10:2025'));

    const sarif = JSON.parse(renderSarifReport(report)) as {
      version: string;
      $schema: string;
      runs: Array<{ tool: { driver: { rules: unknown[] } }; results: unknown[] }>;
    };
    assert.equal(sarif.version, '2.1.0');
    assert.ok(sarif.$schema.includes('sarif-2.1.0.json'));
    assert.equal(sarif.runs.length, 1);
    assert.ok(Array.isArray(sarif.runs[0]?.tool.driver.rules));
    assert.ok(Array.isArray(sarif.runs[0]?.results));
  });

  it('generates fallback CycloneDX 1.5 SBOM with both npm and cargo components', () => {
    const bom = generateFallbackCycloneDx(ROOT_DIR) as {
      bomFormat: string;
      specVersion: string;
      components: Array<{ purl: string }>;
    };
    assert.equal(bom.bomFormat, 'CycloneDX');
    assert.equal(bom.specVersion, '1.5');
    assert.ok(bom.components.some((c) => c.purl.startsWith('pkg:npm/')), 'expected npm components');
    assert.ok(bom.components.some((c) => c.purl.startsWith('pkg:cargo/')), 'expected cargo components');
  });
});
