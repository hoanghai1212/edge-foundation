<script lang="ts">
  import "../app.css";
  import { onMount, type Snippet } from "svelte";
  import { page } from "$app/state";
  import { fetchHealth } from "#lib/api/client.js";
  import { ADMIN_NAV_GROUPS } from "#lib/shell/nav.js";
  import { AppShell, ToastHost } from "#lib/ui/index.js";

  let { children }: { children: Snippet } = $props();
  let provider = $state<"cloudflare" | "node" | null>(null);

  onMount(async () => {
    try {
      const h = await fetchHealth();
      provider = h.provider;
    } catch {
      provider = null;
    }
  });
</script>

<ToastHost />
<AppShell
  navGroups={ADMIN_NAV_GROUPS}
  currentPath={page.url.pathname}
  {provider}
>
  {@render children()}
</AppShell>
