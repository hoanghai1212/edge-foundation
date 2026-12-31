# CLAUDE.md

Canonical rules and playbooks live in:
- [AGENTS.md](AGENTS.md) — mandatory invariants, security hygiene & verification gates
- [docs/AI_AGENT_PLAYBOOK.md](docs/AI_AGENT_PLAYBOOK.md) — decision tree, step-by-step playbooks, anti-patterns & toolchain quirks
- [.agents/skills/build-vertical-slice/SKILL.md](.agents/skills/build-vertical-slice/SKILL.md)
- [.agents/skills/add-portable-adapter/SKILL.md](.agents/skills/add-portable-adapter/SKILL.md)

## Quick Verify
```bash
pnpm test
pnpm run build:web:cf && pnpm run build:web:node
```
Always inspect defining source files before writing env vars, headers, routes, or bindings. Never introduce Cloudflare lock-in outside `packages/adapters-cloudflare/` and `apps/edge-gateway/src/entry.cloudflare.ts`.
