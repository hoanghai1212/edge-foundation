<script lang="ts">
  interface Props {
    label: string;
    value: string | number;
    hint?: string;
  }

  let { label, value, hint }: Props = $props();
</script>

<div class="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
  <p class="text-xs font-medium text-slate-500">{label}</p>
  <p class="mt-1 text-xl font-bold tracking-tight text-slate-900">{value}</p>
  {#if hint}
    <p class="mt-0.5 text-[11px] text-slate-400">{hint}</p>
  {/if}
</div>
