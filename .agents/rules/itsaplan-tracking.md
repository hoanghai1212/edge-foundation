# Optional `itsaplan` Local Setup & Task Tracking Rule

> **Status:** Optional — active **only** when the `itsaplan` MCP server is connected and `ITSAPLAN_PROJECT_KEY` is configured below. If skipped, track tasks via GitHub Issues or local docs without blocking development.

- **`ITSAPLAN_PROJECT_KEY`:** `<PROJECT_KEY>` *(replace during project bootstrap, e.g. `APP`)*
- **`DOCS_LANGUAGE`:** follows `DOCS_AND_TOOLS_LANGUAGE` in `AGENTS.md`

---

## 1. Local Self-Hosted Setup (Check First!)

Before installing or starting `itsaplan`, **always check**:
1. Whether an `itsaplan` MCP server is already active in your current agent session.
2. Whether an `itsaplan` container or checkout already exists locally (e.g., `docker ps`).

If missing and the user chose `SETUP_ITSAPLAN: local`:
1. Clone and boot the self-hosted stack (requires **Docker** and **Bun**):
   ```bash
   git clone https://github.com/croffasia/itsaplan.git
   cd itsaplan
   bun install
   bun run setup   # Select "Try it" — auto-picks free ports, generates secrets & starts Docker
   ```
   Default local URL: `http://localhost:3001`.
2. Create a project and note its **`PROJECT_KEY`**.
3. Connect the built-in MCP server to your AI client:
   - **Local plain HTTP (`http://localhost:*`):** create a **Personal API Key** in `itsaplan` and pass it via an environment variable reference or local user-level MCP config.
   - **Production HTTPS domain:** use the built-in **OAuth** flow.
   - **NEVER** commit API keys or tokens into `.mcp.json`, `.cursor/mcp.json`, or any repository file.
4. Set `ITSAPLAN_PROJECT_KEY` above to your project's key.

---

## 2. Task & Documentation Lifecycle (When Enabled)

For every non-trivial feature, bugfix, infra/security change, or doc update:

1. **Before coding:**
   - Call `list_issues` (`projectKey: "<PROJECT_KEY>"`) to check for an existing matching issue.
   - If none exists, call `create_issue` with a clear title, scope, acceptance criteria (in `DOCS_AND_TOOLS_LANGUAGE`), issue type, and domain/layer labels.
   - Move the issue to **`In Progress`** via `update_issue` before editing project files.
2. **During / after implementation (Docs Sync):**
   - Whenever architecture, API contracts, DB schemas, workflows, UI patterns, or engineering rules change, create or update the corresponding document (`create_document` / `update_document`) in `DOCS_AND_TOOLS_LANGUAGE`.
   - Link the document to the issue via `link_document_issue`.
3. **Pull Request & Closure:**
   - Pass all verification gates (`pnpm test`, `pnpm run build:web:cf && pnpm run build:web:node`, plus live E2E smoke when touching HMAC/auth/proxy/Compose).
   - Open a PR on a branch named `<type>/<PROJECT_KEY>-<num>-<slug>` and move the issue to **`In Review`**.
   - After merging, record the PR number(s), commit SHA(s), and exact test outcomes with `add_comment`, move the issue to **`Done`**, and cite the issue ID, PR, and updated docs in your final reply.
