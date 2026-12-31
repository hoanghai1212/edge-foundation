import {
  InMemoryBlobAdapter,
  InMemoryEventBus,
  InMemoryKvAdapter,
  MockAiAdapter
} from "@edge-foundation/adapters-node";
import { createJsonLogger, type RuntimePorts } from "@edge-foundation/platform-ports";
import { verifyGatewayHeaders } from "@edge-foundation/security";
import { describe, expect, it, vi } from "vitest";
import { createEdgeGatewayApp } from "../src/app.js";
import { CircuitBreaker } from "../src/circuit-breaker.js";

const SECRET = "unit-test-hmac-secret-0123456789abcdef";

function buildPorts(overrides?: Partial<RuntimePorts>): {
  ports: RuntimePorts;
  events: InMemoryEventBus;
  waitUntilCalls: Promise<unknown>[];
} {
  const events = new InMemoryEventBus();
  const waitUntilCalls: Promise<unknown>[] = [];
  const ports: RuntimePorts = {
    kv: new InMemoryKvAdapter(),
    blob: new InMemoryBlobAdapter(),
    events,
    ai: new MockAiAdapter(),
    upstream: {
      forward: vi.fn(async () => Response.json({ items: [] }))
    },
    logger: createJsonLogger("test-gateway"),
    runtime: {
      provider: "node",
      waitUntil: (p) => {
        waitUntilCalls.push(p);
      }
    },
    config: {
      hmacSecret: SECRET,
      replayWindowSecs: 60,
      rateLimitMaxPerMinute: 100,
      circuitBreakerThreshold: 2,
      circuitBreakerCooldownMs: 1000,
      allowedOrigins: ["http://localhost:5173"]
    },
    ...overrides
  };
  return { ports, events, waitUntilCalls };
}

describe("edge-gateway", () => {
  it("returns health with security headers and request id", async () => {
    const { ports } = buildPorts();
    const app = createEdgeGatewayApp({ portsFactory: () => ports });
    const res = await app.request("/health");
    expect(res.status).toBe(200);
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(res.headers.get("content-security-policy")).toContain("default-src 'self'");
    expect(res.headers.get("x-request-id")).toBeTruthy();
    const body = (await res.json()) as { status: string; provider: string };
    expect(body.status).toBe("ok");
    expect(body.provider).toBe("node");
  });

  it("validates AI use cases, redacts PII, and emits async trace event", async () => {
    const { ports, events, waitUntilCalls } = buildPorts();
    const app = createEdgeGatewayApp({ portsFactory: () => ports });

    const bad = await app.request("/api/v1/ai/complete", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ useCaseId: "unregistered.case", prompt: "hi" })
    });
    expect(bad.status).toBe(400);

    const ok = await app.request("/api/v1/ai/complete", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        useCaseId: "core.summarize",
        prompt: "Reach out to alice@example.com"
      })
    });
    expect(ok.status).toBe(200);
    const data = (await ok.json()) as { redacted: boolean; content: string };
    expect(data.redacted).toBe(true);
    expect(data.content).not.toContain("alice@example.com");

    await Promise.all(waitUntilCalls);
    expect(events.events).toHaveLength(1);
    expect(events.events[0]?.type).toBe("ai.completion.recorded");
  });

  it("streams storage PUT/GET and blocks path traversal keys", async () => {
    const { ports } = buildPorts();
    const app = createEdgeGatewayApp({ portsFactory: () => ports });

    const bad = await app.request("/api/v1/storage/..%2Fsecret", {
      method: "PUT",
      body: "nope"
    });
    expect(bad.status).toBe(400);

    const put = await app.request("/api/v1/storage/reports/q1.txt", {
      method: "PUT",
      headers: { "content-type": "text/plain" },
      body: "quarter-1-data"
    });
    expect(put.status).toBe(201);

    const get = await app.request("/api/v1/storage/reports/q1.txt");
    expect(get.status).toBe(200);
    expect(await get.text()).toBe("quarter-1-data");
  });

  it("signs domain upstream requests with HMAC-SHA256 matching verifier contract", async () => {
    let capturedReq: Request | null = null;
    let capturedPath = "";
    const { ports } = buildPorts({
      upstream: {
        forward: async (req, targetPath) => {
          capturedReq = req;
          capturedPath = targetPath;
          return Response.json({ ok: true });
        }
      }
    });
    const app = createEdgeGatewayApp({ portsFactory: () => ports });

    const res = await app.request("/api/v1/domain/items?limit=5", {
      method: "GET",
      headers: {
        "x-tenant-id": "00000000-0000-0000-0000-000000000099",
        "x-auth-subject": "user-7"
      }
    });
    expect(res.status).toBe(200);
    expect(capturedPath).toBe("/items?limit=5");
    expect(capturedReq).not.toBeNull();

    const verified = await verifyGatewayHeaders({
      method: "GET",
      pathAndQuery: capturedPath,
      headers: (capturedReq as unknown as Request).headers,
      secret: SECRET
    });
    expect(verified.ok).toBe(true);
    if (verified.ok) {
      expect(verified.tenantId).toBe("00000000-0000-0000-0000-000000000099");
      expect(verified.subject).toBe("user-7");
    }
  });

  it("opens circuit breaker after repeated upstream 5xx failures", async () => {
    const breaker = new CircuitBreaker({ failureThreshold: 2, cooldownMs: 60_000 });
    const { ports } = buildPorts({
      upstream: {
        forward: async () => new Response("boom", { status: 503 })
      }
    });
    const app = createEdgeGatewayApp({ portsFactory: () => ports, circuitBreaker: breaker });

    expect((await app.request("/api/v1/domain/items")).status).toBe(503);
    expect((await app.request("/api/v1/domain/items")).status).toBe(503);
    expect(breaker.state).toBe("open");

    const shortCircuited = await app.request("/api/v1/domain/items");
    expect(shortCircuited.status).toBe(503);
    const body = (await shortCircuited.json()) as { error: { code: string } };
    expect(body.error.code).toBe("UPSTREAM_CIRCUIT_OPEN");
  });
});
