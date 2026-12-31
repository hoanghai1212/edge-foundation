<script lang="ts">
  import type { Snippet } from "svelte";

  interface Props {
    headers: ReadonlyArray<string>;
    children: Snippet;
  }

  let { headers, children }: Props = $props();
</script>

<div class="overflow-x-auto rounded-xl border border-slate-200">
  <table class="min-w-full divide-y divide-slate-200 text-left text-xs">
    <thead class="bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
      <tr>
        {#each headers as header (header)}
          <th class="px-4 py-2.5">{header}</th>
        {/each}
      </tr>
    </thead>
    <tbody class="divide-y divide-slate-100 bg-white text-slate-700">
      {@render children()}
    </tbody>
  </table>
</div>
