import assert from 'node:assert/strict';
import { dirname, resolve } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { renderArchitectureHtml } from './arch-html.mjs';
import { buildArchitectureModel, detectCycles } from './arch-model.mjs';

const ROOT_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

describe('architecture health dashboard', () => {
	it('reports 100/100 HEALTHY with real cross-layer edges and zero cycles', () => {
		const model = buildArchitectureModel(ROOT_DIR);
		assert.equal(model.healthScore, 100);
		assert.equal(model.healthStatus, 'HEALTHY');
		assert.equal(model.stats.circularPairs, 0);
		assert.equal(model.stats.sccCount, 0);
		assert.ok(model.stats.totalEdges >= 6, 'Expected real dependency edges');

		const edgeIds = new Set(model.edges.map((e) => `${e.source}->${e.target}`));
		assert.ok(edgeIds.has('edge-gateway->pkg:platform-ports'));
		assert.ok(edgeIds.has('edge-gateway->pkg:security'));
		assert.ok(edgeIds.has('web:feature:items->web:ui'));
		assert.ok(edgeIds.has('rust:module:items->rust:crate:foundation-db'));

		const html = renderArchitectureHtml(model);
		assert.match(html, /Edge Foundation — Architecture Health/);
		assert.match(html, /100\/100 · HEALTHY/);
	});

	it('detects synthetic 2-node and 3-node dependency cycles', () => {
		const result = detectCycles(
			[
				{ source: 'a', target: 'b' },
				{ source: 'b', target: 'a' },
				{ source: 'x', target: 'y' },
				{ source: 'y', target: 'z' },
				{ source: 'z', target: 'x' }
			],
			['a', 'b', 'x', 'y', 'z']
		);
		assert.equal(result.mutualPairs.length, 1);
		assert.equal(result.components.length, 2);
	});
});
