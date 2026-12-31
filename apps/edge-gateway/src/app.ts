import { Hono } from "hono";
import { z } from "zod";
import { createEventEnvelope, type RuntimePorts } from "@edge-foundation/platform-ports";
import {
  EMPTY_SHA256_HEX,
  FixedWindowRateLimiter,
  GW_HEADERS,
  createSecurityHeaders,
  sha256Hex,
  signGatewayHeaders
} from "@edge-foundation/security";
import { CircuitBreaker } from "./circuit-breaker.js";

type Variables = {
  ports: RuntimePorts;
  requestId: string;
  traceParent: string;
};

export interface EdgeGatewayOptions {
  portsFactory: (env: unknown, ctx?: unknown) => RuntimePorts;
  circuitBreaker?: CircuitBreaker;
}

const aiRequestSchema = z.object({
  useCaseId: z.string().min(1).max(100),
  prompt: z.string().min(1).max(16_000),
  systemPrompt: z.string().max(4_000).optional(),
  maxTokens: z.number().int().positive().max(4096).optional(),
  temperature: z.number().min(0).max(2).optional()
});

function isSafeStorageKey(raw: string): boolean {
  if (!raw || raw.length > 512) return false;
  if (raw.includes("..") || raw.startsWith("/") || raw.includes("\\")) return false;
  return /^[A-Za-z0-9._\-/]+$/.test(raw);
}

function resolveCorsOrigin(origin: string | undefined, allowed: ReadonlyArray<string>): string | null {
  if (!origin) return null;
  if (allowed.includes(origin)) return origin;
  return null;
}

