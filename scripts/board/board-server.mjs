#!/usr/bin/env node
import http from 'node:http';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { syncBoardArtifacts } from './board-sync.mjs';
import { renderBoardHtml } from './board-ui.mjs';
import {
	buildBoardSnapshot,
	createTaskFile,
	DEFAULT_ROOT_DIR,
	updateTaskFile
} from './task-model.mjs';

const MAX_BODY_BYTES = 256 * 1024;

function readJsonBody(req) {
	return new Promise((resolvePromise, rejectPromise) => {
		const chunks = [];
		let size = 0;
		req.on('data', (chunk) => {
			size += chunk.length;
			if (size > MAX_BODY_BYTES) {
				rejectPromise(new Error('Request body too large'));
				req.destroy();
				return;
			}
			chunks.push(chunk);
		});
		req.on('end', () => {
			try {
				const raw = Buffer.concat(chunks).toString('utf8');
				resolvePromise(raw ? JSON.parse(raw) : {});
			} catch {
				rejectPromise(new Error('Invalid JSON body'));
			}
		});
		req.on('error', rejectPromise);
	});
}

function sendJson(res, status, payload) {
	const body = JSON.stringify(payload);
	res.writeHead(status, {
		'content-type': 'application/json; charset=utf-8',
		'x-content-type-options': 'nosniff',
		'cache-control': 'no-store'
	});
	res.end(body);
}

export function startBoardServer({
	rootDir = DEFAULT_ROOT_DIR,
	port = Number.parseInt(process.env.BOARD_PORT ?? '4310', 10),
	host = '127.0.0.1'
} = {}) {
	const server = http.createServer(async (req, res) => {
		const url = new URL(req.url ?? '/', `http://${host}:${port}`);
		try {
			if (req.method === 'GET' && url.pathname === '/') {
				const snapshot = buildBoardSnapshot(rootDir);
				const html = renderBoardHtml({ snapshot, liveMode: true });
				res.writeHead(200, {
					'content-type': 'text/html; charset=utf-8',
					'x-content-type-options': 'nosniff',
					'content-security-policy':
						"default-src 'self'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; frame-ancestors 'none'"
				});
				res.end(html);
				return;
			}

			if (req.method === 'GET' && url.pathname === '/api/board') {
				sendJson(res, 200, buildBoardSnapshot(rootDir));
				return;
			}

			if (req.method === 'POST' && url.pathname === '/api/tasks') {
				const body = await readJsonBody(req);
				const created = createTaskFile(rootDir, body);
				syncBoardArtifacts(rootDir);
				sendJson(res, 201, created);
				return;
			}

			if (req.method === 'PATCH' && url.pathname.startsWith('/api/tasks/')) {
				const id = decodeURIComponent(url.pathname.slice('/api/tasks/'.length));
				const body = await readJsonBody(req);
				const updated = updateTaskFile(rootDir, id, body);
				syncBoardArtifacts(rootDir);
				sendJson(res, 200, updated);
				return;
			}

			sendJson(res, 404, { error: 'Not found' });
		} catch (err) {
			const message = err instanceof Error ? err.message : String(err);
			const status = message.includes('not found') ? 404 : 400;
			sendJson(res, status, { error: message });
		}
	});

	return new Promise((resolvePromise, rejectPromise) => {
		server.once('error', rejectPromise);
		server.listen(port, host, () => {
			const addr = server.address();
			resolvePromise({
				server,
				url: `http://${host}:${typeof addr === 'object' && addr ? addr.port : port}`
			});
		});
	});
}

const isDirectRun =
	process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectRun) {
	startBoardServer().then(({ server, url }) => {
		console.log(`Built-in Module Taskboard listening on ${url}`);
		const shutdown = () => server.close(() => process.exit(0));
		process.on('SIGINT', shutdown);
		process.on('SIGTERM', shutdown);
	});
}
