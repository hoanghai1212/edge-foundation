<script lang="ts">
  export interface TabItem {
    id: string;
    label: string;
  }

  interface Props {
    items: ReadonlyArray<TabItem>;
    active: string;
    onSelect: (id: string) => void;
  }

  let { items, active, onSelect }: Props = $props();
</script>

<div role="tablist" class="inline-flex flex-wrap gap-1 rounded-xl bg-slate-100 p-1">
  {#each items as item (item.id)}
    <button
      type="button"
      role="tab"
      aria-selected={active === item.id}
      onclick={() => onSelect(item.id)}
      class="rounded-lg px-3 py-1.5 text-xs font-semibold transition {active === item.id
        ? 'bg-white text-slate-900 shadow-xs'
        : 'text-slate-600 hover:text-slate-900'}"
    >
      {item.label}
    </button>
  {/each}
</div>
