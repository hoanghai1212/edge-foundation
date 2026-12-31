#!/usr/bin/env node
import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function parseArgs(argv) {
	const args = argv.slice(2);
	let slug = '';
	let label = '';
	let dryRun = false;
	for (let i = 0; i < args.length; i += 1) {
		const token = args[i];
		if (token === '--dry-run') {
			dryRun = true;
		} else if (token === '--label' && args[i + 1]) {
			label = args[i + 1];
			i += 1;
		} else if (!token.startsWith('-') && !slug) {
			slug = token;
		}
	}
	return { slug, label: label || toPascal(slug), dryRun };
}

function toPascal(slug) {
	return slug
		.split(/[-_]/)
		.filter(Boolean)
		.map((s) => s[0].toUpperCase() + s.slice(1))
		.join('');
}

function nextMigrationVersion(migDir) {
	if (!existsSync(migDir)) return '0001';
	let max = 0;
	for (const file of readdirSync(migDir)) {
		if (!file.endsWith('.sql')) continue;
		const num = Number.parseInt(file.split('_', 1)[0] ?? '0', 10);
		if (Number.isFinite(num) && num > max) max = num;
	}
	return String(max + 1).padStart(4, '0');
}

export function generateSliceFiles({ slug, label, rootDir = ROOT_DIR }) {
	if (!/^[a-z][a-z0-9_]{1,30}$/.test(slug)) {
		throw new Error(`Invalid slice slug "${slug}". Use lowercase letters, digits, underscores.`);
	}
	const pascal = toPascal(slug);
	const migVer = nextMigrationVersion(resolve(rootDir, 'services/migrations'));

	return [
		{
			relPath: `services/api/src/modules/${slug}/mod.rs`,
			content: `pub mod domain;\npub mod routes;\npub mod service;\n`
		},
		{
			relPath: `services/api/src/modules/${slug}/domain.rs`,
			content: `use serde::{Deserialize, Serialize};\nuse uuid::Uuid;\n\n#[derive(Debug, Clone, Serialize, Deserialize)]\n#[serde(rename_all = "camelCase")]\npub struct ${pascal}Record {\n    pub id: Uuid,\n    pub tenant_id: Uuid,\n    pub title: String,\n}\n`
		},
		{
			relPath: `services/api/src/modules/${slug}/service.rs`,
			content: `use foundation_auth::VerifiedAuthContext;\nuse foundation_error::AppError;\n\nuse super::domain::${pascal}Record;\n\npub fn list_placeholder(auth: &VerifiedAuthContext) -> Result<Vec<${pascal}Record>, AppError> {\n    auth.require_permission("${slug}:read")?;\n    Ok(Vec::new())\n}\n`
		},
		{
			relPath: `services/api/src/modules/${slug}/routes.rs`,
			content: `use axum::{routing::get, Extension, Json, Router};\nuse foundation_auth::VerifiedAuthContext;\nuse foundation_error::AppError;\n\nuse crate::ports::AppState;\n\nuse super::domain::${pascal}Record;\n\nasync fn list_records(\n    Extension(auth): Extension<VerifiedAuthContext>,\n) -> Result<Json<Vec<${pascal}Record>>, AppError> {\n    let items = super::service::list_placeholder(&auth)?;\n    Ok(Json(items))\n}\n\npub fn router() -> Router<AppState> {\n    Router::new().route("/${slug}", get(list_records))\n}\n`
		},
		{
			relPath: `services/migrations/${migVer}_${slug}_slice.sql`,
			content: `-- Tenant-scoped ${label} slice with FORCE ROW LEVEL SECURITY\nCREATE TABLE IF NOT EXISTS public.${slug} (\n    id         uuid PRIMARY KEY,\n    tenant_id  uuid NOT NULL,\n    title      text NOT NULL,\n    created_at timestamptz NOT NULL DEFAULT now()\n);\n\nALTER TABLE public.${slug} ENABLE ROW LEVEL SECURITY;\nALTER TABLE public.${slug} FORCE ROW LEVEL SECURITY;\n\nDROP POLICY IF EXISTS tenant_isolation_policy ON public.${slug};\nCREATE POLICY tenant_isolation_policy ON public.${slug}\n    USING (current_setting('app.tenant_scope', true) = 'all' OR tenant_id::text = current_setting('app.tenant_id', true))\n    WITH CHECK (current_setting('app.tenant_scope', true) = 'all' OR tenant_id::text = current_setting('app.tenant_id', true));\n`
		},
		{
			relPath: `apps/web/src/lib/features/${slug}/${pascal}Workspace.svelte`,
			content: `<script lang="ts">\n  import { Card, EmptyState, PageHeader } from "../../ui/index.js";\n</script>\n\n<div class="space-y-4">\n  <PageHeader title="${label}" />\n  <Card title="${label} Records">\n    <EmptyState title="No ${slug} records yet" />\n  </Card>\n</div>\n`
		},
		{
			relPath: `apps/web/src/routes/${slug}/+page.svelte`,
			content: `<script lang="ts">\n  import ${pascal}Workspace from "#lib/features/${slug}/${pascal}Workspace.svelte";\n</script>\n\n<${pascal}Workspace />\n`
		},
		{
			relPath: `docs/slices/${slug}-checklist.md`,
			content: `# ${label} Vertical Slice Checklist\n\n- [ ] Export \`pub mod ${slug};\` in \`services/api/src/modules/mod.rs\`\n- [ ] Merge \`modules::${slug}::routes::router()\` in \`services/api/src/lib.rs\`\n- [ ] Register \`{ href: "/${slug}", label: "${label}", icon: "layers" }\` in \`apps/web/src/lib/shell/nav.ts\`\n- [ ] Add AI use cases via \`AiUseCaseRegistry\` (never call LLM SDKs directly)\n- [ ] Run \`pnpm board:sync\` to update the built-in module taskboard & CodeGraph index\n- [ ] Run \`pnpm test\` to confirm zero lock-in and zero cross-module imports\n`
		},
		{
			relPath: `tasks/${slug}/${slug.replaceAll(/[^a-z0-9]/gi, '').toUpperCase().slice(0, 8)}-001.md`,
			content: `---\nid: ${slug.replaceAll(/[^a-z0-9]/gi, '').toUpperCase().slice(0, 8)}-001\ntitle: "Implement ${label} vertical slice"\nmodule: ${slug}\nstatus: todo\npriority: medium\ntype: feature\npr: ""\nupdatedAt: "${new Date().toISOString().slice(0, 10)}"\nfiles:\n  - services/api/src/modules/${slug}/routes.rs\n  - services/api/src/modules/${slug}/service.rs\n  - services/migrations/${migVer}_${slug}_slice.sql\n  - apps/web/src/lib/features/${slug}/${pascal}Workspace.svelte\nsymbols:\n  - ${pascal}Record\n  - ${pascal}Workspace\n---\n\n## Goal\nWire and verify the isolated \`${slug}\` vertical slice with PostgreSQL FORCE RLS and canonical Svelte 5 UI primitives.\n\n## Acceptance Criteria\n- [ ] Exported in \`services/api/src/modules/mod.rs\` and merged in \`services/api/src/lib.rs\`.\n- [ ] RBAC (403) and cross-tenant isolation (404) tests added.\n- [ ] \`pnpm board:sync\` and \`pnpm test\` pass.\n`
		}
	];
}

const isDirectRun =
	process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectRun) {
	const parsed = parseArgs(process.argv);
	const files = generateSliceFiles(parsed);
	for (const file of files) {
		const target = resolve(ROOT_DIR, file.relPath);
		if (parsed.dryRun) {
			console.log(`[dry-run] ${file.relPath}`);
			continue;
		}
		mkdirSync(dirname(target), { recursive: true });
		writeFileSync(target, file.content, 'utf8');
		console.log(`Created ${file.relPath}`);
	}
}
