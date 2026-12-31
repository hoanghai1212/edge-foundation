#!/usr/bin/env node
import { syncBoardArtifacts } from './board-sync.mjs';
import {
	buildBoardSnapshot,
	createTaskFile,
	DEFAULT_ROOT_DIR,
	updateTaskFile
} from './task-model.mjs';

function parseFlags(args) {
	const flags = {};
	const positional = [];
	for (let i = 0; i < args.length; i += 1) {
		const token = args[i];
		if (token.startsWith('--')) {
			const key = token.slice(2);
			const next = args[i + 1];
			if (next !== undefined && !next.startsWith('--')) {
				flags[key] = next;
				i += 1;
			} else {
				flags[key] = true;
			}
		} else {
			positional.push(token);
		}
	}
	return { flags, positional };
}

function splitCsv(raw) {
	if (!raw || raw === true) return [];
	return String(raw)
		.split(',')
		.map((s) => s.trim())
		.filter(Boolean);
}

const [command = 'list', ...rest] = process.argv.slice(2);
const { flags, positional } = parseFlags(rest);

try {
	if (command === 'list') {
		const snapshot = buildBoardSnapshot(DEFAULT_ROOT_DIR);
		const filtered = snapshot.tasks.filter((t) => {
			if (flags.module && t.module !== flags.module) return false;
			if (flags.status && t.status !== flags.status) return false;
			return true;
		});
		if (flags.json) {
			console.log(JSON.stringify(filtered, null, 2));
		} else if (filtered.length === 0) {
			console.log('No tasks found.');
		} else {
			for (const t of filtered) {
				console.log(`${t.id.padEnd(10)} [${t.status.padEnd(11)}] (${t.module}) ${t.title}`);
			}
		}
	} else if (command === 'new') {
		const task = createTaskFile(DEFAULT_ROOT_DIR, {
			module: flags.module,
			title: flags.title,
			type: flags.type,
			priority: flags.priority,
			status: flags.status,
			files: splitCsv(flags.files),
			symbols: splitCsv(flags.symbols),
			body: typeof flags.body === 'string' ? flags.body : undefined
		});
		syncBoardArtifacts(DEFAULT_ROOT_DIR);
		console.log(`Created ${task.id} at ${task.path} and synced CodeGraph index.`);
	} else if (command === 'move') {
		const [id, status] = positional;
		if (!id || !status) {
			throw new Error('Usage: pnpm task:move <TASK-ID> <status>');
		}
		const task = updateTaskFile(DEFAULT_ROOT_DIR, id, { status });
		syncBoardArtifacts(DEFAULT_ROOT_DIR);
		console.log(`Moved ${task.id} -> ${task.status} and synced CodeGraph index.`);
	} else {
		throw new Error(`Unknown command "${command}". Use: list | new | move`);
	}
} catch (err) {
	console.error(err instanceof Error ? err.message : String(err));
	process.exit(1);
}
