import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, posix, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const DEFAULT_ROOT_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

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

const SOURCE_EXTS = new Set(['.ts', '.js', '.mjs', '.svelte', '.rs']);

function walkFiles(dir, rootDir) {
	if (!existsSync(dir)) return [];
	const out = [];
	for (const entry of readdirSync(dir)) {
		if (IGNORE_DIRS.has(entry)) continue;
		const full = resolve(dir, entry);
		const st = statSync(full);
		if (st.isDirectory()) {
			out.push(...walkFiles(full, rootDir));
		} else {
			out.push(relative(rootDir, full).replaceAll('\\', '/'));
		}
	}
	return out.sort();
}

function isSourceFile(relPath) {
	for (const ext of SOURCE_EXTS) {
		if (relPath.endsWith(ext)) return true;
	}
	return false;
}

function isTestFile(relPath) {
	return (
		relPath.includes('/tests/') ||
		relPath.endsWith('.test.ts') ||
		relPath.endsWith('.spec.ts') ||
		relPath.endsWith('.test.mjs')
	);
}

function stripJsonComments(src) {
	return src
		.replace(/\/\*[\s\S]*?\*\//g, '')
		.replace(/(^|[^:\\])\/\/.*$/gm, '$1');
}

export function classifyNode(relPath) {
	if (relPath.startsWith('apps/web/src/lib/features/')) {
		const slug = relPath.split('/')[5] ?? 'unknown';
		return { id: `web:feature:${slug}`, label: `Web / ${slug}`, layer: 'frontend', kind: 'feature', taskModule: slug };
	}
	if (relPath.startsWith('apps/web/src/lib/ui/')) {
		return { id: 'web:ui', label: 'Web UI Primitives', layer: 'frontend', kind: 'shared', taskModule: 'web' };
	}
	if (relPath.startsWith('apps/web/src/lib/api/')) {
		return { id: 'web:api', label: 'Web API Client', layer: 'frontend', kind: 'shared', taskModule: 'web' };
	}
	if (relPath.startsWith('apps/web/src/lib/shell/')) {
		return { id: 'web:nav', label: 'Web Nav Registry', layer: 'frontend', kind: 'shared', taskModule: 'web' };
	}
	if (relPath.startsWith('apps/web/src/')) {
		return { id: 'web:routes', label: 'Web Routes & Layout', layer: 'frontend', kind: 'composition', taskModule: 'web' };
	}
	if (relPath.startsWith('apps/edge-gateway/src/')) {
		return { id: 'edge-gateway', label: 'Edge Gateway (Hono)', layer: 'edge', kind: 'composition', taskModule: 'edge-gateway' };
	}
	if (relPath.startsWith('packages/')) {
		const pkg = relPath.split('/')[1] ?? 'unknown';
		return { id: `pkg:${pkg}`, label: `@ef/${pkg}`, layer: 'platform', kind: 'shared', taskModule: 'packages' };
	}
	if (relPath.startsWith('services/api/src/modules/')) {
		const slug = relPath.split('/')[4];
		if (!slug || slug.endsWith('.rs')) {
			return { id: 'rust:api-core', label: 'Rust API Host', layer: 'domain', kind: 'composition', taskModule: 'items' };
		}
		return { id: `rust:module:${slug}`, label: `Rust / ${slug}`, layer: 'domain', kind: 'feature', taskModule: slug };
	}
	if (relPath.startsWith('services/api/src/')) {
		return { id: 'rust:api-core', label: 'Rust API Host', layer: 'domain', kind: 'composition', taskModule: 'items' };
	}
	if (relPath.startsWith('services/crates/')) {
		const crate = relPath.split('/')[2] ?? 'unknown';
		return { id: `rust:crate:${crate}`, label: crate, layer: 'crates', kind: 'shared', taskModule: 'packages' };
	}
	return null;
}

function extractJsSpecifiers(content) {
	const specs = [];
	const re = /(?:import|export)\s+(?:type\s+)?(?:[\s\S]*?\s+from\s+)?['"]([^'"]+)['"]/g;
	let match;
	while ((match = re.exec(content)) !== null) {
		if (match[1]) specs.push(match[1]);
	}
	return specs;
}

function resolveJsTarget(fromRel, spec, fileSet) {
	if (spec.startsWith('@edge-foundation/')) {
		const pkg = spec.slice('@edge-foundation/'.length).split('/')[0];
		return `pkg:${pkg}`;
	}
	let base = null;
	if (spec.startsWith('#lib/')) {
		base = `apps/web/src/lib/${spec.slice('#lib/'.length)}`;
	} else if (spec.startsWith('.')) {
		base = posix.normalize(posix.join(posix.dirname(fromRel), spec));
	} else {
		return null;
	}

	const candidates = [base];
	if (base.endsWith('.js')) {
		candidates.push(`${base.slice(0, -3)}.ts`);
		candidates.push(`${base.slice(0, -3)}.svelte`);
	}
	candidates.push(`${base}.ts`, `${base}.js`, `${base}.svelte`, `${base}/index.ts`, `${base}/index.js`);

	for (const cand of candidates) {
		if (fileSet.has(cand)) {
			const node = classifyNode(cand);
			return node ? node.id : null;
		}
	}
	return null;
}

function extractRustTargets(fromRel, content) {
	const targets = [];
	const crateRe = /\buse\s+(foundation_[a-z0-9_]+)\b|\b(foundation_[a-z0-9_]+)::/g;
	let match;
	while ((match = crateRe.exec(content)) !== null) {
		const rawCrate = match[1] ?? match[2];
		if (!rawCrate) continue;
		const dashName = rawCrate.replaceAll('_', '-');
		if (!fromRel.startsWith(`services/crates/${dashName}/`)) {
			targets.push(`rust:crate:${dashName}`);
		}
	}

	if (fromRel.startsWith('services/api/src/')) {
		const modRe = /\bcrate::modules::([a-z][a-z0-9_]*)\b/g;
		while ((match = modRe.exec(content)) !== null) {
			if (match[1]) targets.push(`rust:module:${match[1]}`);
		}
		if (/\bcrate::(?:ports|middleware)\b/.test(content)) {
			targets.push('rust:api-core');
		}
	}
	return targets;
}

export function detectCycles(edges, nodeIds) {
	const adj = new Map();
	const edgeSet = new Set();
	for (const id of nodeIds) adj.set(id, []);
	for (const edge of edges) {
		if (!adj.has(edge.source) || !adj.has(edge.target) || edge.source === edge.target) continue;
		adj.get(edge.source).push(edge.target);
		edgeSet.add(`${edge.source}->${edge.target}`);
	}

	const mutualPairs = [];
	const seenPair = new Set();
	for (const edge of edges) {
		const rev = `${edge.target}->${edge.source}`;
		if (edgeSet.has(rev)) {
			const pairKey = [edge.source, edge.target].sort().join('<>');
			if (!seenPair.has(pairKey)) {
				seenPair.add(pairKey);
				mutualPairs.push([edge.source, edge.target].sort());
			}
		}
	}

	let index = 0;
	const indices = new Map();
	const lowlink = new Map();
	const onStack = new Set();
	const stack = [];
	const components = [];

	function strongConnect(v) {
		indices.set(v, index);
		lowlink.set(v, index);
		index += 1;
		stack.push(v);
		onStack.add(v);

		for (const w of adj.get(v) ?? []) {
			if (!indices.has(w)) {
				strongConnect(w);
				lowlink.set(v, Math.min(lowlink.get(v), lowlink.get(w)));
			} else if (onStack.has(w)) {
				lowlink.set(v, Math.min(lowlink.get(v), indices.get(w)));
			}
		}

		if (lowlink.get(v) === indices.get(v)) {
			const comp = [];
			for (;;) {
				const w = stack.pop();
				onStack.delete(w);
				comp.push(w);
				if (w === v) break;
			}
			if (comp.length > 1) {
				components.push(comp.sort());
			}
		}
	}

	for (const id of [...nodeIds].sort()) {
		if (!indices.has(id)) strongConnect(id);
	}

	return { mutualPairs, components };
}

function computeMaxDagDepth(edges, nodeIds) {
	const adj = new Map();
	for (const id of nodeIds) adj.set(id, []);
	for (const edge of edges) {
		if (adj.has(edge.source) && adj.has(edge.target) && edge.source !== edge.target) {
			adj.get(edge.source).push(edge.target);
		}
	}
	const memo = new Map();
	const visiting = new Set();
	function dfs(u) {
		if (memo.has(u)) return memo.get(u);
		if (visiting.has(u)) return 1;
		visiting.add(u);
		let best = 1;
		for (const v of adj.get(u) ?? []) {
			best = Math.max(best, 1 + dfs(v));
		}
		visiting.delete(u);
		memo.set(u, best);
		return best;
	}
	let maxDepth = 0;
	for (const id of nodeIds) {
		maxDepth = Math.max(maxDepth, dfs(id));
	}
	return maxDepth;
}

function evaluateHealthChecks(rootDir, allFiles, sourceFiles, edges, cycles) {
	const checks = [];

	// 1. Cycles
	checks.push({
		id: 'zero-cycles',
		label: 'Zero Circular Dependencies',
		pass: cycles.mutualPairs.length === 0 && cycles.components.length === 0,
		detail:
			cycles.components.length === 0
				? '0 mutual pairs, 0 SCCs'
				: `${cycles.mutualPairs.length} mutual pairs, ${cycles.components.length} SCCs`
	});

	// 2. Cloudflare lock-in
	const cfLockinRe =
		/(?:from\s+['"]cloudflare:|\bKVNamespace\b|\bR2Bucket\b|\bHyperdrive\b|\bMessageBatch\b)/;
	const allowedCf = ['packages/adapters-cloudflare/', 'apps/edge-gateway/src/entry.cloudflare.ts'];
	const cfViolations = sourceFiles.filter((rel) => {
		if (!rel.endsWith('.ts') && !rel.endsWith('.svelte')) return false;
		if (allowedCf.some((p) => rel === p || rel.startsWith(p))) return false;
		return cfLockinRe.test(readFileSync(resolve(rootDir, rel), 'utf8'));
	});
	checks.push({
		id: 'cf-portability',
		label: 'Zero Cloudflare Lock-In',
		pass: cfViolations.length === 0,
		detail: cfViolations.length === 0 ? 'Isolated to adapters-cloudflare/' : cfViolations.join(', ')
	});

	// 3. Cross-module Rust imports
	const crossMod = edges.filter(
		(e) =>
			e.source.startsWith('rust:module:') &&
			e.target.startsWith('rust:module:') &&
			e.source !== e.target
	);
	checks.push({
		id: 'rust-module-isolation',
		label: 'Zero Cross-Module Rust Imports',
		pass: crossMod.length === 0,
		detail: crossMod.length === 0 ? 'All domain slices isolated' : crossMod.map((e) => `${e.source}->${e.target}`).join(', ')
	});

	// 4. Single AI Gateway
	const directAiRe =
		/(?:api\.openai\.com|api\.anthropic\.com|11434\/api|from\s+['"](?:openai|@anthropic-ai\/sdk)['"])/;
	const aiViolations = sourceFiles.filter((rel) => {
		if (!rel.startsWith('services/api/src/modules/') && !rel.startsWith('apps/edge-gateway/src/app.ts')) {
			return false;
		}
		return directAiRe.test(readFileSync(resolve(rootDir, rel), 'utf8'));
	});
	checks.push({
		id: 'single-ai-gateway',
		label: 'Single AI Gateway',
		pass: aiViolations.length === 0,
		detail: aiViolations.length === 0 ? 'All AI routed via AiPort' : aiViolations.join(', ')
	});

	// 5. Canonical UI primitives
	const workspaces = sourceFiles.filter(
		(f) => f.startsWith('apps/web/src/lib/features/') && f.endsWith('Workspace.svelte')
	);
	const uiViolations = workspaces.filter((rel) => {
		const content = readFileSync(resolve(rootDir, rel), 'utf8');
		return !/from\s+["'](?:#lib\/ui|\$lib\/ui|\.\.\/\.\.\/ui)\/index\.js["']/.test(content);
	});
	checks.push({
		id: 'canonical-ui-primitives',
		label: 'Canonical UI Primitives',
		pass: uiViolations.length === 0 && workspaces.length > 0,
		detail:
			uiViolations.length === 0
				? `${workspaces.length}/${workspaces.length} workspaces compliant`
				: uiViolations.join(', ')
	});

	// 6. Wrangler hygiene
	const tomlFiles = allFiles.filter((f) => f.endsWith('wrangler.toml'));
	const jsoncFiles = allFiles.filter(
		(f) => f.endsWith('wrangler.jsonc') || f.endsWith('wrangler.containers.jsonc')
	);
	const wranglerIssues = [...tomlFiles];
	const secretKeyRe = /(SECRET|PASSWORD|TOKEN|API_KEY|PRIVATE_KEY)/i;
	for (const rel of jsoncFiles) {
		try {
			const parsed = JSON.parse(stripJsonComments(readFileSync(resolve(rootDir, rel), 'utf8')));
			if (!parsed.compatibility_flags?.includes('nodejs_compat')) wranglerIssues.push(`${rel}: missing nodejs_compat`);
			if (parsed.observability?.enabled !== true) wranglerIssues.push(`${rel}: observability disabled`);
			for (const key of Object.keys(parsed.vars ?? {})) {
				if (secretKeyRe.test(key)) wranglerIssues.push(`${rel}: secret in vars (${key})`);
			}
		} catch {
			wranglerIssues.push(`${rel}: invalid JSONC`);
		}
	}
	checks.push({
		id: 'wrangler-hygiene',
		label: 'Wrangler Config Hygiene',
		pass: wranglerIssues.length === 0 && jsoncFiles.length > 0,
		detail:
			wranglerIssues.length === 0
				? `${jsoncFiles.length} wrangler JSONC configs verified`
				: wranglerIssues.join(', ')
	});

	// 7. Taskboard & CodeGraph sync
	const indexJsonPath = resolve(rootDir, 'tasks/index.json');
	const indexTsPath = resolve(rootDir, 'tasks/codegraph-index.ts');
	const hasBoard = existsSync(indexJsonPath) && existsSync(indexTsPath);
	checks.push({
		id: 'taskboard-codegraph-sync',
		label: 'Taskboard & CodeGraph Index',
		pass: hasBoard,
		detail: hasBoard ? 'tasks/codegraph-index.ts present' : 'Run pnpm board:sync'
	});

	return checks;
}

export function buildArchitectureModel(rootDir = DEFAULT_ROOT_DIR) {
	const t0 = performance.now();
	const allFiles = ['apps', 'packages', 'services'].flatMap((dir) =>
		walkFiles(resolve(rootDir, dir), rootDir)
	);
	const codeFiles = allFiles.filter(isSourceFile);
	const sourceFiles = codeFiles.filter((f) => !isTestFile(f));
	const testFiles = codeFiles.filter(isTestFile);
	const fileSet = new Set(sourceFiles);

	const nodeMap = new Map();
	const ensureNode = (meta) => {
		if (!nodeMap.has(meta.id)) {
			nodeMap.set(meta.id, {
				...meta,
				sourceCount: 0,
				testCount: 0,
				files: [],
				inbound: 0,
				outbound: 0,
				tasks: { total: 0, open: 0, done: 0 }
			});
		}
		return nodeMap.get(meta.id);
	};

	for (const rel of sourceFiles) {
		const meta = classifyNode(rel);
		if (!meta) continue;
		const node = ensureNode(meta);
		node.sourceCount += 1;
		node.files.push(rel);
	}
	for (const rel of testFiles) {
		const meta = classifyNode(rel);
		if (!meta) continue;
		const node = ensureNode(meta);
		node.testCount += 1;
	}

	const edgeMap = new Map();
	const addEdge = (source, target, fromFile) => {
		if (!source || !target || source === target) return;
		if (!nodeMap.has(source) || !nodeMap.has(target)) return;
		const key = `${source}->${target}`;
		const existing = edgeMap.get(key) ?? { source, target, weight: 0, samples: [] };
		existing.weight += 1;
		if (existing.samples.length < 4 && !existing.samples.includes(fromFile)) {
			existing.samples.push(fromFile);
		}
		edgeMap.set(key, existing);
	};

	for (const rel of sourceFiles) {
		const srcMeta = classifyNode(rel);
		if (!srcMeta) continue;
		const content = readFileSync(resolve(rootDir, rel), 'utf8');
		if (rel.endsWith('.rs')) {
			for (const target of extractRustTargets(rel, content)) {
				addEdge(srcMeta.id, target, rel);
			}
		} else {
			for (const spec of extractJsSpecifiers(content)) {
				const target = resolveJsTarget(rel, spec, fileSet);
				if (target) addEdge(srcMeta.id, target, rel);
			}
		}
	}

	const edges = [...edgeMap.values()].sort((a, b) =>
		`${a.source}->${a.target}`.localeCompare(`${b.source}->${b.target}`)
	);
	for (const edge of edges) {
		nodeMap.get(edge.source).outbound += 1;
		nodeMap.get(edge.target).inbound += 1;
	}

	// Overlay module task stats from tasks/index.json if present
	const taskIndexPath = resolve(rootDir, 'tasks/index.json');
	if (existsSync(taskIndexPath)) {
		try {
			const snap = JSON.parse(readFileSync(taskIndexPath, 'utf8'));
			const modStats = new Map((snap.modules ?? []).map((m) => [m.slug, m]));
			for (const node of nodeMap.values()) {
				const ms = modStats.get(node.taskModule);
				if (ms) {
					node.tasks = { total: ms.total, open: ms.open, done: ms.done };
				}
			}
		} catch {
			// Skip malformed snapshot
		}
	}

	const layerOrder = { frontend: 0, edge: 1, platform: 2, domain: 3, crates: 4 };
	const nodes = [...nodeMap.values()].sort((a, b) => {
		const lo = (layerOrder[a.layer] ?? 9) - (layerOrder[b.layer] ?? 9);
		return lo !== 0 ? lo : a.id.localeCompare(b.id);
	});
	const nodeIds = nodes.map((n) => n.id);
	// Check cycles strictly across feature, shared package, and crate modules
	// (composition roots like `services/api` AppState host naturally wire features in both directions).
	const moduleNodeIds = nodes.filter((n) => n.kind !== 'composition').map((n) => n.id);
	const cycles = detectCycles(edges, moduleNodeIds);
	const maxDagDepth = computeMaxDagDepth(
		edges.filter((e) => moduleNodeIds.includes(e.source) && moduleNodeIds.includes(e.target)),
		moduleNodeIds
	);
	const maxPossibleEdges = nodes.length > 1 ? nodes.length * (nodes.length - 1) : 1;
	const densityPercent = Number(((edges.length / maxPossibleEdges) * 100).toFixed(1));

	const checks = evaluateHealthChecks(rootDir, allFiles, sourceFiles, edges, cycles);
	const passedChecks = checks.filter((c) => c.pass).length;
	const healthScore = Math.round((passedChecks / checks.length) * 100);
	const healthStatus = healthScore === 100 ? 'HEALTHY' : healthScore >= 70 ? 'WARNING' : 'DEGRADED';

	return {
		generatedAt: new Date().toISOString(),
		elapsedMs: Math.round(performance.now() - t0),
		healthScore,
		healthStatus,
		checks,
		stats: {
			totalModules: nodes.length,
			sourceFiles: sourceFiles.length,
			testFiles: testFiles.length,
			totalEdges: edges.length,
			circularPairs: cycles.mutualPairs.length,
			sccCount: cycles.components.length,
			maxDagDepth,
			densityPercent
		},
		cycles,
		nodes,
		edges
	};
}
