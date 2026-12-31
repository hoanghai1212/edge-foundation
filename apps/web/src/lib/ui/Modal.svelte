<script lang="ts">
  import type { Snippet } from "svelte";

  interface Props {
    open: boolean;
    title: string;
    onClose: () => void;
    children: Snippet;
    footer?: Snippet;
  }

  let { open, title, onClose, children, footer }: Props = $props();
</script>

{#if open}
  <div
    class="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 p-4 backdrop-blur-[1px]"
    role="dialog"
    aria-modal="true"
    aria-label={title}
  >
    <div class="w-full max-w-lg rounded-2xl border border-slate-200 bg-white shadow-xl">
      <div class="flex items-center justify-between border-b border-slate-100 px-5 py-3.5">
        <h2 class="text-sm font-semibold text-slate-900">{title}</h2>
        <button
          type="button"
          onclick={onClose}
          class="rounded-md px-2 py-1 text-xs font-medium text-slate-500 hover:bg-slate-100 hover:text-slate-900"
          aria-label="Close modal"
        >
          Close
        </button>
      </div>
      <div class="p-5">{@render children()}</div>
      {#if footer}
        <div class="flex justify-end gap-2 border-t border-slate-100 px-5 py-3">{@render footer()}</div>
      {/if}
    </div>
  </div>
{/if}
