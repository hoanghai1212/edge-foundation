<script lang="ts">
  import type { Snippet } from "svelte";
  import {
    findActiveNavItem,
    isNavItemActive,
    type NavGroup,
    type NavIconName
  } from "../shell/nav.js";
  import Badge from "./Badge.svelte";

  interface Props {
    brand?: string;
    brandSubtitle?: string;
    navGroups: ReadonlyArray<NavGroup>;
    currentPath: string;
    provider?: "cloudflare" | "node" | null;
    tenantLabel?: string;
    topbarActions?: Snippet;
    children: Snippet;
  }

  let {
    brand = "Edge Foundation",
    brandSubtitle = "Admin Console",
    navGroups,
    currentPath,
    provider = null,
    tenantLabel = "Default Tenant",
    topbarActions,
    children
  }: Props = $props();

  let collapsed = $state(false);
  let mobileOpen = $state(false);

  const activeItem = $derived(findActiveNavItem(currentPath, navGroups));

  function handleWindowKeydown(event: KeyboardEvent): void {
    if (event.key === "Escape" && mobileOpen) {
      mobileOpen = false;
    }
  }

  function closeMobile(): void {
    mobileOpen = false;
  }
</script>

<svelte:window onkeydown={handleWindowKeydown} />

{#snippet navIcon(name: NavIconName)}
  <svg
    class="h-4 w-4 shrink-0"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="1.8"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    {#if name === "overview"}
      <rect x="3" y="3" width="7" height="9" rx="1.5" />
      <rect x="14" y="3" width="7" height="5" rx="1.5" />
      <rect x="14" y="12" width="7" height="9" rx="1.5" />
      <rect x="3" y="16" width="7" height="5" rx="1.5" />
    {:else if name === "items"}
      <path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z" />
      <path d="m3.3 7 8.7 5 8.7-5" />
      <path d="M12 22V12" />
    {:else if name === "ai"}
      <path d="M12 3v3" />
      <path d="M12 18v3" />
      <path d="m4.93 4.93 2.12 2.12" />
      <path d="m16.95 16.95 2.12 2.12" />
      <path d="M3 12h3" />
      <path d="M18 12h3" />
      <circle cx="12" cy="12" r="4" />
    {:else if name === "settings"}
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.01a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51h.01a1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.01a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z" />
    {:else}
      <polygon points="12 2 2 7 12 12 22 7 12 2" />
      <polyline points="2 17 12 22 22 17" />
      <polyline points="2 12 12 17 22 12" />
    {/if}
  </svg>
{/snippet}

{#snippet sidebarContent(isCompact: boolean, onNavigate?: () => void)}
  <div class="flex h-14 items-center justify-between border-b border-slate-200 px-3.5">
    <a href="/" class="flex min-w-0 items-center gap-2.5" onclick={onNavigate}>
      <span
        class="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-indigo-600 text-xs font-bold text-white"
        aria-hidden="true"
      >
        EF
      </span>
      {#if !isCompact}
        <span class="min-w-0">
          <span class="block truncate text-sm font-bold text-slate-900">{brand}</span>
          <span class="block truncate text-[11px] text-slate-500">{brandSubtitle}</span>
        </span>
      {/if}
    </a>
  </div>

  <nav class="flex-1 space-y-5 overflow-y-auto px-2.5 py-4" aria-label="Sidebar navigation">
    {#each navGroups as group (group.label)}
      <div class="space-y-1">
        {#if !isCompact}
          <p class="px-2.5 pb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            {group.label}
          </p>
        {/if}
        {#each group.items as item (item.href)}
          {@const active = isNavItemActive(item.href, currentPath)}
          <a
            href={item.href}
            aria-current={active ? "page" : undefined}
            title={isCompact ? item.label : undefined}
            onclick={onNavigate}
            class="flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs font-semibold transition {active
              ? 'bg-indigo-50 text-indigo-700 ring-1 ring-inset ring-indigo-200'
              : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'} {isCompact ? 'justify-center' : ''}"
          >
            {@render navIcon(item.icon)}
            {#if !isCompact}
              <span class="truncate">{item.label}</span>
              {#if item.badge}
                <span class="ml-auto rounded-full bg-slate-200 px-1.5 py-0.5 text-[10px] font-semibold text-slate-700">
                  {item.badge}
                </span>
              {/if}
            {/if}
          </a>
        {/each}
      </div>
    {/each}
  </nav>

  <div class="border-t border-slate-200 p-3">
    {#if !isCompact}
      <div class="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2">
        <p class="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Runtime</p>
        <p class="mt-0.5 truncate text-xs font-semibold text-slate-800">
          {provider === "cloudflare"
            ? "Cloudflare Workers"
            : provider === "node"
              ? "Node Escape-Hatch"
              : "Connecting..."}
        </p>
      </div>
    {:else}
      <div
        class="mx-auto h-2.5 w-2.5 rounded-full {provider === 'cloudflare'
          ? 'bg-indigo-500'
          : provider === 'node'
            ? 'bg-emerald-500'
            : 'bg-amber-400'}"
        title={provider ?? "Connecting"}
        aria-label={provider ?? "Connecting"}
      ></div>
    {/if}
  </div>
{/snippet}

<div class="flex min-h-screen bg-slate-50 text-slate-900">
  <!-- Desktop collapsible sidebar -->
  <aside
    class="sticky top-0 hidden h-screen shrink-0 flex-col border-r border-slate-200 bg-white transition-[width] duration-150 lg:flex {collapsed
      ? 'w-[72px]'
      : 'w-64'}"
  >
    {@render sidebarContent(collapsed)}
  </aside>

  <!-- Mobile drawer overlay -->
  {#if mobileOpen}
    <div class="fixed inset-0 z-40 flex lg:hidden" role="dialog" aria-modal="true" aria-label="Navigation menu">
      <button
        type="button"
        class="fixed inset-0 bg-slate-950/40"
        aria-label="Close navigation menu"
        onclick={closeMobile}
      ></button>
      <aside class="relative z-50 flex h-full w-64 max-w-[82vw] flex-col border-r border-slate-200 bg-white shadow-xl">
        {@render sidebarContent(false, closeMobile)}
      </aside>
    </div>
  {/if}

  <!-- Main column -->
  <div class="flex min-w-0 flex-1 flex-col">
    <header class="sticky top-0 z-30 flex h-14 items-center justify-between gap-3 border-b border-slate-200 bg-white/95 px-4 backdrop-blur-sm sm:px-6">
      <div class="flex min-w-0 items-center gap-2.5">
        <button
          type="button"
          class="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100 hover:text-slate-900 lg:hidden"
          aria-label="Toggle navigation menu"
          aria-expanded={mobileOpen}
          onclick={() => (mobileOpen = !mobileOpen)}
        >
          <svg class="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
            <path d="M4 6h16M4 12h16M4 18h16" stroke-linecap="round" />
          </svg>
        </button>

        <button
          type="button"
          class="hidden h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100 hover:text-slate-900 lg:inline-flex"
          aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          aria-pressed={collapsed}
          onclick={() => (collapsed = !collapsed)}
        >
          <svg class="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
            <rect x="3" y="4" width="18" height="16" rx="2" />
            <path d="M9 4v16" />
          </svg>
        </button>

        <span class="truncate text-sm font-semibold text-slate-900">
          {activeItem?.label ?? brand}
        </span>
      </div>

      <div class="flex shrink-0 items-center gap-2">
        {#if provider === "cloudflare"}
          <Badge tone="brand">Cloudflare</Badge>
        {:else if provider === "node"}
          <Badge tone="success">Node Exit</Badge>
        {:else}
          <Badge tone="warning">Offline</Badge>
        {/if}

        <span class="hidden rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-600 sm:inline-flex">
          {tenantLabel}
        </span>

        {#if topbarActions}
          {@render topbarActions()}
        {/if}
      </div>
    </header>

    <main class="flex-1 min-w-0">
      <div class="mx-auto w-full max-w-6xl px-4 py-6 sm:px-6">
        {@render children()}
      </div>
    </main>
  </div>
</div>
