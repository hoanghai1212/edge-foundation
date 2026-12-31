import { describe, expect, it } from "vitest";
import {
  AiUseCaseRegistry,
  DEFAULT_AI_USE_CASES,
  createEventEnvelope
} from "../src/index.js";

describe("platform-ports", () => {
  it("registers, retrieves, and sorts AI use cases deterministically", () => {
    const registry = new AiUseCaseRegistry(DEFAULT_AI_USE_CASES);
    registry.register({
      id: "billing.draft_note",
      module: "billing",
      description: "Draft invoice follow-up note",
      maxTokens: 300,
      redactPii: true
    });

    expect(registry.get("core.summarize")?.redactPii).toBe(true);
    expect(registry.get("missing")).toBeUndefined();
    expect(registry.list().map((u) => u.id)).toEqual([
      "billing.draft_note",
      "core.summarize",
      "items.classify"
    ]);
  });

  it("rejects invalid AI use case definitions", () => {
    const registry = new AiUseCaseRegistry();
    expect(() =>
      registry.register({
        id: "   ",
        module: "core",
        description: "bad",
        maxTokens: 100,
        redactPii: true
      })
    ).toThrow(/empty/);
    expect(() =>
      registry.register({
        id: "bad.tokens",
        module: "core",
        description: "bad",
        maxTokens: 0,
        redactPii: true
      })
    ).toThrow(/maxTokens/);
  });

  it("creates versioned EventEnvelope with UUID and timestamp", () => {
    const env = createEventEnvelope({
      type: "items.created",
      tenantId: "00000000-0000-0000-0000-000000000001",
      traceId: "trace-123",
      payload: { itemId: "abc" }
    });

    expect(env.id).toMatch(/^[0-9a-f-]{36}$/i);
    expect(env.version).toBe(1);
    expect(env.type).toBe("items.created");
    expect(env.tenantId).toBe("00000000-0000-0000-0000-000000000001");
    expect(env.traceId).toBe("trace-123");
    expect(env.payload).toEqual({ itemId: "abc" });
    expect(Number.isNaN(Date.parse(env.occurredAt))).toBe(false);
  });
});
