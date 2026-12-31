<script lang="ts">
  import type { HTMLInputAttributes } from "svelte/elements";

  interface Props extends Omit<HTMLInputAttributes, "value" | "class"> {
    label?: string;
    value?: string;
    class?: string;
  }

  let { label, value = $bindable(""), id, class: className = "", ...rest }: Props = $props();
</script>

<label class="block space-y-1">
  {#if label}
    <span class="block text-xs font-medium text-slate-700">{label}</span>
  {/if}
  <input
    {id}
    bind:value
    class="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 {className}"
    {...rest}
  />
</label>
