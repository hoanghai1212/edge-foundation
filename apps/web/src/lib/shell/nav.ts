export type NavIconName = "overview" | "items" | "ai" | "settings" | "layers";

export interface NavItem {
  readonly href: string;
  readonly label: string;
  readonly icon: NavIconName;
  readonly badge?: string;
}

export interface NavGroup {
  readonly label: string;
  readonly items: ReadonlyArray<NavItem>;
}

export const ADMIN_NAV_GROUPS: ReadonlyArray<NavGroup> = [
  {
    label: "Workspace",
    items: [{ href: "/", label: "Overview", icon: "overview" }]
  },
  {
    label: "Domain Modules",
    items: [{ href: "/items", label: "Items", icon: "items" }]
  },
  {
    label: "Platform",
    items: [
      { href: "/ai", label: "AI Gateway", icon: "ai" },
      { href: "/settings", label: "System & Portability", icon: "settings" }
    ]
  }
];

export function isNavItemActive(href: string, currentPath: string): boolean {
  if (href === "/") {
    return currentPath === "/";
  }
  return currentPath === href || currentPath.startsWith(`${href}/`);
}

export function findActiveNavItem(
  pathname: string,
  groups: ReadonlyArray<NavGroup> = ADMIN_NAV_GROUPS
): NavItem | undefined {
  for (const group of groups) {
    for (const item of group.items) {
      if (isNavItemActive(item.href, pathname)) {
        return item;
      }
    }
  }
  return undefined;
}
