<script lang="ts">
  import { onMount } from "svelte";
  import {
    createItem,
    fetchCapabilities,
    fetchHealth,
    listItems,
    runAiCompletion,
    type AiCompletionResult,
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
    Input,
    PageHeader,
    Select,
    StatCard,
    Tabs,
    Textarea,
    notifyError,
    notifySuccess,
    type TabItem
  } from "../../ui/index.js";

  const tabs: ReadonlyArray<TabItem> = [
    { id: "items", label: "Domain Items" },
    { id: "ai", label: "Single AI Gateway" }
  ];

  let activeTab = $state("items");
  let health = $state<GatewayHealth | null>(null);
  let capabilities = $state<GatewayCapabilities | null>(null);
  let items = $state<ItemRecord[]>([]);
  let loading = $state(false);
  let itemName = $state("");
  let itemCategory = $state("infra");
  let aiUseCaseId = $state("core.summarize");
  let aiPrompt = $state("Summarize onboarding note for alice@example.com");
  let aiOutput = $state<AiCompletionResult | null>(null);

  async function refreshAll(): Promise<void> {
    loading = true;
    try {
      const [h, cap, list] = await Promise.all([fetchHealth(), fetchCapabilities(), listItems()]);
      health = h;
      capabilities = cap;
      items = list;
      if (cap.aiUseCases[0] && !cap.aiUseCases.some((u) => u.id === aiUseCaseId)) {
        aiUseCaseId = cap.aiUseCases[0].id;
      }
    } catch (err) {
      notifyError(err instanceof Error ? err.message : "Unable to reach Edge Gateway");
    } finally {
      loading = false;
    }
  }

  async function handleCreateItem(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    const trimmed = itemName.trim();
    if (!trimmed) return;
    try {
      const created = await createItem(trimmed, itemCategory);
      items = [created, ...items];
      itemName = "";
      notifySuccess(`Created "${created.name}"`);
    } catch (err) {
      notifyError(err instanceof Error ? err.message : "Failed to create item");
    }
  }

  async function handleRunAi(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    try {
      aiOutput = await runAiCompletion(aiUseCaseId, aiPrompt);
      notifySuccess("AI Gateway completed");
    } catch (err) {
      notifyError(err instanceof Error ? err.message : "AI request failed");
    }
  }

  onMount(() => {
    void refreshAll();
  });
</script>

<div class="mx-auto max-w-5xl space-y-5 px-4 py-6 sm:px-6">
  <PageHeader title="Edge Foundation" description="Cloudflare-first · Exit-ready reference console">
    {#snippet actions()}
      {#if health}
        <Badge tone={health.provider === "cloudflare" ? "brand" : "success"}>
          {health.provider === "cloudflare" ? "Cloudflare Workers" : "Node Escape-Hatch"}
        </Badge>
      {:else}
        <Badge tone="warning">Gateway Offline</Badge>
      {/if}
      <Button variant="secondary" onclick={() => void refreshAll()} disabled={loading}>
        {loading ? "Refreshing..." : "Refresh"}
      </Button>
    {/snippet}
  </PageHeader>

  <div class="grid gap-3 sm:grid-cols-3">
    <StatCard
      label="Edge Provider"
      value={health?.provider ?? "—"}
      hint={health ? `Circuit: ${health.circuitState}` : "Start edge-gateway on :8787"}
    />
    <StatCard label="Domain Items" value={items.length} hint="HMAC-signed Rust Axum slice" />
    <StatCard
      label="AI Use Cases"
      value={capabilities?.aiUseCases.length ?? 0}
      hint="Routed via Single AI Gateway"
    />
  </div>

  <div class="flex flex-wrap items-center justify-between gap-2">
    <Tabs items={tabs} active={activeTab} onSelect={(id) => (activeTab = id)} />
  </div>

  {#if activeTab === "items"}
    <Card title="Create Item (HMAC-Signed Proxy -> Rust Axum)">
      <form class="grid gap-3 sm:grid-cols-[1fr_180px_auto] sm:items-end" onsubmit={handleCreateItem}>
        <Input label="Name" bind:value={itemName} placeholder="Portable Widget" required />
        <Select label="Category" bind:value={itemCategory}>
          <option value="infra">infra</option>
          <option value="security">security</option>
          <option value="domain">domain</option>
        </Select>
        <Button type="submit" variant="primary" size="md">Create Item</Button>
      </form>
    </Card>

    <Card title="Tenant-Scoped Items" padding="sm">
      {#if items.length === 0}
        <EmptyState title="No items yet" description="Create an item above to verify Gateway -> Rust HMAC flow." />
      {:else}
        <DataTable headers={["Name", "Category", "Created By", "Created At"]}>
          {#each items as item (item.id)}
            <tr>
              <td class="px-4 py-2.5 font-medium text-slate-900">{item.name}</td>
              <td class="px-4 py-2.5"><Badge tone="brand">{item.category}</Badge></td>
              <td class="px-4 py-2.5 text-slate-500">{item.createdBy}</td>
              <td class="px-4 py-2.5 text-slate-500">{item.createdAt}</td>
            </tr>
          {/each}
        </DataTable>
      {/if}
    </Card>
  {:else}
    <Card title="Test Single AI Gateway (PII Redaction Enabled)">
      <form class="space-y-3" onsubmit={handleRunAi}>
        <Select label="Registered Use Case" bind:value={aiUseCaseId}>
          {#each capabilities?.aiUseCases ?? [{ id: "core.summarize", description: "Summarize safely" }] as uc (uc.id)}
            <option value={uc.id}>{uc.id} — {uc.description}</option>
          {/each}
        </Select>
        <Textarea label="Prompt" bind:value={aiPrompt} rows={3} />
        <Button type="submit" variant="primary" size="md">Run Completion</Button>
      </form>

      {#if aiOutput}
        <div class="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs">
          <div class="mb-1.5 flex flex-wrap gap-2">
            <Badge tone="brand">{aiOutput.provider}</Badge>
            <Badge tone={aiOutput.redacted ? "warning" : "neutral"}>
              {aiOutput.redacted ? "PII Redacted" : "No Redaction"}
            </Badge>
            <Badge tone="neutral">{aiOutput.latencyMs} ms</Badge>
          </div>
          <p class="whitespace-pre-wrap text-slate-800">{aiOutput.content}</p>
        </div>
      {/if}
    </Card>
  {/if}
</div>
