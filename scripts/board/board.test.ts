import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, it } from 'node:test';
import { startBoardServer } from './board-server.mjs';
import { syncBoardArtifacts } from './board-sync.mjs';
import {
	createTaskFile,
	nextTaskIdForModule,
	parseTaskMarkdown,
	serializeTaskMarkdown,
	updateTaskFile,
	validateTasks
} from './task-model.mjs';

const tempDirs: string[] = [];

function makeTempRepo(): string {
	const dir = mkdtempSync(join(tmpdir(), 'ef-board-test-'));
	tempDirs.push(dir);
	mkdirSync(join(dir, 'services/api/src/modules/items'), { recursive: true });
	writeFileSync(join(dir, 'services/api/src/modules/items/service.rs'), 'pub struct ItemService;\n');
	return dir;
}

afterEach(() => {
	while (tempDirs.length > 0) {
		const dir = tempDirs.pop();
		if (dir) rmSync(dir, { recursive: true, force: true });
	}
});

describe('built-in module taskboard', () => {
	it('roundtrips YAML frontmatter and markdown body deterministically', () => {
		const original = {
			id: 'ITEMS-001',
			title: 'Add tenant filter: strict mode',
			module: 'items',
			status: 'in_progress',
			priority: 'high',
			type: 'feature',
			pr: '#12',
			updatedAt: '2026-12-31',
			files: ['services/api/src/modules/items/service.rs'],
			symbols: ['ItemService'],
			body: '## Goal\nFilter strictly by tenant.'
		};
		const raw = serializeTaskMarkdown(original);
		const parsed = parseTaskMarkdown(raw, 'tasks/items/ITEMS-001.md');
		assert.equal(parsed.id, original.id);
		assert.equal(parsed.title, original.title);
		assert.equal(parsed.status, original.status);
		assert.deepEqual(parsed.files, original.files);
		assert.deepEqual(parsed.symbols, original.symbols);
		assert.equal(parsed.body, original.body);
	});

	it('generates sequential task IDs per module', () => {
		const id = nextTaskIdForModule(
			[{ id: 'ITEMS-001' }, { id: 'ITEMS-004' }, { id: 'GW-009' }],
			'items'
		);
		assert.equal(id, 'ITEMS-005');
		assert.equal(nextTaskIdForModule([], 'edge-gateway'), 'GW-001');
	});

	it('creates, updates, validates missing files, and syncs CodeGraph artifacts', () => {
		const root = makeTempRepo();
		const created = createTaskFile(root, {
			module: 'items',
			title: 'Verify RLS policy',
			files: ['services/api/src/modules/items/service.rs'],
			symbols: ['ItemService']
		});
		assert.equal(created.id, 'ITEMS-001');

		updateTaskFile(root, 'ITEMS-001', { status: 'done' });
		const snapshot = syncBoardArtifacts(root);
		assert.equal(snapshot.tasks[0]?.status, 'done');
		assert.ok(existsSync(join(root, 'tasks/codegraph-index.ts')));
		assert.ok(existsSync(join(root, 'tasks/index.json')));
		assert.ok(existsSync(join(root, 'tasks/board.html')));
		assert.match(readFileSync(join(root, 'tasks/codegraph-index.ts'), 'utf8'), /TASKS_BY_SYMBOL/);

		const badErrors = validateTasks(
			[
				{
					id: 'ITEMS-002',
					title: 'Broken link',
					module: 'items',
					folderModule: 'items',
					status: 'todo',
					priority: 'low',
					type: 'task',
					files: ['does/not/exist.rs'],
					symbols: []
				}
			],
			root
		);
		assert.ok(badErrors.some((e) => e.includes('does not exist')));
	});

	it('serves live HTTP UI and CRUD API safely on 127.0.0.1', async () => {
		const root = makeTempRepo();
		const { server, url } = await startBoardServer({ rootDir: root, port: 0, host: '127.0.0.1' });
		try {
			const htmlRes = await fetch(`${url}/`);
			assert.equal(htmlRes.status, 200);
			assert.match(await htmlRes.text(), /Edge Foundation — Module Taskboard/);

			const badRes = await fetch(`${url}/api/tasks`, {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ module: '../evil', title: 'Bad' })
			});
			assert.equal(badRes.status, 400);

			const createRes = await fetch(`${url}/api/tasks`, {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({
					module: 'items',
					title: 'Live API task',
					files: ['services/api/src/modules/items/service.rs'],
					symbols: ['ItemService']
				})
			});
			assert.equal(createRes.status, 201);
			const created = (await createRes.json()) as { id: string };

			const patchRes = await fetch(`${url}/api/tasks/${created.id}`, {
				method: 'PATCH',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ status: 'in_progress' })
			});
			assert.equal(patchRes.status, 200);

			const boardRes = await fetch(`${url}/api/board`);
			const board = (await boardRes.json()) as { tasks: Array<{ id: string; status: string }> };
			assert.equal(board.tasks.find((t) => t.id === created.id)?.status, 'in_progress');
		} finally {
			await new Promise((resolveClose) => server.close(resolveClose));
		}
	});
});
