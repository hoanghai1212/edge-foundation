<script lang="ts">
  import { onMount } from "svelte";
  import { createItem, listItems, type ItemRecord } from "../../api/client.js";
  import {
    Badge,
    Button,
    Card,
    DataTable,
    EmptyState,
    Input,
    PageHeader,
    Select,
    notifyError,
    notifySuccess,
    type SelectOption
  } from "../../ui/index.js";

  const categoryOptions: ReadonlyArray<SelectOption> = [
    { value: "infra", label: "infra" },
    { value: "security", label: "security" },
    { value: "domain", label: "domain" }
  ];

  const filterCategoryOptions: ReadonlyArray<SelectOption> = [
    { value: "", label: "All categories" },
    ...categoryOptions
  ];

  let items = $state<ItemRecord[]>([]);
  let loading = $state(false);
  let itemName = $state("");
  let itemCategory = $state("infra");
  let search = $state("");
  let filterCategory = $state("");

  const filteredItems = $derived(
    items.filter((item) => {
      if (filterCategory && item.category !== filterCategory) return false;
      const q = search.trim().toLowerCase();
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q) ||
        item.createdBy.toLowerCase().includes(q)
      );
    })
  );

  async function refresh(): Promise<void> {
    loading = true;
    try {
      items = await listItems();
    } catch (err) {
      notifyError(err instanceof Error ? err.message : "Failed to load items");
    } finally {
      loading = false;
    }
  }

  async function handleCreate(event: SubmitEvent): Promise<void> {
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

  onMount(() => {
    void refresh();
  });
</script>

<div class="space-y-5">
  <PageHeader title="Items" description="Tenant-scoped records synced through HMAC-signed proxy">
    {#snippet actions()}
      <Button variant="secondary" onclick={() => void refresh()} disabled={loading}>
        {loading ? "Refreshing..." : "Refresh"}
      </Button>
    {/snippet}
  </PageHeader>

  <Card title="Create Item">
    <form class="grid gap-3 sm:grid-cols-[1fr_180px_auto] sm:items-end" onsubmit={handleCreate}>
      <Input label="Name" bind:value={itemName} placeholder="Portable Widget" required />
      <Select label="Category" bind:value={itemCategory} options={categoryOptions} />
      <Button type="submit" variant="primary" size="md">Create Item</Button>
    </form>
  </Card>

  <Card title="Item Directory" padding="sm">
    {#snippet actions()}
      <div class="flex flex-wrap items-center gap-2">
        <Input bind:value={search} placeholder="Search..." class="w-44 py-1.5 text-xs" />
        <Select
          bind:value={filterCategory}
          options={filterCategoryOptions}
          align="right"
          class="w-36 py-1.5 text-xs"
        />
      </div>
    {/snippet}

    {#if filteredItems.length === 0}
      <EmptyState
        title={items.length === 0 ? "No items yet" : "No matching items"}
        description={items.length === 0
          ? "Create an item above to verify the Edge Gateway -> Rust Axum flow."
          : "Try clearing the search or category filter."}
      />
    {:else}
      <DataTable headers={["Name", "Category", "Created By", "Created At"]}>
        {#each filteredItems as item (item.id)}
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
</div>
