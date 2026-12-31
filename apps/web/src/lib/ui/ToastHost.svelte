<script lang="ts">
  import { dismissToast, getToasts } from "./toast.svelte.js";

  const toneClasses = {
    success: "border-emerald-200 bg-emerald-50 text-emerald-900",
    error: "border-rose-200 bg-rose-50 text-rose-900",
    info: "border-slate-200 bg-white text-slate-900"
  } as const;
</script>

<div class="pointer-events-none fixed top-4 right-4 z-50 flex max-w-sm flex-col gap-2">
  {#each getToasts() as toast (toast.id)}
    <div
      role="status"
      class="pointer-events-auto flex items-start justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-xs font-medium shadow-md {toneClasses[toast.tone]}"
    >
      <span>{toast.text}</span>
      <button
        type="button"
        onclick={() => dismissToast(toast.id)}
        class="text-slate-400 hover:text-slate-700"
        aria-label="Dismiss"
      >
        x
      </button>
    </div>
  {/each}
</div>
