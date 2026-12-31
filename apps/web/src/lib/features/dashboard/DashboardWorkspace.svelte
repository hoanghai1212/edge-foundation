<script lang="ts">
  import { onMount } from "svelte";
  import {
    fetchCapabilities,
    fetchHealth,
    listItems,
    type GatewayCapabilities,
    type GatewayHealth,
    type ItemRecord
  } from "../../api/client.js";
  import {
    Badge,
    Button,
    Card,
    DataTable,
    EmptyState,
    PageHeader,
    StatCard,
    notifyError
  } from "../../ui/index.js";

  let health = $state<GatewayHealth | null>(null);
  let capabilities = $state<GatewayCapabilities | null>(null);
  let items = $state<ItemRecord[]>([]);
  let loading = $state(false);

  async function refreshAll(): Promise<void> {
    loading = true;
    try {
      const [h, cap, list] = await Promise.all([fetchHealth(), fetchCapabilities(), listItems()]);
      health = h;
      capabilities = cap;
      items = list;
    } catch (err) {
      notifyError(err instanceof Error ? err.message : "Unable to reach Edge Gateway");
    } finally {
      loading = false;
    }
  }

  onMount(() => {
    void refreshAll();
  });
</script>

<div class="space-y-5">
  <PageHeader title="Overview" description="Cloudflare-first · Exit-ready admin console">
    {#snippet actions()}
      <Button variant="secondary" onclick={() => void refreshAll()} disabled={loading}>
        {loading ? "Refreshing..." : "Refresh"}
      </Button>
    {/snippet}
  </PageHeader>

  <div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
    <StatCard
      label="Edge Provider"
      value={health?.provider ?? "offline"}
      hint={health ? "Active gateway runtime" : "Start edge-gateway on :8787"}
    />
    <StatCard
      label="Circuit Breaker"
      value={health?.circuitState ?? "—"}
      hint="Upstream protection state"
    />
    <StatCard label="Domain Items" value={items.length} hint="HMAC-signed Rust Axum slice" />
    <StatCard
      label="AI Use Cases"
      value={capabilities?.aiUseCases.length ?? 0}
      hint="Registered in AI Gateway"
    />
  </div>

  <div class="grid gap-4 lg:grid-cols-3">
    <Card title="Recent Domain Items" padding="sm" class="lg:col-span-2">
      {#snippet actions()}
        <a href="/items" class="text-xs font-semibold text-indigo-600 hover:text-indigo-800">
          Manage all
        </a>
      {/snippet}
      {#if items.length === 0}
        <EmptyState title="No items yet" description="Open the Items module to create your first tenant record." />
      {:else}
        <DataTable headers={["Name", "Category", "Created By"]}>
          {#each items.slice(0, 5) as item (item.id)}
            <tr>
              <td class="px-4 py-2.5 font-medium text-slate-900">{item.name}</td>
              <td class="px-4 py-2.5"><Badge tone="brand">{item.category}</Badge></td>
              <td class="px-4 py-2.5 text-slate-500">{item.createdBy}</td>
            </tr>
          {/each}
        </DataTable>
      {/if}
    </Card>

    <Card title="Quick Access" padding="sm">
      <div class="space-y-2">
        <a
          href="/items"
          class="block rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 transition hover:border-indigo-300 hover:bg-indigo-50/40"
        >
          <p class="text-xs font-semibold text-slate-900">Items Module</p>
          <p class="text-[11px] text-slate-500">Tenant-scoped CRUD via Rust Axum</p>
        </a>
        <a
          href="/ai"
          class="block rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 transition hover:border-indigo-300 hover:bg-indigo-50/40"
        >
          <p class="text-xs font-semibold text-slate-900">AI Gateway</p>
          <p class="text-[11px] text-slate-500">Use-case registry & PII redaction</p>
        </a>
        <a
          href="/settings"
          class="block rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 transition hover:border-indigo-300 hover:bg-indigo-50/40"
        >
          <p class="text-xs font-semibold text-slate-900">System & Portability</p>
          <p class="text-[11px] text-slate-500">Cloudflare ↔ Self-hosted exit map</p>
        </a>
      </div>
    </Card>
  </div>
</div>
