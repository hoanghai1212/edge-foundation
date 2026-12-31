<script lang="ts">
  import type { Snippet } from "svelte";

  interface Props {
    title: string;
    description?: string;
    actions?: Snippet;
  }

  let { title, description, actions }: Props = $props();
</script>

<header class="flex flex-wrap items-center justify-between gap-3">
  <div class="min-w-0">
    <h1 class="text-lg font-bold tracking-tight text-slate-900 sm:text-xl">{title}</h1>
    {#if description}
      <p class="text-xs text-slate-500">{description}</p>
    {/if}
  </div>
  {#if actions}
    <div class="flex flex-wrap items-center gap-2">
      {@render actions()}
    </div>
  {/if}
</header>
