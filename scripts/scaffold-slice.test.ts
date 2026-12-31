import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { generateSliceFiles } from './scaffold-slice.mjs';

describe('scaffold-slice generator', () => {
	it('generates isolated backend, migration, frontend, and checklist files', () => {
		const files = generateSliceFiles({ slug: 'orders', label: 'Orders' });
		const paths = files.map((f) => f.relPath);
		assert.ok(paths.includes('services/api/src/modules/orders/routes.rs'));
		assert.ok(paths.some((p) => /^services\/migrations\/\d{4}_orders_slice\.sql$/.test(p)));
		assert.ok(paths.includes('apps/web/src/lib/features/orders/OrdersWorkspace.svelte'));
		assert.ok(paths.includes('apps/web/src/routes/orders/+page.svelte'));
		assert.ok(paths.includes('docs/slices/orders-checklist.md'));
		assert.ok(paths.includes('tasks/orders/ORDERS-001.md'));

		const sql = files.find((f) => f.relPath.endsWith('.sql'))?.content ?? '';
		assert.match(sql, /FORCE ROW LEVEL SECURITY/);

		const svelte = files.find((f) => f.relPath.endsWith('.svelte'))?.content ?? '';
		assert.match(svelte, /from "\.\.\/\.\.\/ui\/index\.js"/);
	});

	it('rejects invalid slice slugs', () => {
		assert.throws(() => generateSliceFiles({ slug: '../evil', label: 'Evil' }));
		assert.throws(() => generateSliceFiles({ slug: 'BadSlug', label: 'Bad' }));
	});
});
