# Architecture & Trust Contract

`edge-foundation` separates **business logic** from **Cloudflare infrastructure** via a strict Ports & Adapters boundary so you can ship on Cloudflare Workers today and exit to Docker / VPS / Kubernetes at any time.

```mermaid
flowchart LR
    Browser["Browser (SvelteKit 5)"]
    subgraph Edge["Portable Edge Gateway (Hono Web Standards)"]
      GW["apps/edge-gateway/src/app.ts"]
      CFEntry["entry.cloudflare.ts (Workers)"]
      NodeEntry["entry.node.ts (Node/Docker)"]
    end
    subgraph Ports["@edge-foundation/platform-ports"]
      KV["KvPort"]
      Blob["BlobPort"]
      Bus["EventBusPort"]
      AI["AiPort (Single AI Gateway)"]
      Up["DomainUpstreamPort"]
    end
    subgraph Domain["Rust Axum Domain Service (services/api)"]
      HMAC["GatewayHmacVerifier (fail-closed)"]
      Items["modules/items (Zero Cross-Imports)"]
      DB["PostgreSQL 16 (FORCE RLS + Outbox)"]
    end
    Browser --> GW
    CFEntry -.-> GW
    NodeEntry -.-> GW
    GW --> Ports
    Up -->|"HMAC-SHA256 + 60s Replay Window"| HMAC --> Items --> DB
```

## Canonical Edge ↔ Domain HMAC Contract

Both TypeScript (`packages/security/src/index.ts`) and Rust (`services/crates/foundation-crypto/src/lib.rs`) sign and verify the exact same canonical string:

```text
{METHOD_UPPER}
{PATH_AND_QUERY}
{BODY_SHA256_LOWER_HEX}
{TIMESTAMP_EPOCH_SECS}
{NONCE}
{TENANT_ID}
{AUTH_SUBJECT}
{SORTED_DEDUPED_PERMISSIONS_CSV}
```

Signed headers: `x-gw-timestamp`, `x-gw-nonce`, `x-gw-signature`, `x-request-id`, `traceparent`, `x-tenant-id`, `x-auth-subject`, `x-auth-permissions`.

## Why Hybrid TS Edge + Rust Domain?
- **TS Edge Gateway (Hono):** Zero cold start on Cloudflare Workers, native bindings (KV, R2, Queues, Workers AI), clean escape to Node.js (`@hono/node-server`).
- **Rust Axum Domain Services:** Memory-safe (`unsafe_code = "forbid"`), predictable latency, tiny Docker image (~25 MB), runs on **Cloudflare Containers**, **Tunnel/VPC**, or **Docker Compose / K8s** without code changes.
