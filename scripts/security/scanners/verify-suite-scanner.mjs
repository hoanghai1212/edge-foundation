import { CONTROL_BY_ID } from '../lib/controls-catalog.mjs';
import { runCommand } from '../lib/optional-tools.mjs';
import { createControlResult, createFinding } from '../lib/types.mjs';

const CHECKS = [
  {
    id: 'SEC-VERIFY-001',
    bin: 'node',
    args: ['--test', 'scripts/sec-guardrails.test.ts'],
    label: 'sec-guardrails.test.ts'
  },
  {
    id: 'SEC-VERIFY-002',
    bin: 'node',
    args: ['--test', 'scripts/arch-guardrails.test.ts'],
    label: 'arch-guardrails.test.ts'
  },
  {
    id: 'SEC-VERIFY-003',
    bin: 'pnpm',
    args: ['--filter', '@edge-foundation/security', 'run', 'test'],
    label: '@edge-foundation/security tests'
  },
  {
    id: 'SEC-VERIFY-004',
    bin: 'cargo',
    args: ['test', '--manifest-path', 'services/Cargo.toml', '--workspace'],
    label: 'Rust workspace tests'
  }
];

export async function runVerifySuiteScanner({ rootDir, skipVerify = false }) {
  const controls = [];
  const findings = [];
  const tools = [];

  if (skipVerify) {
    for (const c of CHECKS) {
      controls.push(createControlResult({ id: c.id, pillar: 'verify', status: 'SKIP', detail: 'Skipped (--skip-verify)' }));
    }
    return { pillar: 'verify', controls, findings, tools };
  }

  for (const check of CHECKS) {
    const res = runCommand(check.bin, check.args, { cwd: rootDir, timeout: 180_000 });
    const ok = res.exitCode === 0;
    tools.push({ name: check.label, status: ok ? 'pass' : 'fail', detail: ok ? 'exit 0' : `exit ${res.exitCode}` });
    if (!ok) {
      const meta = CONTROL_BY_ID.get(check.id);
      const tail = (res.stderr || res.stdout || '').trim().split(/\r?\n/).slice(-5).join(' | ');
      findings.push(
        createFinding({
          controlId: check.id,
          pillar: 'verify',
          severity: meta?.severity ?? 'HIGH',
          title: meta?.title ?? check.label,
          message: `${check.label} failed (exit ${res.exitCode})${tail ? `: ${tail}` : ''}`,
          cwe: meta?.cwe,
          remediation: meta?.remediation
        })
      );
    }
    controls.push(
      createControlResult({
        id: check.id,
        pillar: 'verify',
        status: ok ? 'PASS' : 'FAIL',
        detail: ok ? `${check.label} passed` : `${check.label} failed (exit ${res.exitCode})`,
        findingsCount: ok ? 0 : 1
      })
    );
  }

  return { pillar: 'verify', controls, findings, tools };
}
