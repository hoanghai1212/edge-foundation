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

function stripJsonComments(src: string): string {
	return src
		.replace(/\/\*[\s\S]*?\*\//g, '')
		.replace(/(^|[^:\\])\/\/.*$/gm, '$1');
}

describe('architecture guardrails', () => {
	const allFiles = walkFiles(ROOT_DIR);

	it('prevents Cloudflare vendor lock-in outside adapters-cloudflare and entry.cloudflare.ts', () => {
		const cfLockinRe =
			/(?:from\s+['"]cloudflare:|\bKVNamespace\b|\bR2Bucket\b|\bHyperdrive\b|\bMessageBatch\b)/;
		const allowedPrefixes = [
			'packages/adapters-cloudflare/',
			'apps/edge-gateway/src/entry.cloudflare.ts'
		];
		const violations: string[] = [];
		for (const rel of allFiles) {
			if (!rel.endsWith('.ts') && !rel.endsWith('.svelte')) continue;
			if (rel.startsWith('scripts/') || rel.includes('/tests/')) continue;
			if (allowedPrefixes.some((p) => rel === p || rel.startsWith(p))) continue;
			const content = readFileSync(resolve(ROOT_DIR, rel), 'utf8');
			if (cfLockinRe.test(content)) {
				violations.push(rel);
			}
		}
		assert.deepEqual(violations, []);
	});

	it('blocks cross-module imports inside services/api/src/modules/*', () => {
		const modulesDir = resolve(ROOT_DIR, 'services/api/src/modules');
		const modules = readdirSync(modulesDir).filter((name) =>
			statSync(resolve(modulesDir, name)).isDirectory()
		);
		const violations: string[] = [];
		for (const modName of modules) {
			const files = walkFiles(resolve(modulesDir, modName)).filter((f) => f.endsWith('.rs'));
			for (const rel of files) {
				const content = readFileSync(resolve(ROOT_DIR, rel), 'utf8');
				for (const other of modules) {
					if (other === modName) continue;
					const re = new RegExp(`crate::modules::${other}\\b`);
					if (re.test(content)) {
						violations.push(`${rel} imports module ${other}`);
					}
				}
			}
		}
		assert.deepEqual(violations, []);
	});

	it('enforces Single AI Gateway (no direct LLM SDKs or provider URLs in domain slices)', () => {
		const directAiRe =
			/(?:api\.openai\.com|api\.anthropic\.com|11434\/api|from\s+['"](?:openai|@anthropic-ai\/sdk)['"])/;
		const violations: string[] = [];
		for (const rel of allFiles) {
			if (
				!rel.startsWith('services/api/src/modules/') &&
				!rel.startsWith('apps/edge-gateway/src/app.ts')
			) {
				continue;
			}
			const content = readFileSync(resolve(ROOT_DIR, rel), 'utf8');
			if (directAiRe.test(content)) {
				violations.push(rel);
			}
		}
		assert.deepEqual(violations, []);
	});

	it('enforces wrangler.jsonc best practices (no wrangler.toml, nodejs_compat, observability, no secrets)', () => {
		const tomlConfigs = allFiles.filter((f) => f.endsWith('wrangler.toml'));
		assert.deepEqual(tomlConfigs, [], 'Use wrangler.jsonc instead of wrangler.toml');

		const jsoncConfigs = allFiles.filter(
			(f) => f.endsWith('wrangler.jsonc') || f.endsWith('wrangler.containers.jsonc')
		);
		assert.ok(jsoncConfigs.length >= 2, 'Expected gateway and web wrangler.jsonc files');

		const secretKeyRe = /(SECRET|PASSWORD|TOKEN|API_KEY|PRIVATE_KEY)/i;
		for (const rel of jsoncConfigs) {
			const raw = readFileSync(resolve(ROOT_DIR, rel), 'utf8');
			const parsed = JSON.parse(stripJsonComments(raw)) as {
				compatibility_date?: string;
				compatibility_flags?: string[];
				observability?: { enabled?: boolean };
				vars?: Record<string, string>;
			};
			assert.match(parsed.compatibility_date ?? '', /^\d{4}-\d{2}-\d{2}$/, rel);
			assert.ok(parsed.compatibility_flags?.includes('nodejs_compat'), `${rel} missing nodejs_compat`);
			assert.equal(parsed.observability?.enabled, true, `${rel} observability.enabled must be true`);
			for (const key of Object.keys(parsed.vars ?? {})) {
				assert.ok(!secretKeyRe.test(key), `${rel} var "${key}" looks like a secret; use wrangler secret put`);
			}
		}
	});

	it('enforces canonical UI primitives in every *Workspace.svelte', () => {
		const workspaces = allFiles.filter(
			(f) => f.startsWith('apps/web/src/lib/features/') && f.endsWith('Workspace.svelte')
		);
		assert.ok(workspaces.length >= 1, 'Expected at least one Workspace.svelte');
		for (const rel of workspaces) {
			const content = readFileSync(resolve(ROOT_DIR, rel), 'utf8');
			assert.match(content, /from\s+["'](?:#lib\/ui|\$lib\/ui|\.\.\/\.\.\/ui)\/index\.js["']/, rel);
		}
	});

	it('keeps SQL migration numeric versions unique', () => {
		const migDir = resolve(ROOT_DIR, 'services/migrations');
		const seen = new Map<string, string>();
		for (const file of readdirSync(migDir).sort()) {
			if (!file.endsWith('.sql')) continue;
			const version = file.split('_', 1)[0] ?? '';
			assert.match(version, /^\d{4,}$/, `Migration prefix must be numeric: ${file}`);
			assert.ok(!seen.has(version), `Duplicate migration version ${version}: ${seen.get(version)} and ${file}`);
			seen.set(version, file);
		}
	});

	it('keeps built-in module taskboard and CodeGraph index valid and in sync', async () => {
		const { buildBoardSnapshot } = await import('./board/task-model.mjs');
		const { renderCodeGraphIndexTs } = await import('./board/board-sync.mjs');
		const snapshot = buildBoardSnapshot(ROOT_DIR);
		assert.ok(snapshot.tasks.length >= 1, 'Expected at least one starter task under tasks/');

		const indexJsonPath = resolve(ROOT_DIR, 'tasks/index.json');
		const indexTsPath = resolve(ROOT_DIR, 'tasks/codegraph-index.ts');
		const boardHtmlPath = resolve(ROOT_DIR, 'tasks/board.html');
		assert.ok(existsSync(indexJsonPath), 'Missing tasks/index.json (run pnpm board:sync)');
		assert.ok(existsSync(indexTsPath), 'Missing tasks/codegraph-index.ts (run pnpm board:sync)');
		assert.ok(existsSync(boardHtmlPath), 'Missing tasks/board.html (run pnpm board:sync)');

		assert.equal(
			readFileSync(indexJsonPath, 'utf8'),
			`${JSON.stringify(snapshot, null, 2)}\n`,
			'tasks/index.json is out of sync — run pnpm board:sync'
		);
		assert.equal(
			readFileSync(indexTsPath, 'utf8'),
			renderCodeGraphIndexTs(snapshot),
			'tasks/codegraph-index.ts is out of sync — run pnpm board:sync'
		);
	});
});
