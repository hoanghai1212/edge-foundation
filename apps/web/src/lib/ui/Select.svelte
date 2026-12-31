<script lang="ts">
  import type { Snippet } from "svelte";
  import type { HTMLSelectAttributes } from "svelte/elements";

  interface Props extends Omit<HTMLSelectAttributes, "value" | "class"> {
    label?: string;
    value?: string;
    class?: string;
    children: Snippet;
  }

  let {
    label,
    value = $bindable(""),
    id,
    class: className = "",
    children,
    ...rest
  }: Props = $props();
</script>

<label class="block space-y-1">
  {#if label}
    <span class="block text-xs font-medium text-slate-700">{label}</span>
  {/if}
  <select
    {id}
    bind:value
    class="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 {className}"
    {...rest}
  >
    {@render children()}
  </select>
</label>
