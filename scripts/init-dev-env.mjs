#!/usr/bin/env node
import { randomBytes } from 'node:crypto';
import { existsSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const force = process.argv.includes('--force');

const secretHex = (bytes = 32) => randomBytes(bytes).toString('hex');

const gatewaySecret = secretHex(32);
const pgAdminPass = secretHex(16);
const pgMigratorPass = secretHex(16);
const pgAppPass = secretHex(16);
const valkeyPass = secretHex(16);
const s3Access = `ef_${secretHex(8)}`;
const s3Secret = secretHex(24);

const envContent = `DEPLOY_TARGET=node
PORT=8787
DOMAIN_PORT=8080
NODE_ENV=development
GATEWAY_HMAC_SECRET=${gatewaySecret}
GATEWAY_REPLAY_WINDOW_SECS=60
ALLOW_INSECURE_DEV_BYPASS=false
DOMAIN_API_URL=http://127.0.0.1:8080
DOMAIN_CORS_ALLOWED_ORIGINS=http://localhost:5173,http://127.0.0.1:5173
DB_SSL_MODE=prefer
DB_MAX_CONNECTIONS=15
POSTGRES_DB=app_db
POSTGRES_ADMIN_USER=postgres
POSTGRES_ADMIN_PASSWORD=${pgAdminPass}
POSTGRES_MIGRATOR_PASSWORD=${pgMigratorPass}
POSTGRES_APP_PASSWORD=${pgAppPass}
VALKEY_USERNAME=ef_app
VALKEY_PASSWORD=${valkeyPass}
S3_BUCKET=app-assets
S3_ACCESS_KEY_ID=${s3Access}
S3_SECRET_ACCESS_KEY=${s3Secret}
PUBLIC_GATEWAY_URL=http://127.0.0.1:8787
PUBLIC_DEFAULT_TENANT_ID=00000000-0000-0000-0000-000000000001
`;

const devVarsContent = `GATEWAY_HMAC_SECRET=${gatewaySecret}
DOMAIN_API_URL=http://127.0.0.1:8080
`;

const targets = [
	{ path: resolve(ROOT_DIR, '.env'), content: envContent, label: '.env' },
	{
		path: resolve(ROOT_DIR, 'apps/edge-gateway/.dev.vars'),
		content: devVarsContent,
		label: 'apps/edge-gateway/.dev.vars'
	}
];

for (const target of targets) {
	if (existsSync(target.path) && !force) {
		console.log(`Skipping existing ${target.label} (pass --force to overwrite)`);
		continue;
	}
	writeFileSync(target.path, target.content, { mode: 0o600 });
	console.log(`Wrote ${target.label} with mode 0600`);
}
