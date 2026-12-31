<script lang="ts">
  import type { Snippet } from "svelte";

  type BadgeTone = "neutral" | "brand" | "success" | "warning" | "danger";

  interface Props {
    tone?: BadgeTone;
    class?: string;
    children: Snippet;
  }

  let { tone = "neutral", class: className = "", children }: Props = $props();

  const toneClasses: Record<BadgeTone, string> = {
    neutral: "bg-slate-100 text-slate-700 ring-slate-200",
    brand: "bg-indigo-50 text-indigo-700 ring-indigo-200",
    success: "bg-emerald-50 text-emerald-700 ring-emerald-200",
    warning: "bg-amber-50 text-amber-800 ring-amber-200",
    danger: "bg-rose-50 text-rose-700 ring-rose-200"
  };
</script>

<span
  class="inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold ring-1 ring-inset {toneClasses[tone]} {className}"
>
  {@render children()}
</span>
