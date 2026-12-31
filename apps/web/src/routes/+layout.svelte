<script lang="ts">
  import "../app.css";
  import type { Snippet } from "svelte";
  import { ToastHost } from "#lib/ui/index.js";

  let { children }: { children: Snippet } = $props();
</script>

<ToastHost />
<main class="min-h-screen">
  {@render children()}
</main>
