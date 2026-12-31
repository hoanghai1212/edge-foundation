# Built-in Module Taskboard & CodeGraph Index (`tasks/`)

Default **zero-dependency, Git-backed** task tracking grouped by module. Unlike external databases (Plane, Linear, Huly, `itsaplan`), tasks live right inside the repository so **CodeGraph** and AI agents can trace every task directly to modules, files, and code symbols.

## Commands
- `pnpm board` — Start the interactive visual UI on `http://127.0.0.1:4310` (Module View, Kanban, Architecture Map, create/update tasks live).
- `pnpm task:list [--module <mod>] [--status <status>] [--json]` — Query tasks quickly from CLI or agents.
- `pnpm task:new --module <mod> --title "..." [--type feature] [--priority medium] [--status todo] [--files a,b] [--symbols X,Y]` — Create a new Markdown task and sync the CodeGraph index.
- `pnpm task:move <ID> <status>` — Move status (`backlog | todo | in_progress | in_review | done | canceled`) and sync index.
- `pnpm board:sync` — Regenerate `tasks/codegraph-index.ts`, `tasks/index.json`, and static `tasks/board.html`.

## Agent Workflow
1. **Before coding:** Inspect existing tasks for the module via `pnpm task:list --module <mod> --json` or `tasks/codegraph-index.ts` (`MODULE_TASKS`, `TASKS_BY_FILE`, `TASKS_BY_SYMBOL`).
2. **Create or claim:** Create a task (`pnpm task:new`) or move an existing one to `in_progress` (`pnpm task:move <ID> in_progress`). Always link real repo paths in `files:` and key exports/structs in `symbols:`.
3. **Sync before finishing:** After updating tasks or scaffolding a slice (`pnpm slice:new`), run `pnpm board:sync` and move completed tasks to `done` (or `in_review` when opening a PR).
4. **Guardrail:** `pnpm test:arch` verifies frontmatter validity, ensures every path in `files:` exists, and fails if `tasks/codegraph-index.ts` or `tasks/index.json` drifts from `tasks/*/*.md`.
