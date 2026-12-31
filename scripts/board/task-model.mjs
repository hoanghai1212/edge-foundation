import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const DEFAULT_ROOT_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

export const VALID_STATUSES = [
	'backlog',
	'todo',
	'in_progress',
	'in_review',
	'done',
	'canceled'
];

export const VALID_PRIORITIES = ['low', 'medium', 'high', 'urgent'];
export const VALID_TYPES = ['feature', 'bug', 'task', 'tech_debt', 'security'];

const MODULE_SLUG_RE = /^[a-z][a-z0-9_-]{0,31}$/;
const TASK_ID_RE = /^[A-Z0-9]+-\d{3,}$/;

const MODULE_PREFIX_OVERRIDES = {
	'edge-gateway': 'GW',
	packages: 'PKG',
	infra: 'INFRA',
	web: 'WEB'
};

const CORE_MODULES = [
	{ slug: 'web', label: 'Web Frontend', layer: 'frontend' },
	{ slug: 'edge-gateway', label: 'Edge Gateway', layer: 'edge' },
	{ slug: 'packages', label: 'Ports & Adapters', layer: 'platform' },
	{ slug: 'infra', label: 'Infrastructure', layer: 'infra' }
];

export function isValidModuleSlug(slug) {
	return typeof slug === 'string' && MODULE_SLUG_RE.test(slug);
}

export function isValidTaskId(id) {
	return typeof id === 'string' && TASK_ID_RE.test(id);
}

function unquoteYamlScalar(raw) {
	const trimmed = raw.trim();
	if (trimmed.length >= 2 && trimmed.startsWith('"') && trimmed.endsWith('"')) {
		return JSON.parse(trimmed);
	}
	if (trimmed.length >= 2 && trimmed.startsWith("'") && trimmed.endsWith("'")) {
		return trimmed.slice(1, -1).replaceAll("''", "'");
	}
	return trimmed;
}

function quoteYamlScalar(value) {
	const str = String(value ?? '');
	if (/^[A-Za-z0-9._:/-]+$/.test(str)) {
		return str;
	}
	return JSON.stringify(str);
}

/**
 * Deterministic zero-dependency parser for Markdown files with YAML frontmatter.
 */
export function parseTaskMarkdown(raw, relPath = '') {
	const normalized = raw.replaceAll('\r\n', '\n');
	if (!normalized.startsWith('---\n')) {
		throw new Error(`Missing YAML frontmatter in ${relPath || 'task markdown'}`);
	}
	const endIdx = normalized.indexOf('\n---\n', 4);
	const altEndIdx = endIdx === -1 && normalized.endsWith('\n---') ? normalized.length - 4 : -1;
	const closeIdx = endIdx !== -1 ? endIdx : altEndIdx;
	if (closeIdx === -1) {
		throw new Error(`Unterminated YAML frontmatter in ${relPath || 'task markdown'}`);
	}

	const header = normalized.slice(4, closeIdx);
	const body = (endIdx !== -1 ? normalized.slice(closeIdx + 5) : '').trim();

	const task = {
		id: '',
		title: '',
		module: '',
		status: 'todo',
		priority: 'medium',
		type: 'task',
		pr: '',
		updatedAt: '',
		files: [],
		symbols: [],
		body,
		path: relPath.replaceAll('\\', '/')
	};

	let activeListKey = null;
	for (const line of header.split('\n')) {
		if (!line.trim()) continue;
		const listMatch = line.match(/^\s*-\s+(.*)$/);
		if (listMatch && activeListKey) {
			const item = unquoteYamlScalar(listMatch[1] ?? '');
			if (item) task[activeListKey].push(item);
			continue;
		}
		activeListKey = null;
		const kvMatch = line.match(/^([A-Za-z][A-Za-z0-9_]*):\s*(.*)$/);
		if (!kvMatch) continue;
		const key = kvMatch[1];
		const valueRaw = kvMatch[2] ?? '';
		if (key === 'files' || key === 'symbols') {
			if (valueRaw === '' || valueRaw === '[]') {
				task[key] = [];
				activeListKey = valueRaw === '' ? key : null;
			} else if (valueRaw.startsWith('[') && valueRaw.endsWith(']')) {
				task[key] = valueRaw
					.slice(1, -1)
					.split(',')
					.map((s) => unquoteYamlScalar(s))
					.filter(Boolean);
			} else {
				task[key] = [unquoteYamlScalar(valueRaw)].filter(Boolean);
			}
			continue;
		}
		if (key in task) {
			task[key] = unquoteYamlScalar(valueRaw);
		}
	}

	return task;
}

