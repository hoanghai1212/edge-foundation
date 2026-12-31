import { render, screen } from "@testing-library/svelte";
import { describe, expect, it } from "vitest";
import StatCard from "../src/lib/ui/StatCard.svelte";
import EmptyState from "../src/lib/ui/EmptyState.svelte";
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
});
