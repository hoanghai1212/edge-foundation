---
id: INFRA-002
title: "Interactive Architecture Health dashboard (pnpm arch:map / arch:open)"
module: infra
status: done
priority: medium
type: feature
pr: ""
updatedAt: "2026-12-31"
files:
  - scripts/arch/arch-model.mjs
  - scripts/arch/arch-html.mjs
  - scripts/arch/arch-map.mjs
  - scripts/arch/arch-map.test.ts
symbols:
  - buildArchitectureModel
  - detectCycles
  - renderArchitectureHtml
---

## Goal
Provide a zero-dependency interactive Architecture Health dashboard (`pnpm arch:map` / `pnpm arch:open`) exporting `.codegraph/arch-map.html` with live TS/Svelte/Rust dependency edges, cycle/SCC detection, 7 guardrail scores, and module task overlays.
