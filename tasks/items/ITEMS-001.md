---
id: ITEMS-001
title: "Reference tenant-scoped items vertical slice with FORCE RLS"
module: items
status: done
priority: high
type: feature
pr: ""
updatedAt: "2026-12-31"
files:
  - services/api/src/modules/items/service.rs
  - services/api/src/modules/items/routes.rs
  - services/migrations/0002_items_slice.sql
symbols:
  - ItemService
  - verify_gateway_trust
---

## Goal
Provide a reference Rust Axum vertical slice enforcing fail-closed HMAC verification, RBAC permissions, and tenant isolation (`FORCE ROW LEVEL SECURITY`).

## Verification
- Direct unsigned call to `/items` returns `401 Unauthorized`.
- Cross-tenant read returns `404 Not Found`.
