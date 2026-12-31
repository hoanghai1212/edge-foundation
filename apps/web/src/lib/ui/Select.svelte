<script lang="ts">
  import type { Snippet } from "svelte";
  import type { HTMLSelectAttributes } from "svelte/elements";

  export interface SelectOption {
    value: string;
    label: string;
    description?: string;
    disabled?: boolean;
  }

  interface Props extends Omit<HTMLSelectAttributes, "value" | "class" | "children"> {
    label?: string;
    value?: string;
    options?: ReadonlyArray<SelectOption>;
    placeholder?: string;
    align?: "left" | "right";
    class?: string;
    children?: Snippet;
  }

  let {
    label,
    value = $bindable(""),
    options,
    placeholder = "Select an option",
    align = "left",
    id,
    name,
    disabled = false,
    class: className = "",
    children,
    ...rest
  }: Props = $props();

  const generatedId = $props.id();
  const controlId = $derived(id ?? `ef-select-${generatedId}`);
  const listboxId = $derived(`${controlId}-listbox`);
  const labelId = $derived(`${controlId}-label`);

  let open = $state(false);
  let highlightedIndex = $state(-1);
  let rootEl = $state<HTMLDivElement | null>(null);

  const selectedOption = $derived(options?.find((opt) => opt.value === value) ?? null);

  function firstEnabledIndex(): number {
    if (!options) return -1;
    return options.findIndex((opt) => !opt.disabled);
  }

  function lastEnabledIndex(): number {
    if (!options) return -1;
    for (let i = options.length - 1; i >= 0; i -= 1) {
      if (!options[i]?.disabled) return i;
    }
    return -1;
  }

  function moveHighlight(delta: 1 | -1): void {
    if (!options || options.length === 0) return;
    let idx = highlightedIndex;
    for (let step = 0; step < options.length; step += 1) {
      idx = (idx + delta + options.length) % options.length;
      if (!options[idx]?.disabled) {
        highlightedIndex = idx;
        return;
      }
    }
  }

  function openMenu(): void {
    if (disabled || !options || options.length === 0) return;
    const currentIdx = options.findIndex((opt) => opt.value === value && !opt.disabled);
    highlightedIndex = currentIdx >= 0 ? currentIdx : firstEnabledIndex();
    open = true;
  }

  function closeMenu(): void {
    open = false;
    highlightedIndex = -1;
  }

  function toggleMenu(): void {
    if (open) closeMenu();
    else openMenu();
  }

  function selectOption(opt: SelectOption): void {
    if (opt.disabled) return;
    value = opt.value;
    closeMenu();
  }

  function handleTriggerKeydown(event: KeyboardEvent): void {
    if (disabled || !options) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (!open) openMenu();
      else moveHighlight(1);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      if (!open) openMenu();
      else moveHighlight(-1);
    } else if (event.key === "Home" && open) {
      event.preventDefault();
      highlightedIndex = firstEnabledIndex();
    } else if (event.key === "End" && open) {
      event.preventDefault();
      highlightedIndex = lastEnabledIndex();
    } else if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      if (!open) {
        openMenu();
      } else {
        const active = options[highlightedIndex];
        if (active && !active.disabled) {
          selectOption(active);
        }
      }
    } else if (event.key === "Escape" && open) {
      event.preventDefault();
      closeMenu();
    } else if (event.key === "Tab" && open) {
      closeMenu();
    }
  }

  function handleWindowClick(event: MouseEvent): void {
    if (!open || !rootEl) return;
    const target = event.target as Node | null;
    if (target && !rootEl.contains(target)) {
      closeMenu();
    }
  }
</script>

<svelte:window onclick={handleWindowClick} />

{#if options}
  <div class="relative block space-y-1" bind:this={rootEl}>
    {#if label}
      <label id={labelId} for={controlId} class="block text-xs font-medium text-slate-700">
        {label}
      </label>
    {/if}
    {#if name}
      <input type="hidden" {name} {value} />
    {/if}
    <button
      id={controlId}
      type="button"
      role="combobox"
      aria-haspopup="listbox"
      aria-expanded={open}
      aria-controls={listboxId}
      aria-labelledby={label ? labelId : undefined}
      {disabled}
      onclick={toggleMenu}
      onkeydown={handleTriggerKeydown}
      class="flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-left text-sm text-slate-900 transition hover:border-slate-400 focus:border-indigo-500 disabled:cursor-not-allowed disabled:opacity-60 {className}"
    >
      <span class="truncate {selectedOption ? 'text-slate-900' : 'text-slate-400'}">
        {selectedOption ? selectedOption.label : placeholder}
      </span>
      <svg
        class="h-4 w-4 shrink-0 text-slate-500 transition-transform duration-150 {open ? 'rotate-180' : ''}"
        viewBox="0 0 20 20"
        fill="none"
        stroke="currentColor"
        stroke-width="1.8"
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"
      >
        <path d="m6 8 4 4 4-4" />
      </svg>
    </button>

    {#if open}
      <ul
        id={listboxId}
        role="listbox"
        aria-labelledby={label ? labelId : undefined}
        class="absolute z-50 mt-1 max-h-60 min-w-full overflow-y-auto rounded-xl border border-slate-200 bg-white p-1 shadow-lg ring-1 ring-slate-950/5 {align === 'right'
          ? 'right-0'
          : 'left-0'}"
      >
        {#each options as opt, index (opt.value)}
          {@const isSelected = opt.value === value}
          {@const isHighlighted = index === highlightedIndex}
          <li
            role="option"
            aria-selected={isSelected}
            aria-disabled={opt.disabled || undefined}
            class="flex cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-xs transition {opt.disabled
              ? 'cursor-not-allowed opacity-45'
              : isSelected
                ? 'bg-indigo-50 font-semibold text-indigo-700'
                : isHighlighted
                  ? 'bg-slate-100 text-slate-900'
                  : 'text-slate-700 hover:bg-slate-100'}"
            onmouseenter={() => {
              if (!opt.disabled) highlightedIndex = index;
            }}
            onclick={() => selectOption(opt)}
            onkeydown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                selectOption(opt);
              }
            }}
          >
            <span class="min-w-0">
              <span class="block truncate">{opt.label}</span>
              {#if opt.description}
                <span class="block truncate text-[11px] font-normal text-slate-500">
                  {opt.description}
                </span>
              {/if}
            </span>
            {#if isSelected}
              <svg
                class="h-3.5 w-3.5 shrink-0 text-indigo-600"
                viewBox="0 0 20 20"
                fill="none"
                stroke="currentColor"
                stroke-width="2.2"
                stroke-linecap="round"
                stroke-linejoin="round"
                aria-hidden="true"
              >
                <path d="m4.5 10.5 3.5 3.5 7.5-7.5" />
              </svg>
            {/if}
          </li>
        {/each}
      </ul>
    {/if}
  </div>
{:else}
  <label class="block space-y-1">
    {#if label}
      <span class="block text-xs font-medium text-slate-700">{label}</span>
    {/if}
    <select
      id={controlId}
      {name}
      {disabled}
      bind:value
      class="ef-native-select w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 disabled:cursor-not-allowed disabled:opacity-60 {className}"
      {...rest}
    >
      {#if children}
        {@render children()}
      {/if}
    </select>
  </label>
{/if}