export function serializeTaskMarkdown(task) {
	const lines = [
		'---',
		`id: ${quoteYamlScalar(task.id)}`,
		`title: ${JSON.stringify(String(task.title ?? '').trim())}`,
		`module: ${quoteYamlScalar(task.module)}`,
		`status: ${quoteYamlScalar(task.status)}`,
		`priority: ${quoteYamlScalar(task.priority)}`,
		`type: ${quoteYamlScalar(task.type)}`,
		`pr: ${JSON.stringify(String(task.pr ?? '').trim())}`,
		`updatedAt: ${JSON.stringify(String(task.updatedAt || new Date().toISOString().slice(0, 10)))}`
	];

	const files = Array.isArray(task.files) ? [...new Set(task.files.map((s) => String(s).trim()).filter(Boolean))] : [];
	if (files.length === 0) {
		lines.push('files: []');
	} else {
		lines.push('files:');
		for (const file of files) {
			lines.push(`  - ${quoteYamlScalar(file)}`);
		}
	}

	const symbols = Array.isArray(task.symbols)
		? [...new Set(task.symbols.map((s) => String(s).trim()).filter(Boolean))]
		: [];
	if (symbols.length === 0) {
		lines.push('symbols: []');
	} else {
		lines.push('symbols:');
		for (const sym of symbols) {
			lines.push(`  - ${quoteYamlScalar(sym)}`);
		}
	}

	lines.push('---');
	const body = String(task.body ?? '').trim();
	if (body) {
		lines.push('', body);
	}
	return `${lines.join('\n')}\n`;
}

export function loadAllTasks(rootDir = DEFAULT_ROOT_DIR) {
	const tasksDir = resolve(rootDir, 'tasks');
	if (!existsSync(tasksDir)) return [];

	const tasks = [];
	for (const modName of readdirSync(tasksDir).sort()) {
		const modDir = resolve(tasksDir, modName);
		if (!statSync(modDir).isDirectory()) continue;
		if (!isValidModuleSlug(modName)) {
			throw new Error(`Invalid task module directory name: "${modName}"`);
		}
		for (const fileName of readdirSync(modDir).sort()) {
			if (!fileName.endsWith('.md') || fileName.toLowerCase() === 'readme.md') continue;
			const absPath = resolve(modDir, fileName);
			const relPath = relative(rootDir, absPath).replaceAll('\\', '/');
			const parsed = parseTaskMarkdown(readFileSync(absPath, 'utf8'), relPath);
			tasks.push({ ...parsed, folderModule: modName });
		}
	}

	return tasks.sort((a, b) => {
		const modCmp = a.module.localeCompare(b.module);
		return modCmp !== 0 ? modCmp : a.id.localeCompare(b.id);
	});
}

function toModuleLabel(slug) {
	return slug
		.split(/[-_]/)
		.filter(Boolean)
		.map((part) => part[0].toUpperCase() + part.slice(1))
		.join(' ');
}

export function discoverRepoModules(rootDir = DEFAULT_ROOT_DIR, tasks = []) {
	const map = new Map();
	for (const core of CORE_MODULES) {
		map.set(core.slug, { ...core });
	}

	const domainDir = resolve(rootDir, 'services/api/src/modules');
	if (existsSync(domainDir)) {
		for (const entry of readdirSync(domainDir).sort()) {
			if (statSync(resolve(domainDir, entry)).isDirectory() && isValidModuleSlug(entry)) {
				map.set(entry, { slug: entry, label: toModuleLabel(entry), layer: 'domain' });
			}
		}
	}

	for (const task of tasks) {
		if (!map.has(task.module) && isValidModuleSlug(task.module)) {
			map.set(task.module, { slug: task.module, label: toModuleLabel(task.module), layer: 'domain' });
		}
	}

	const summaries = [];
	for (const mod of map.values()) {
		const modTasks = tasks.filter((t) => t.module === mod.slug);
		const counts = {
			backlog: 0,
			todo: 0,
			in_progress: 0,
			in_review: 0,
			done: 0,
			canceled: 0
		};
		for (const t of modTasks) {
			if (t.status in counts) counts[t.status] += 1;
		}
		const activeTotal = modTasks.length - counts.canceled;
		const percentDone = activeTotal > 0 ? Math.round((counts.done / activeTotal) * 100) : 0;
		summaries.push({
			...mod,
			total: modTasks.length,
			open: counts.backlog + counts.todo + counts.in_progress + counts.in_review,
			done: counts.done,
			inProgress: counts.in_progress + counts.in_review,
			percentDone,
			counts
		});
	}

	const layerOrder = { frontend: 0, edge: 1, platform: 2, domain: 3, infra: 4 };
	return summaries.sort((a, b) => {
		const lo = (layerOrder[a.layer] ?? 9) - (layerOrder[b.layer] ?? 9);
		return lo !== 0 ? lo : a.slug.localeCompare(b.slug);
	});
}

