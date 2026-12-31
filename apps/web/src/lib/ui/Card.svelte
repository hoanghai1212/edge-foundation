<script lang="ts">
  import type { Snippet } from "svelte";

  interface Props {
    title?: string;
    padding?: "none" | "sm" | "md";
    class?: string;
    actions?: Snippet;
    children: Snippet;
  }

  let { title, padding = "md", class: className = "", actions, children }: Props = $props();

  const padClasses = {
    none: "",
    sm: "p-3.5",
    md: "p-5"
  };
</script>

<section class="rounded-2xl border border-slate-200 bg-white shadow-xs {className}">
  {#if title || actions}
    <div class="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-5 py-3.5">
      {#if title}
        <h3 class="text-sm font-semibold text-slate-900">{title}</h3>
      {/if}
      {#if actions}
        <div class="flex items-center gap-2">{@render actions()}</div>
      {/if}
    </div>
  {/if}
  <div class={padClasses[padding]}>
    {@render children()}
  </div>
</section>
