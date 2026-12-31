import { fireEvent, render, screen } from "@testing-library/svelte";
import { createRawSnippet } from "svelte";
import { describe, expect, it } from "vitest";
import { ADMIN_NAV_GROUPS } from "../src/lib/shell/nav.js";
import AppShell from "../src/lib/ui/AppShell.svelte";
import EmptyState from "../src/lib/ui/EmptyState.svelte";
import Select from "../src/lib/ui/Select.svelte";
import StatCard from "../src/lib/ui/StatCard.svelte";
import { clearToasts, getToasts, notifySuccess } from "../src/lib/ui/toast.svelte.js";

describe("canonical UI primitives", () => {
  it("renders StatCard label, value, and hint", () => {
    render(StatCard, { label: "Edge Provider", value: "cloudflare", hint: "Circuit closed" });
    expect(screen.getByText("Edge Provider")).toBeTruthy();
    expect(screen.getByText("cloudflare")).toBeTruthy();
    expect(screen.getByText("Circuit closed")).toBeTruthy();
  });

  it("renders EmptyState title and description", () => {
    render(EmptyState, { title: "No records", description: "Add your first item." });
    expect(screen.getByText("No records")).toBeTruthy();
    expect(screen.getByText("Add your first item.")).toBeTruthy();
  });

  it("manages reactive toast notifications", () => {
    clearToasts();
    notifySuccess("Saved");
    expect(getToasts()).toHaveLength(1);
    expect(getToasts()[0]?.text).toBe("Saved");
    clearToasts();
    expect(getToasts()).toHaveLength(0);
  });

  it("renders AppShell sidebar groups, active route, and collapse toggle", async () => {
    const children = createRawSnippet(() => ({
      render: () => "<p>Workspace Body</p>"
    }));
    render(AppShell, {
      navGroups: ADMIN_NAV_GROUPS,
      currentPath: "/items",
      provider: "node",
      children
    });

    expect(screen.getByText("Workspace")).toBeTruthy();
    expect(screen.getByText("Domain Modules")).toBeTruthy();
    expect(screen.getByText("Platform")).toBeTruthy();
    expect(screen.getByText("Workspace Body")).toBeTruthy();

    const activeLink = screen.getByRole("link", { name: "Items" });
    expect(activeLink.getAttribute("aria-current")).toBe("page");

    const collapseBtn = screen.getByRole("button", { name: "Collapse sidebar" });
    await fireEvent.click(collapseBtn);
    expect(screen.getByRole("button", { name: "Expand sidebar" })).toBeTruthy();
  });

  it("renders custom accessible Select listbox with click and keyboard navigation", async () => {
    const options = [
      { value: "infra", label: "Infrastructure" },
      { value: "security", label: "Security" },
      { value: "domain", label: "Domain" }
    ];
    render(Select, { label: "Category", value: "infra", options });

    const trigger = screen.getByRole("combobox", { name: "Category" });
    expect(trigger.getAttribute("aria-expanded")).toBe("false");

    await fireEvent.click(trigger);
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByRole("listbox")).toBeTruthy();

    await fireEvent.keyDown(trigger, { key: "ArrowDown" });
    await fireEvent.keyDown(trigger, { key: "Enter" });
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(trigger.textContent).toContain("Security");

    await fireEvent.click(trigger);
    await fireEvent.keyDown(trigger, { key: "Escape" });
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
  });
});