export function prefixForModule(moduleSlug) {
	return (
		MODULE_PREFIX_OVERRIDES[moduleSlug] ??
		moduleSlug
			.replaceAll(/[^a-z0-9]/gi, '')
			.toUpperCase()
			.slice(0, 8)
	);
}

export function nextTaskIdForModule(tasks, moduleSlug) {
	const prefix = prefixForModule(moduleSlug);
	let max = 0;
	for (const task of tasks) {
		if (!task.id.startsWith(`${prefix}-`)) continue;
		const num = Number.parseInt(task.id.slice(prefix.length + 1), 10);
		if (Number.isFinite(num) && num > max) max = num;
	}
	return `${prefix}-${String(max + 1).padStart(3, '0')}`;
}

export function validateTasks(tasks, rootDir = DEFAULT_ROOT_DIR) {
	const errors = [];
	const seenIds = new Set();
	for (const task of tasks) {
		const where = task.path || task.id || '(unknown)';
		if (!isValidTaskId(task.id)) {
			errors.push(`${where}: invalid task id "${task.id}"`);
		}
		if (seenIds.has(task.id)) {
			errors.push(`${where}: duplicate task id "${task.id}"`);
		}
		seenIds.add(task.id);
		if (!task.title || !task.title.trim()) {
			errors.push(`${where}: missing title`);
		}
		if (!isValidModuleSlug(task.module)) {
			errors.push(`${where}: invalid module slug "${task.module}"`);
		}
		if (task.folderModule && task.folderModule !== task.module) {
			errors.push(`${where}: frontmatter module "${task.module}" does not match folder "${task.folderModule}"`);
		}
		if (!VALID_STATUSES.includes(task.status)) {
			errors.push(`${where}: invalid status "${task.status}"`);
		}
		if (!VALID_PRIORITIES.includes(task.priority)) {
			errors.push(`${where}: invalid priority "${task.priority}"`);
		}
		if (!VALID_TYPES.includes(task.type)) {
			errors.push(`${where}: invalid type "${task.type}"`);
		}
		for (const filePath of task.files ?? []) {
			if (filePath.includes('..') || filePath.startsWith('/')) {
				errors.push(`${where}: unsafe file reference "${filePath}"`);
				continue;
			}
			if (!existsSync(resolve(rootDir, filePath))) {
				errors.push(`${where}: referenced file does not exist: "${filePath}"`);
			}
		}
	}
	return errors;
}

export function buildBoardSnapshot(rootDir = DEFAULT_ROOT_DIR) {
	const tasks = loadAllTasks(rootDir);
	const errors = validateTasks(tasks, rootDir);
	if (errors.length > 0) {
		throw new Error(`Task validation failed:\n- ${errors.join('\n- ')}`);
	}
	const modules = discoverRepoModules(rootDir, tasks);
	const tasksByFile = {};
	const tasksBySymbol = {};

	const cleanTasks = tasks.map(({ folderModule: _folderModule, ...rest }) => rest);
	for (const task of cleanTasks) {
		for (const file of task.files) {
			tasksByFile[file] ??= [];
			tasksByFile[file].push(task.id);
		}
		for (const sym of task.symbols) {
			tasksBySymbol[sym] ??= [];
			tasksBySymbol[sym].push(task.id);
		}
	}

	return {
		schemaVersion: 1,
		modules,
		tasks: cleanTasks,
		tasksByFile: Object.fromEntries(Object.entries(tasksByFile).sort(([a], [b]) => a.localeCompare(b))),
		tasksBySymbol: Object.fromEntries(Object.entries(tasksBySymbol).sort(([a], [b]) => a.localeCompare(b)))
	};
}

