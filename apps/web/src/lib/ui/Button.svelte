<script lang="ts">
  import type { Snippet } from "svelte";
  import type { HTMLButtonAttributes } from "svelte/elements";

  type ButtonVariant = "primary" | "secondary" | "success" | "dark" | "ghost" | "danger";
  type ButtonSize = "xs" | "sm" | "md" | "lg";

  interface Props extends Omit<HTMLButtonAttributes, "class" | "type"> {
    variant?: ButtonVariant;
    size?: ButtonSize;
    type?: "button" | "submit" | "reset";
    class?: string;
    children: Snippet;
  }

  let {
    variant = "secondary",
    size = "sm",
    type = "button",
    class: className = "",
    children,
    ...rest
  }: Props = $props();

  const variantClasses: Record<ButtonVariant, string> = {
    primary: "bg-indigo-600 text-white hover:bg-indigo-700",
    secondary: "border border-slate-300 bg-white text-slate-700 hover:bg-slate-50",
    success: "bg-emerald-600 text-white hover:bg-emerald-700",
    dark: "bg-slate-900 text-white hover:bg-slate-800",
    ghost: "text-slate-600 hover:bg-slate-100 hover:text-slate-900",
    danger: "border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100"
  };

  const sizeClasses: Record<ButtonSize, string> = {
    xs: "rounded-md px-2 py-1 text-[11px]",
    sm: "rounded-lg px-3 py-1.5 text-xs",
    md: "rounded-lg px-3.5 py-2 text-xs",
    lg: "min-h-[44px] rounded-xl px-4 py-2.5 text-[15px]"
  };
</script>

<button
  {type}
  class="ef-btn inline-flex shrink-0 items-center justify-center gap-1.5 font-semibold transition disabled:cursor-not-allowed disabled:opacity-50 {variantClasses[variant]} {sizeClasses[size]} {className}"
  {...rest}
>
  {@render children()}
</button>
