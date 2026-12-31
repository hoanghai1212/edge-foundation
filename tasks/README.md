# Built-in Module Taskboard (`tasks/`)

Git-backed, **CodeGraph-native** task tracking grouped by module — zero Docker, zero external database.

- **Task source of truth:** `tasks/<module>/<ID>.md`
- **Generated artifacts (`pnpm board:sync`):**
  - `tasks/codegraph-index.ts` — typed link between Tasks ↔ Modules ↔ Files ↔ Symbols for CodeGraph & AI agents
  - `tasks/index.json` — machine-readable snapshot
  - `tasks/board.html` — standalone offline visual board snapshot
- **Commands:**
  - `pnpm board` — launch interactive local visual UI on `http://127.0.0.1:4310`
  - `pnpm task:list [--module <mod>] [--status <status>] [--json]`
  - `pnpm task:new --module <mod> --title "..." --files "a,b" --symbols "X,Y"`
  - `pnpm task:move <ID> <status>`
  - `pnpm board:sync` — regenerate index & static board HTML
