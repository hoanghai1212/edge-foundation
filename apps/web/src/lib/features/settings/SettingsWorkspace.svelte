<script lang="ts">
  import { onMount } from "svelte";
  import { fetchHealth, type GatewayHealth } from "../../api/client.js";
  import { Badge, Card, DataTable, PageHeader, StatCard } from "../../ui/index.js";

  const portabilityRows = [
    ["Edge Gateway", "Cloudflare Workers", "Node.js + @hono/node-server"],
    ["Domain API", "Cloudflare Containers", "Rust Axum (Docker / K8s)"],
    ["Frontend", "@sveltejs/adapter-cloudflare", "@sveltejs/adapter-node"],
    ["Database", "Managed SQL Pool (Edge)", "Direct PostgreSQL 16 TLS"],
    ["KV / Cache", "Cloudflare KV", "Valkey / Redis ACL"],
    ["Storage", "Cloudflare R2", "S3 / RustFS / MinIO"],
    ["Events", "Cloudflare Queues (JSON)", "Outbox + NATS / Webhook"],
    ["AI Gateway", "Workers AI", "OpenAI-compat / Ollama"]
  ] as const;

  let health = $state<GatewayHealth | null>(null);

  onMount(async () => {
    try {
      health = await fetchHealth();
    } catch {
      health = null;
    }
  });
</script>

<div class="space-y-5">
  <PageHeader
    title="System & Portability"
    description="Active runtime state and Cloudflare ↔ Escape-Hatch parity matrix"
  />

  <div class="grid gap-3 sm:grid-cols-3">
    <StatCard label="Status" value={health?.status ?? "offline"} />
    <StatCard label="Provider" value={health?.provider ?? "—"} />
    <StatCard label="Circuit" value={health?.circuitState ?? "—"} />
  </div>

  <Card title="Portability Matrix" padding="sm">
    <DataTable headers={["Layer", "Cloudflare Mode", "Escape-Hatch Mode"]}>
      {#each portabilityRows as [layer, cfMode, exitMode] (layer)}
        <tr>
          <td class="px-4 py-2.5 font-semibold text-slate-900">{layer}</td>
          <td class="px-4 py-2.5"><Badge tone="brand">{cfMode}</Badge></td>
          <td class="px-4 py-2.5"><Badge tone="success">{exitMode}</Badge></td>
        </tr>
      {/each}
    </DataTable>
  </Card>
</div>
