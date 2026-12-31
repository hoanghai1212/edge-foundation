<script lang="ts">
  import type { HTMLInputAttributes } from "svelte/elements";

  interface Props extends Omit<HTMLInputAttributes, "type" | "checked" | "class"> {
    label: string;
    checked?: boolean;
    class?: string;
  }

  let { label, checked = $bindable(false), class: className = "", ...rest }: Props = $props();
</script>

<label class="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700 {className}">
  <input
    type="checkbox"
    bind:checked
    class="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
    {...rest}
  />
  <span>{label}</span>
</label>
