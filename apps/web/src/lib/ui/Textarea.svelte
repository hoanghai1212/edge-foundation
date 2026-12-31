<script lang="ts">
  import type { HTMLTextareaAttributes } from "svelte/elements";

  interface Props extends Omit<HTMLTextareaAttributes, "value" | "class"> {
    label?: string;
    value?: string;
    class?: string;
  }

  let {
    label,
    value = $bindable(""),
    id,
    rows = 3,
    class: className = "",
    ...rest
  }: Props = $props();
</script>

<label class="block space-y-1">
  {#if label}
    <span class="block text-xs font-medium text-slate-700">{label}</span>
  {/if}
  <textarea
    {id}
    {rows}
    bind:value
    class="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 {className}"
    {...rest}
  ></textarea>
</label>
