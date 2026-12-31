import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const IGNORE_DIRS = new Set([
	'node_modules',
	'.git',
	'target',
	'dist',
	'build',
	'.svelte-kit',
	'.wrangler',
	'.cloudflare',
	'.codegraph',
	'.sec-reports'
]);

function walkFiles(dir: string): string[] {
	if (!existsSync(dir)) return [];
	const out: string[] = [];
	for (const entry of readdirSync(dir)) {
		if (IGNORE_DIRS.has(entry)) continue;
		const full = resolve(dir, entry);
		const st = statSync(full);
		if (st.isDirectory()) {
			out.push(...walkFiles(full));
		} else {
			out.push(relative(ROOT_DIR, full).replaceAll('\\', '/'));
		}
	}
	return out.sort();
}

describe('security guardrails', () => {
	const allFiles = walkFiles(ROOT_DIR);

	it('blocks Math.random() in security, gateway, and adapter code', () => {
		const violations: string[] = [];
		for (const rel of allFiles) {
			if (!rel.startsWith('packages/') && !rel.startsWith('apps/edge-gateway/src/')) continue;
			if (!rel.endsWith('.ts') || rel.includes('/tests/')) continue;
			const content = readFileSync(resolve(ROOT_DIR, rel), 'utf8');
			if (content.includes('Math.random(')) {
				violations.push(rel);
			}
		}
		assert.deepEqual(violations, []);
	});

	it('blocks passThroughOnException() fail-open usage', () => {
		const violations: string[] = [];
		for (const rel of allFiles) {
			if (!rel.endsWith('.ts') || rel.startsWith('scripts/')) continue;
			const content = readFileSync(resolve(ROOT_DIR, rel), 'utf8');
			if (content.includes('passThroughOnException')) {
				violations.push(rel);
			}
		}
		assert.deepEqual(violations, []);
	});

	it('blocks unsafe Rust, permissive CORS, and format! SQL interpolation in services/', () => {
		const cargoToml = readFileSync(resolve(ROOT_DIR, 'services/Cargo.toml'), 'utf8');
		assert.match(cargoToml, /unsafe_code\s*=\s*"forbid"/);

		const violations: string[] = [];
		for (const rel of allFiles) {
			if (!rel.startsWith('services/') || !rel.endsWith('.rs')) continue;
			const content = readFileSync(resolve(ROOT_DIR, rel), 'utf8');
			if (content.includes('CorsLayer::permissive()')) {
				violations.push(`${rel}: CorsLayer::permissive()`);
			}
			if (/sqlx::query\s*\(\s*&?\s*format!/.test(content)) {
				violations.push(`${rel}: sqlx::query(format!(...))`);
			}
		}
		assert.deepEqual(violations, []);
	});

	it('enforces non-root USER and HEALTHCHECK in every Dockerfile', () => {
		const dockerfiles = allFiles.filter(
			(f) => f.endsWith('Dockerfile') || f.includes('Dockerfile.')
		);
		assert.ok(dockerfiles.length >= 3, 'Expected web, gateway, and rust service Dockerfiles');
		for (const rel of dockerfiles) {
			const content = readFileSync(resolve(ROOT_DIR, rel), 'utf8');
			const userMatch = content.match(/^USER\s+(\S+)/m);
			assert.ok(userMatch && userMatch[1] !== 'root' && userMatch[1] !== '0', `${rel} must set non-root USER`);
			assert.match(content, /^HEALTHCHECK\s+/m, `${rel} must define HEALTHCHECK`);
		}
	});

	it('hardens escape-hatch docker-compose.exit.yml (internal networks, cap_drop ALL, 0 DB host ports)', () => {
		const compose = readFileSync(resolve(ROOT_DIR, 'infra/docker/docker-compose.exit.yml'), 'utf8');
		assert.match(compose, /mesh-net:\s*\n\s*internal:\s*true/);
		assert.match(compose, /data-net:\s*\n\s*internal:\s*true/);
		assert.ok((compose.match(/cap_drop:/g) ?? []).length >= 6, 'All app/data services must drop capabilities');
		assert.ok(
			!/^\s*-\s*["']?[^"'\n]*:(?:5432|6379|4222|9000)(?:\/(?:tcp|udp))?["']?\s*$/m.test(compose),
			'DB/storage ports must NOT be published on host'
		);
	});
});
