# Exit Cloudflare Runbook (< 30 Minutes)

When Cloudflare pricing, limits, outages, or compliance force an exit, every layer maps 1:1 to a self-hosted replacement **without rewriting domain code**.

## Cutover Checklist

### 1. Provision Target Host & Secrets (~5 min)
- Boot a Linux VM (Hetzner, AWS, GCP, DigitalOcean) with Docker Compose v2.
- Clone repository and generate/copy production `.env`:
  ```bash
  pnpm env:init
  ```
- Point `GATEWAY_HMAC_SECRET` to the exact same value used previously (or rotate during cutover).

### 2. Data Sync: R2 -> S3 / RustFS (~5–15 min depending on bucket size)
Because R2 is S3-compatible, mirror objects directly with `rclone`:
```bash
rclone sync cf-r2:edge-foundation-assets exit-s3:app-assets --fast-list --transfers 16
```

### 3. Database: Hyperdrive -> Direct PostgreSQL 16 TLS (~2 min)
- Hyperdrive already sits in front of standard PostgreSQL. Point `DATABASE_URL` directly to your Postgres host (`postgres://app_svc:...@postgres:5432/app_db`) with `DB_SSL_MODE=verify-ca` (or `internal` Docker network).
- Run `infra/postgres/init-roles.sql`, SQL migrations in `services/migrations/`, and `infra/postgres/apply-hardening.sql`.

### 4. Events & KV: Queues / KV -> NATS + Outbox + Valkey (~2 min)
- `event_outbox` in PostgreSQL guarantees zero event loss during transition.
- Set `VALKEY_HOST`, `VALKEY_USERNAME`, `VALKEY_PASSWORD` — Edge Gateway switches automatically from `CfKvAdapter` to `RedisTcpKvAdapter`.

### 5. AI Gateway: Workers AI -> OpenAI-Compatible / Ollama (~1 min)
- Set:
  ```bash
  AI_PROVIDER=openai-compatible
  AI_BASE_URL=https://api.openai.com/v1   # or http://ollama:11434/v1
  AI_MODEL=gpt-4o-mini                     # or llama3.2:3b
  AI_API_KEY=...
  ```

### 6. Boot Hardened Escape-Hatch Stack (~3 min)
```bash
docker compose -f infra/docker/docker-compose.exit.yml up -d --build
```
Verify:
- `edge-gateway` serves `GET /health` with `"provider": "node"`
- `web` builds with `DEPLOY_TARGET=node` (`@sveltejs/adapter-node`)
- `api` runs the exact same Rust binary (`foundation-api`) with `mesh-net` & `data-net` marked `internal: true` and `0` host DB ports.

### 7. DNS & TLS Cutover (~2 min)
- Update DNS `A`/`AAAA` record (keep TTL at `60s` before migration!) to the target VM IP.
- Traefik v3 automatically issues Let's Encrypt TLS + enables HTTP/3 QUIC.

### 8. Post-Cutover Verification
- `curl -fsS https://app.example.com/health` returns `200` and `"provider": "node"`.
- Create and read a tenant item through `POST /api/v1/domain/items` and `GET /api/v1/domain/items`.
- Verify direct unsigned access to port `8080` is unreachable externally (and returns `401` internally).
