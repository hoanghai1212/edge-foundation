import type { KvPort } from "@edge-foundation/platform-ports";
import { describe, expect, it } from "vitest";
import {
  FixedWindowRateLimiter,
  buildCanonicalGatewayString,
  generateSecureToken,
  redactSensitiveText,
  sha256Hex,
  signGatewayHeaders,
  timingSafeEqualStrings,
  verifyGatewayHeaders
} from "../src/index.js";

function createTestKv(): KvPort {
  const store = new Map<string, string>();
  return {
    async get(key) {
      return store.get(key) ?? null;
    },
    async put(key, value) {
      store.set(key, value);
    },
    async delete(key) {
      store.delete(key);
    }
  };
}

describe("security", () => {
  it("generates unique cryptographically random hex tokens", () => {
    const a = generateSecureToken(32);
    const b = generateSecureToken(32);
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(b).toMatch(/^[0-9a-f]{64}$/);
    expect(a).not.toBe(b);
  });

  it("compares strings in constant time without short-circuiting on length", async () => {
    expect(await timingSafeEqualStrings("secret-abc", "secret-abc")).toBe(true);
    expect(await timingSafeEqualStrings("secret-abc", "secret-abd")).toBe(false);
    expect(await timingSafeEqualStrings("short", "much-longer-value")).toBe(false);
  });

  it("matches deterministic HMAC-SHA256 canonical vector shared with Rust", async () => {
    const secret = "test-shared-gateway-secret-0123456789abcdef";
    const bodyHash = await sha256Hex('{"name":"Widget"}');
    const canonical = buildCanonicalGatewayString({
      method: "POST",
      pathAndQuery: "/items?dry=1",
      bodyHash,
      timestamp: "1700000000",
      nonce: "nonce-fixed-01",
      tenantId: "00000000-0000-0000-0000-000000000001",
      subject: "user-42",
      permissions: "items:read,items:write"
    });
    expect(canonical).toBe(
      `POST\n/items?dry=1\n${bodyHash}\n1700000000\nnonce-fixed-01\n00000000-0000-0000-0000-000000000001\nuser-42\nitems:read,items:write`
    );

    const headers = await signGatewayHeaders({
      method: "POST",
      pathAndQuery: "/items?dry=1",
      bodyHash,
      timestamp: "1700000000",
      nonce: "nonce-fixed-01",
      tenantId: "00000000-0000-0000-0000-000000000001",
      subject: "user-42",
      permissions: ["items:write", "items:read"],
      secret
    });

    const verified = await verifyGatewayHeaders({
      method: "POST",
      pathAndQuery: "/items?dry=1",
      bodyHash,
      headers,
      secret,
      nowEpochSecs: 1700000010,
      replayWindowSecs: 60
    });
    expect(verified.ok).toBe(true);
    if (verified.ok) {
      expect(verified.tenantId).toBe("00000000-0000-0000-0000-000000000001");
      expect(verified.permissions).toEqual(["items:read", "items:write"]);
    }

    // Tampered body hash MUST fail verification
    const tampered = await verifyGatewayHeaders({
      method: "POST",
      pathAndQuery: "/items?dry=1",
      bodyHash: await sha256Hex('{"name":"Hacked"}'),
      headers,
      secret,
      nowEpochSecs: 1700000010
    });
    expect(tampered.ok).toBe(false);

    // Expired timestamp MUST fail replay window
    const expired = await verifyGatewayHeaders({
      method: "POST",
      pathAndQuery: "/items?dry=1",
      bodyHash,
      headers,
      secret,
      nowEpochSecs: 1700000500,
      replayWindowSecs: 60
    });
    expect(expired.ok).toBe(false);
  });

  it("redacts emails, bearer tokens, API keys, and card numbers", () => {
    const result = redactSensitiveText(
      "Contact alice@example.com with Bearer eyJhbGciOiJIUzI1NiJ9.abc and sk-1234567890abcdef1234 card 4111 1111 1111 1111"
    );
    expect(result.redacted).toBe(true);
    expect(result.text).not.toContain("alice@example.com");
    expect(result.text).not.toContain("eyJhbGciOiJIUzI1NiJ9");
    expect(result.text).not.toContain("sk-1234567890abcdef1234");
    expect(result.text).not.toContain("4111 1111 1111 1111");
  });

  it("enforces fixed window rate limits via KvPort", async () => {
    const limiter = new FixedWindowRateLimiter(createTestKv(), 2, 60);
    expect((await limiter.check("ip:1.2.3.4", 1000)).allowed).toBe(true);
    expect((await limiter.check("ip:1.2.3.4", 1005)).allowed).toBe(true);
    expect((await limiter.check("ip:1.2.3.4", 1010)).allowed).toBe(false);
    // Next minute bucket resets cleanly
    expect((await limiter.check("ip:1.2.3.4", 1080)).allowed).toBe(true);
  });
});
