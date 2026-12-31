#!/usr/bin/env bash
set -euo pipefail

# Turnkey Cloudflare provisioning script (run once per environment).
# Requires: wrangler authenticated (`npx wrangler login`).
# Usage: DATABASE_URL="postgres://..." bash infra/cloudflare/setup-cf.sh

echo "==> Creating KV namespace..."
npx wrangler kv namespace create EDGE_FOUNDATION_KV

echo "==> Creating R2 bucket..."
npx wrangler r2 bucket create edge-foundation-assets

echo "==> Creating Queues (+ Dead Letter Queue)..."
npx wrangler queues create edge-foundation-dlq
npx wrangler queues create edge-foundation-events

if [[ -n "${DATABASE_URL:-}" ]]; then
  echo "==> Creating Hyperdrive config..."
  npx wrangler hyperdrive create edge-foundation-pg \
    --connection-string="${DATABASE_URL}" \
    --sslmode=require
else
  echo "==> Skipping Hyperdrive (set DATABASE_URL to provision)."
fi

echo "==> Upload HMAC secret (interactive prompt):"
echo "    npx wrangler secret put GATEWAY_HMAC_SECRET --config apps/edge-gateway/wrangler.jsonc"
echo "==> Copy the returned binding IDs into apps/edge-gateway/wrangler.jsonc and run:"
echo "    pnpm --filter @edge-foundation/edge-gateway run types:cf"
