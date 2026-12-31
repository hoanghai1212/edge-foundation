#!/usr/bin/env node
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runOptionalCommand } from './lib/optional-tools.mjs';

const DEFAULT_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

export function parsePnpmLockComponents(lockText) {
  const seen = new Set();
  const components = [];
  let inPackages = false;

  for (const rawLine of lockText.split(/\r?\n/)) {
    if (/^packages:\s*$/.test(rawLine)) {
      inPackages = true;
      continue;
    }
    if (inPackages && /^[a-zA-Z]/.test(rawLine)) {
      inPackages = false;
      continue;
    }
    if (!inPackages) continue;
    const match = rawLine.match(/^\s{2}'?(@?[^@:'\s]+)@([^'(:]+)(?:\([^)]*\))?'?:\s*$/);
    if (!match) continue;
    const name = match[1];
    const version = match[2];
    const purl = `pkg:npm/${name}@${version}`;
    if (seen.has(purl)) continue;
    seen.add(purl);
    components.push({
      type: 'library',
      name,
      version,
      purl
    });
  }
  return components;
}

export function parseCargoLockComponents(lockText) {
  const seen = new Set();
  const components = [];
  const blocks = lockText.split(/\[\[package\]\]/);
  for (const block of blocks.slice(1)) {
    const nameMatch = block.match(/^name\s*=\s*"([^"]+)"/m);
    const verMatch = block.match(/^version\s*=\s*"([^"]+)"/m);
    if (!nameMatch || !verMatch) continue;
    const name = nameMatch[1];
    const version = verMatch[1];
    const purl = `pkg:cargo/${name}@${version}`;
    if (seen.has(purl)) continue;
    seen.add(purl);
    components.push({
      type: 'library',
      name,
      version,
      purl
    });
  }
  return components;
}

export function generateFallbackCycloneDx(rootDir) {
  const components = [];
  const pnpmPath = resolve(rootDir, 'pnpm-lock.yaml');
  if (existsSync(pnpmPath)) {
    components.push(...parsePnpmLockComponents(readFileSync(pnpmPath, 'utf8')));
  }
  const cargoPath = resolve(rootDir, 'services/Cargo.lock');
  if (existsSync(cargoPath)) {
    components.push(...parseCargoLockComponents(readFileSync(cargoPath, 'utf8')));
  }
  return {
    bomFormat: 'CycloneDX',
    specVersion: '1.5',
    version: 1,
    metadata: {
      timestamp: new Date().toISOString(),
      tools: [
        {
          vendor: 'edge-foundation',
          name: 'edge-foundation-sbom-fallback',
          version: '1.0.0'
        }
      ],
      component: {
        type: 'application',
        name: 'edge-foundation'
      }
    },
    components
  };
}

function main() {
  const args = process.argv.slice(2);
  let outDir = '.sec-reports';
  let rootDir = DEFAULT_ROOT;
  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === '--out' && args[i + 1]) outDir = args[++i];
    if (args[i] === '--root' && args[i + 1]) rootDir = resolve(args[++i]);
  }

  const outAbs = resolve(rootDir, outDir);
  mkdirSync(outAbs, { recursive: true });
  const outFile = resolve(outAbs, 'sbom.cdx.json');

  const trivy = runOptionalCommand(
    'trivy',
    ['fs', '--format', 'cyclonedx', '--output', outFile, '--quiet', '.'],
    { cwd: rootDir, timeout: 120_000 }
  );

  if (trivy.available && trivy.exitCode === 0 && existsSync(outFile)) {
    console.log(`Generated CycloneDX SBOM via trivy -> ${outDir}/sbom.cdx.json`);
    return;
  }

  const bom = generateFallbackCycloneDx(rootDir);
  writeFileSync(outFile, `${JSON.stringify(bom, null, 2)}\n`, 'utf8');
  console.log(
    `Generated CycloneDX 1.5 SBOM via lockfile parser (${bom.components.length} components) -> ${outDir}/sbom.cdx.json`
  );
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  main();
}
