#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { renderArchitectureHtml } from './arch-html.mjs';
import { buildArchitectureModel, DEFAULT_ROOT_DIR } from './arch-model.mjs';

function parseArgs(argv) {
	const args = {
		open: false,
		json: false,
		out: '.codegraph/arch-map.html'
	};
	for (let i = 0; i < argv.length; i += 1) {
		const token = argv[i];
		if (token === '--open') args.open = true;
		else if (token === '--json') args.json = true;
		else if (token === '--out' && argv[i + 1]) {
			args.out = argv[i + 1];
			i += 1;
		}
	}
	return args;
}

function openInBrowser(filePath) {
	const cmd =
		process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'cmd' : 'xdg-open';
	const cmdArgs = process.platform === 'win32' ? ['/c', 'start', '', filePath] : [filePath];
	const res = spawnSync(cmd, cmdArgs, { stdio: 'ignore' });
	if (res.status !== 0) {
		console.warn(`Could not open browser automatically. Open manually: ${filePath}`);
	}
}

const args = parseArgs(process.argv.slice(2));
const model = buildArchitectureModel(DEFAULT_ROOT_DIR);
const outPath = resolve(DEFAULT_ROOT_DIR, args.out);
mkdirSync(dirname(outPath), { recursive: true });
writeFileSync(outPath, renderArchitectureHtml(model), 'utf8');

if (args.json) {
	console.log(JSON.stringify(model, null, 2));
} else {
	const s = model.stats;
	console.log('');
	console.log(`Edge Foundation — Architecture Health (${model.healthScore}/100 ${model.healthStatus}, ${model.elapsedMs} ms)`);
	console.log(`  Modules / Layers : ${s.totalModules} modules (DAG depth ${s.maxDagDepth}, density ${s.densityPercent}%)`);
	console.log(`  Source / Tests   : ${s.sourceFiles} source / ${s.testFiles} test files`);
	console.log(`  Dependency Edges : ${s.totalEdges} edges (${s.circularPairs} mutual pairs, ${s.sccCount} SCCs)`);
	console.log('  Health Checks:');
	for (const chk of model.checks) {
		console.log(`    [${chk.pass ? 'PASS' : 'FAIL'}] ${chk.label} — ${chk.detail}`);
	}
	console.log(`  HTML Dashboard   : ${outPath}`);
	console.log('');
}

if (args.open) {
	openInBrowser(outPath);
}

if (model.healthScore < 100) {
	process.exitCode = 1;
}