export function createTaskFile(rootDir, input) {
	const moduleSlug = String(input.module ?? '').trim();
	if (!isValidModuleSlug(moduleSlug)) {
		throw new Error(`Invalid module slug "${moduleSlug}"`);
	}
	const title = String(input.title ?? '').trim();
	if (!title) {
		throw new Error('Task title is required');
	}
	const status = input.status ? String(input.status).trim() : 'todo';
	if (!VALID_STATUSES.includes(status)) {
		throw new Error(`Invalid status "${status}"`);
	}
	const priority = input.priority ? String(input.priority).trim() : 'medium';
	if (!VALID_PRIORITIES.includes(priority)) {
		throw new Error(`Invalid priority "${priority}"`);
	}
	const type = input.type ? String(input.type).trim() : 'task';
	if (!VALID_TYPES.includes(type)) {
		throw new Error(`Invalid type "${type}"`);
	}

	const existing = loadAllTasks(rootDir);
	const id = input.id ? String(input.id).trim().toUpperCase() : nextTaskIdForModule(existing, moduleSlug);
	if (!isValidTaskId(id)) {
		throw new Error(`Invalid task ID "${id}"`);
	}
	if (existing.some((t) => t.id === id)) {
		throw new Error(`Task ID "${id}" already exists`);
	}

	const files = Array.isArray(input.files)
		? input.files.map((s) => String(s).trim()).filter(Boolean)
		: [];
	const symbols = Array.isArray(input.symbols)
		? input.symbols.map((s) => String(s).trim()).filter(Boolean)
		: [];

	const task = {
		id,
		title,
		module: moduleSlug,
		status,
		priority,
		type,
		pr: String(input.pr ?? '').trim(),
		updatedAt: new Date().toISOString().slice(0, 10),
		files,
		symbols,
		body: String(input.body ?? `## Goal\n${title}\n\n## Acceptance Criteria\n- [ ] Implementation complete\n- [ ] \`pnpm test\` passes`).trim(),
		path: `tasks/${moduleSlug}/${id}.md`
	};

	const errs = validateTasks([{ ...task, folderModule: moduleSlug }], rootDir);
	if (errs.length > 0) {
		throw new Error(errs.join('; '));
	}

	const absPath = resolve(rootDir, task.path);
	mkdirSync(dirname(absPath), { recursive: true });
	writeFileSync(absPath, serializeTaskMarkdown(task), 'utf8');
	return task;
}

export function updateTaskFile(rootDir, taskId, patch) {
	if (!isValidTaskId(taskId)) {
		throw new Error(`Invalid task ID "${taskId}"`);
	}
	const tasks = loadAllTasks(rootDir);
	const existing = tasks.find((t) => t.id === taskId);
	if (!existing) {
		throw new Error(`Task "${taskId}" not found`);
	}

	const updated = {
		id: existing.id,
		title: patch.title !== undefined ? String(patch.title).trim() : existing.title,
		module: existing.module,
		status: patch.status !== undefined ? String(patch.status).trim() : existing.status,
		priority: patch.priority !== undefined ? String(patch.priority).trim() : existing.priority,
		type: patch.type !== undefined ? String(patch.type).trim() : existing.type,
		pr: patch.pr !== undefined ? String(patch.pr).trim() : existing.pr,
		updatedAt: new Date().toISOString().slice(0, 10),
		files: patch.files !== undefined ? patch.files : existing.files,
		symbols: patch.symbols !== undefined ? patch.symbols : existing.symbols,
		body: patch.body !== undefined ? String(patch.body) : existing.body,
		path: existing.path
	};

	const errs = validateTasks([{ ...updated, folderModule: existing.folderModule }], rootDir);
	if (errs.length > 0) {
		throw new Error(errs.join('; '));
	}

	writeFileSync(resolve(rootDir, updated.path), serializeTaskMarkdown(updated), 'utf8');
	return updated;
}
