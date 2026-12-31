#!/usr/bin/env node
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { findLineNumber, safeReadText } from './lib/fs-walk.mjs';
import { runCommand } from './lib/optional-tools.mjs';

const ROOT_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const HOOK_MARKER = '# edge-foundation-sec-precommit';

const SECRET_FILE_RE = /(?:^|\/)(?:\.env(?:\.[^/]+)?|\.dev\.vars(?:\.[^/]+)?|[^/]+\.(?:pem|key))$/;
const SECRET_FILE_ALLOW_RE = /\.example$|\.sample$|\.template$/;

const CHECK_PATTERNS = [
  { id: 'SEC-SECRET-001', sev: 'CRITICAL', label: 'OpenAI/Stripe secret key', re: /\bsk-(?:live|proj|test)?-?[A-Za-z0-9]{20,}\b/g },
  { id: 'SEC-SECRET-001', sev: 'CRITICAL', label: 'GitHub token', re: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{30,}\b/g },
  { id: 'SEC-SECRET-001', sev: 'CRITICAL', label: 'AWS access key ID', re: /\bAKIA[0-9A-Z]{16}\b/g },
  { id: 'SEC-SECRET-001', sev: 'CRITICAL', label: 'Slack token', re: /\bxox[baprs]-[A-Za-z0-9-]{20,}\b/g },
  { id: 'SEC-SECRET-001', sev: 'CRITICAL', label: 'Private key block', re: /-----BEGIN (?:RSA |EC |OPENSSH |PGP |DSA )?PRIVATE KEY-----/g },
  {
    id: 'SEC-CRYPTO-001',
    sev: 'HIGH',
    label: 'Math.random() in runtime code',
    filter: (rel) => (rel.startsWith('packages/') || rel.startsWith('apps/edge-gateway/src/')) && rel.endsWith('.ts') && !rel.includes('/tests/') && !rel.endsWith('.test.ts'),
    re: /Math\.random\s*\(/g
  },
  {
    id: 'SEC-CF-001',
    sev: 'HIGH',
    label: 'passThroughOnException()',
    filter: (rel) => rel.endsWith('.ts') && !rel.startsWith('scripts/') && !rel.includes('/tests/'),
    re: /passThroughOnException/g
  },
  {
    id: 'SEC-XSS-001',
    sev: 'HIGH',
    label: 'Unsafe DOM/eval sink',
    filter: (rel) => rel.startsWith('apps/web/src/') && /\.(?:svelte|ts|js)$/.test(rel),
    re: /\{@html\s|\.innerHTML\s*=|\.outerHTML\s*=|\bdocument\.write\s*\(|\beval\s*\(|\bnew\s+Function\s*\(/g
  },
  {
    id: 'SEC-SQLI-001',
    sev: 'CRITICAL',
    label: 'format! SQL interpolation',
    filter: (rel) => rel.startsWith('services/') && rel.endsWith('.rs'),
    re: /sqlx::query(?:_as|_scalar)?\s*\(\s*&?\s*format!/g
  },
  {
    id: 'SEC-RUST-001',
    sev: 'HIGH',
    label: 'unsafe Rust code',
    filter: (rel) => rel.startsWith('services/') && rel.endsWith('.rs'),
    re: /\bunsafe\s+(?:\{|fn\s|impl\s|trait\s)/g
  },
  {
    id: 'SEC-RUST-002',
    sev: 'HIGH',
    label: 'CorsLayer::permissive()',
    filter: (rel) => rel.startsWith('services/') && rel.endsWith('.rs'),
    re: /CorsLayer::permissive\(\)/g
  }
];

function installHook(force = false) {
  const gitDir = resolve(ROOT_DIR, '.git');
  if (!existsSync(gitDir)) {
    console.error('ERROR: .git directory not found. Initialize git first.');
    process.exit(1);
  }
  const hooksDir = resolve(gitDir, 'hooks');
  mkdirSync(hooksDir, { recursive: true });
  const hookPath = resolve(hooksDir, 'pre-commit');

  if (existsSync(hookPath)) {
    const existing = readFileSync(hookPath, 'utf8');
    if (existing.includes(HOOK_MARKER) && !force) {
      console.log('Pre-commit security hook is already installed.');
      return;
    }
    if (!existing.includes(HOOK_MARKER) && !force) {
      console.error(`WARNING: Existing non-edge-foundation pre-commit hook found at ${hookPath}. Re-run with --force to replace.`);
      process.exit(1);
    }
  }

  const script = `#!/bin/sh
${HOOK_MARKER}
pnpm run sec:precommit
`;
  writeFileSync(hookPath, script, 'utf8');
  chmodSync(hookPath, 0o755);
  console.log(`Installed pre-commit security hook at ${hookPath}`);
}

function scanStaged() {
  const diff = runCommand('git', ['diff', '--cached', '--name-only', '--diff-filter=ACM'], {
    cwd: ROOT_DIR,
    timeout: 10_000
  });
  if (diff.exitCode !== 0) {
    console.error('Failed to list staged git files.');
    process.exit(1);
  }
  const files = diff.stdout
    .split(/\r?\n/)
    .map((s) => s.trim().replaceAll('\\', '/'))
    .filter(Boolean);

  if (files.length === 0) {
    console.log('No staged files to scan.');
    return;
  }

  const violations = [];
  for (const rel of files) {
    if (SECRET_FILE_RE.test(rel) && !SECRET_FILE_ALLOW_RE.test(rel)) {
      violations.push({ sev: 'CRITICAL', id: 'SEC-SECRET-002', file: rel, line: 1, msg: 'Forbidden secret/key file staged for commit' });
      continue;
    }
    if (rel.startsWith('scripts/security/') || rel === 'pnpm-lock.yaml' || rel === 'services/Cargo.lock') {
      continue;
    }
    const content = safeReadText(resolve(ROOT_DIR, rel));
    if (!content) continue;
    for (const check of CHECK_PATTERNS) {
      if (check.filter && !check.filter(rel)) continue;
      check.re.lastIndex = 0;
      let m;
      while ((m = check.re.exec(content)) !== null) {
        if (check.id === 'SEC-SECRET-001' && /example|placeholder|dummy|your_/i.test(m[0])) continue;
        violations.push({
          sev: check.sev,
          id: check.id,
          file: rel,
          line: findLineNumber(content, m.index),
          msg: check.label
        });
      }
    }
  }

  if (violations.length > 0) {
    console.error(`\nBLOCKED: Pre-commit security scan found ${violations.length} issue(s):`);
    for (const v of violations) {
      console.error(`  [${v.sev}] ${v.id} (${v.file}:${v.line}): ${v.msg}`);
    }
    process.exit(1);
  }
  console.log(`Pre-commit security scan passed (${files.length} staged file(s) checked).`);
}

const args = process.argv.slice(2);
if (args.includes('--install-hook')) {
  installHook(args.includes('--force'));
} else {
  scanStaged();
}
