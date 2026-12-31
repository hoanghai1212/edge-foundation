---
id: INFRA-001
title: "Provision production Cloudflare bindings or Escape-Hatch Docker stack"
module: infra
status: todo
priority: high
type: task
pr: ""
updatedAt: "2026-12-31"
files:
  - apps/edge-gateway/wrangler.jsonc
  - infra/docker/docker-compose.exit.yml
  - docs/EXIT_CLOUDFLARE_RUNBOOK.md
symbols: []
---

## Goal
Configure real production bindings (Hyperdrive, KV, R2, Queues, Workers AI) via `infra/cloudflare/setup-cf.sh`, or verify the self-hosted Escape-Hatch stack with `infra/docker/docker-compose.exit.yml`.

## Acceptance Criteria
- [ ] Secrets uploaded via `wrangler secret put` (never committed in `vars`).
- [ ] Verified `/health` endpoint returns `200 OK`.