export function createEdgeGatewayApp(options: EdgeGatewayOptions): Hono<{ Variables: Variables }> {
  const app = new Hono<{ Variables: Variables }>();
  const breaker =
    options.circuitBreaker ??
    new CircuitBreaker({ failureThreshold: 5, cooldownMs: 15_000 });

  app.use("*", async (c, next) => {
    let executionCtx: unknown;
    try {
      executionCtx = c.executionCtx;
    } catch {
      // Hono throws when accessing executionCtx on Node.js / non-Workers runtimes.
      executionCtx = undefined;
    }
    const ports = options.portsFactory(c.env, executionCtx);
    const requestId = c.req.header(GW_HEADERS.requestId) || globalThis.crypto.randomUUID();
    const traceParent =
      c.req.header(GW_HEADERS.traceParent) ||
      `00-${requestId.replaceAll("-", "").padEnd(32, "0").slice(0, 32)}-0000000000000001-01`;

    c.set("ports", ports);
    c.set("requestId", requestId);
    c.set("traceParent", traceParent);

    const origin = c.req.header("origin");
    const allowOrigin = resolveCorsOrigin(origin, ports.config.allowedOrigins);
    if (c.req.method === "OPTIONS") {
      const headers = new Headers(createSecurityHeaders({ enableHsts: ports.runtime.provider === "cloudflare" }));
      headers.set(GW_HEADERS.requestId, requestId);
      if (allowOrigin) {
        headers.set("Access-Control-Allow-Origin", allowOrigin);
        headers.set("Vary", "Origin");
        headers.set("Access-Control-Allow-Methods", "GET,POST,PUT,PATCH,DELETE,OPTIONS");
        headers.set(
          "Access-Control-Allow-Headers",
          "Content-Type,Authorization,X-Tenant-Id,X-Auth-Subject,X-Auth-Permissions,X-Request-Id,Traceparent"
        );
      }
      return new Response(null, { status: 204, headers });
    }

    await next();

    const secHeaders = createSecurityHeaders({
      enableHsts: ports.runtime.provider === "cloudflare"
    });
    for (const [key, value] of Object.entries(secHeaders)) {
      c.res.headers.set(key, value);
    }
    if (c.req.path.startsWith("/api/") && !c.res.headers.has("Cache-Control")) {
      c.res.headers.set("Cache-Control", "no-store");
    }
    c.res.headers.set(GW_HEADERS.requestId, requestId);
    c.res.headers.set(GW_HEADERS.traceParent, traceParent);
    if (allowOrigin) {
      c.res.headers.set("Access-Control-Allow-Origin", allowOrigin);
      c.res.headers.set("Vary", "Origin");
    }
  });

  app.onError((err, c) => {
    const ports = c.get("ports");
    const requestId = c.get("requestId") || "unknown";
    if (ports) {
      ports.logger.error("unhandled gateway error", {
        requestId,
        path: c.req.path,
        error: err instanceof Error ? err.message : String(err)
      });
    }
    return c.json(
      {
        error: {
          code: "INTERNAL_ERROR",
          message: "Internal gateway error",
          requestId
        }
      },
      500
    );
  });

  app.get("/health", (c) => {
    const ports = c.get("ports");
    return c.json({
      status: "ok",
      provider: ports.runtime.provider,
      circuitState: breaker.state,
      timestamp: new Date().toISOString()
    });
  });

  app.get("/api/v1/capabilities", (c) => {
    const ports = c.get("ports");
    return c.json({
      provider: ports.runtime.provider,
      circuitState: breaker.state,
      aiUseCases: ports.ai.listUseCases()
    });
  });

  // Single AI Gateway endpoint — validates use case, redacts PII, emits audit event asynchronously.
  app.post("/api/v1/ai/complete", async (c) => {
    const ports = c.get("ports");
    const requestId = c.get("requestId");
    const traceParent = c.get("traceParent");

    const clientIp = c.req.header("cf-connecting-ip") ?? c.req.header("x-forwarded-for") ?? "local";
    const limiter = new FixedWindowRateLimiter(ports.kv, ports.config.rateLimitMaxPerMinute, 60);
    const rate = await limiter.check(`ai:${clientIp}`);
    if (!rate.allowed) {
      return c.json(
        { error: { code: "RATE_LIMITED", message: "Too many AI requests", requestId } },
        429
      );
    }

    const rawBody = await c.req.json().catch(() => null);
    const parsed = aiRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      return c.json(
        {
          error: {
            code: "INVALID_REQUEST",
            message: "Invalid AI completion payload",
            requestId
          }
        },
        400
      );
    }

    const useCase = ports.ai.getUseCase(parsed.data.useCaseId);
    if (!useCase) {
      return c.json(
        {
          error: {
            code: "UNKNOWN_AI_USE_CASE",
            message: `Unregistered AI use case: ${parsed.data.useCaseId}`,
            requestId
          }
        },
        400
      );
    }

    const tenantId = c.req.header(GW_HEADERS.tenantId) ?? undefined;
    const result = await ports.ai.complete({
      ...parsed.data,
      tenantId,
      traceId: traceParent
    });

    ports.runtime.waitUntil(
      ports.events.publish(
        createEventEnvelope({
          type: "ai.completion.recorded",
          tenantId,
          traceId: traceParent,
          payload: {
            useCaseId: result.useCaseId,
            provider: result.provider,
            model: result.model,
            redacted: result.redacted,
            latencyMs: result.latencyMs
          }
        })
      )
    );

    return c.json(result);
  });

  // Streaming object storage pass-through (R2 on CF <-> S3/RustFS/InMemory on Exit)
  app.put("/api/v1/storage/:key{.+}", async (c) => {
    const ports = c.get("ports");
    const requestId = c.get("requestId");
    const key = c.req.param("key");
    if (!isSafeStorageKey(key)) {
      return c.json(
        { error: { code: "INVALID_KEY", message: "Invalid storage key", requestId } },
        400
      );
    }
    const contentType = c.req.header("content-type") ?? "application/octet-stream";
    if (!c.req.raw.body) {
      return c.json(
        { error: { code: "EMPTY_BODY", message: "Request body is required", requestId } },
        400
      );
    }
    await ports.blob.put(key, c.req.raw.body, { contentType });
    return c.json({ key, contentType, stored: true }, 201);
  });

  app.get("/api/v1/storage/:key{.+}", async (c) => {
    const ports = c.get("ports");
    const requestId = c.get("requestId");
    const key = c.req.param("key");
    if (!isSafeStorageKey(key)) {
      return c.json(
        { error: { code: "INVALID_KEY", message: "Invalid storage key", requestId } },
        400
      );
    }
    const obj = await ports.blob.get(key);
    if (!obj) {
      return c.json(
        { error: { code: "NOT_FOUND", message: "Object not found", requestId } },
        404
      );
    }
    const headers = new Headers();
    headers.set("Content-Type", obj.contentType);
    if (obj.size !== undefined) {
      headers.set("Content-Length", String(obj.size));
    }
    return new Response(obj.body, { status: 200, headers });
  });

  // HMAC-signed proxy to Rust Axum Domain Services (Cloudflare Containers/Tunnel <-> Docker)
  app.all("/api/v1/domain/*", async (c) => {
    const ports = c.get("ports");
    const requestId = c.get("requestId");
    const traceParent = c.get("traceParent");

    if (!breaker.canExecute()) {
      return c.json(
        {
          error: {
            code: "UPSTREAM_CIRCUIT_OPEN",
            message: "Domain service temporarily unavailable",
            requestId
          }
        },
        503
      );
    }

    if (!ports.config.hmacSecret) {
      return c.json(
        {
          error: {
            code: "GATEWAY_MISCONFIGURED",
            message: "Gateway HMAC secret is not configured",
            requestId
          }
        },
        500
      );
    }

    const url = new URL(c.req.url);
    const strippedPath = url.pathname.replace(/^\/api\/v1\/domain/, "") || "/";
    const pathAndQuery = `${strippedPath}${url.search}`;

    // NOTE: HMAC signs SHA-256 of request body for mutating calls (bounded by gateway limits).
    // Empty/read methods use EMPTY_SHA256_HEX without buffering.
    let bodyBuffer: ArrayBuffer | null = null;
    let bodyHash = EMPTY_SHA256_HEX;
    if (c.req.method !== "GET" && c.req.method !== "HEAD") {
      bodyBuffer = await c.req.arrayBuffer();
      bodyHash = await sha256Hex(bodyBuffer);
    }

    const tenantId = c.req.header(GW_HEADERS.tenantId) ?? "00000000-0000-0000-0000-000000000001";
    const subject = c.req.header(GW_HEADERS.subject) ?? "anonymous";
    const permissions = c.req.header(GW_HEADERS.permissions) ?? "items:read,items:write";

    const signedHeaders = await signGatewayHeaders({
      method: c.req.method,
      pathAndQuery,
      bodyHash,
      requestId,
      traceParent,
      tenantId,
      subject,
      permissions,
      secret: ports.config.hmacSecret
    });

    const outHeaders = new Headers();
    const contentType = c.req.header("content-type");
    if (contentType) outHeaders.set("content-type", contentType);
    const accept = c.req.header("accept");
    if (accept) outHeaders.set("accept", accept);
    for (const [k, v] of Object.entries(signedHeaders)) {
      outHeaders.set(k, v);
    }

    const forwardReq = new Request(c.req.url, {
      method: c.req.method,
      headers: outHeaders,
      body: bodyBuffer
    });

    try {
      const upstreamRes = await ports.upstream.forward(forwardReq, pathAndQuery);
      if (upstreamRes.status >= 500) {
        breaker.recordFailure();
      } else {
        breaker.recordSuccess();
      }
      const resHeaders = new Headers(upstreamRes.headers);
      resHeaders.set(GW_HEADERS.requestId, requestId);
      resHeaders.set(GW_HEADERS.traceParent, traceParent);
      // Stream upstream response body directly without buffering.
      return new Response(upstreamRes.body, {
        status: upstreamRes.status,
        headers: resHeaders
      });
    } catch (err) {
      breaker.recordFailure();
      ports.logger.error("domain upstream request failed", {
        requestId,
        path: pathAndQuery,
        error: err instanceof Error ? err.message : String(err)
      });
      return c.json(
        {
          error: {
            code: "UPSTREAM_UNAVAILABLE",
            message: "Unable to reach domain service",
            requestId
          }
        },
        502
      );
    }
  });

  return app;
}
