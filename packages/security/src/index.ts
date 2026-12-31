import type { KvPort } from "@edge-foundation/platform-ports";

const encoder = new TextEncoder();

export const GW_HEADERS = {
  timestamp: "x-gw-timestamp",
  nonce: "x-gw-nonce",
  signature: "x-gw-signature",
  requestId: "x-request-id",
  traceParent: "traceparent",
  tenantId: "x-tenant-id",
  subject: "x-auth-subject",
  permissions: "x-auth-permissions"
} as const;

export function bytesToHex(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i += 1) {
    out += (bytes[i] ?? 0).toString(16).padStart(2, "0");
  }
  return out;
}

export function generateSecureToken(byteLength = 32): string {
  const bytes = new Uint8Array(byteLength);
  globalThis.crypto.getRandomValues(bytes);
  return bytesToHex(bytes);
}

export async function sha256Hex(data: ArrayBuffer | Uint8Array | string): Promise<string> {
  const bytes =
    typeof data === "string"
      ? encoder.encode(data)
      : data instanceof Uint8Array
        ? data
        : new Uint8Array(data);
  const owned = new Uint8Array(bytes.byteLength);
  owned.set(bytes);
  const digest = await globalThis.crypto.subtle.digest("SHA-256", owned);
  return bytesToHex(new Uint8Array(digest));
}

export const EMPTY_SHA256_HEX =
  "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";

interface SubtleWithTimingSafeEqual {
  timingSafeEqual?: (a: ArrayBufferView | ArrayBuffer, b: ArrayBufferView | ArrayBuffer) => boolean;
}

/**
 * Constant-time string comparison.
 * Both inputs are hashed with SHA-256 to a fixed 32-byte digest first so
 * input length never leaks through early return or timing differences.
 */
export async function timingSafeEqualStrings(a: string, b: string): Promise<boolean> {
  const [hashA, hashB] = await Promise.all([
    globalThis.crypto.subtle.digest("SHA-256", encoder.encode(a)),
    globalThis.crypto.subtle.digest("SHA-256", encoder.encode(b))
  ]);

  const subtle = globalThis.crypto.subtle as SubtleWithTimingSafeEqual;
  if (typeof subtle.timingSafeEqual === "function") {
    return subtle.timingSafeEqual(hashA, hashB);
  }

  const viewA = new Uint8Array(hashA);
  const viewB = new Uint8Array(hashB);
  let diff = 0;
  for (let i = 0; i < viewA.length; i += 1) {
    diff |= (viewA[i] ?? 0) ^ (viewB[i] ?? 0);
  }
  return diff === 0;
}

export function normalizePermissions(permissions?: ReadonlyArray<string> | string): string {
  const rawList =
    typeof permissions === "string" ? permissions.split(",") : permissions ?? [];
  const cleaned = rawList
    .map((p) => p.trim())
    .filter((p) => p.length > 0);
  return [...new Set(cleaned)].sort().join(",");
}

export interface CanonicalGatewaySignatureInput {
  method: string;
  pathAndQuery: string;
  bodyHash: string;
  timestamp: string;
  nonce: string;
  tenantId: string;
  subject: string;
  permissions: string;
}

/**
 * Canonical string MUST match `services/crates/foundation-crypto` byte-for-byte.
 */
export function buildCanonicalGatewayString(input: CanonicalGatewaySignatureInput): string {
  return [
    input.method.toUpperCase(),
    input.pathAndQuery,
    input.bodyHash.toLowerCase(),
    input.timestamp,
    input.nonce,
    input.tenantId,
    input.subject,
    input.permissions
  ].join("\n");
}

export async function hmacSha256Hex(secret: string, message: string): Promise<string> {
  const key = await globalThis.crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await globalThis.crypto.subtle.sign("HMAC", key, encoder.encode(message));
  return bytesToHex(new Uint8Array(sig));
}

export interface SignGatewayHeadersInput {
  method: string;
  pathAndQuery: string;
  bodyHash?: string;
  timestamp?: string;
  nonce?: string;
  requestId?: string;
  traceParent?: string;
  tenantId: string;
  subject: string;
  permissions?: ReadonlyArray<string> | string;
  secret: string;
}

export async function signGatewayHeaders(
  input: SignGatewayHeadersInput
): Promise<Record<string, string>> {
  const timestamp = input.timestamp ?? Math.floor(Date.now() / 1000).toString();
  const nonce = input.nonce ?? generateSecureToken(16);
  const bodyHash = (input.bodyHash ?? EMPTY_SHA256_HEX).toLowerCase();
  const permissions = normalizePermissions(input.permissions);
  const requestId = input.requestId ?? globalThis.crypto.randomUUID();

  const canonical = buildCanonicalGatewayString({
    method: input.method,
    pathAndQuery: input.pathAndQuery,
    bodyHash,
    timestamp,
    nonce,
    tenantId: input.tenantId,
    subject: input.subject,
    permissions
  });
  const signature = await hmacSha256Hex(input.secret, canonical);

  const headers: Record<string, string> = {
    [GW_HEADERS.timestamp]: timestamp,
    [GW_HEADERS.nonce]: nonce,
    [GW_HEADERS.signature]: signature,
    [GW_HEADERS.requestId]: requestId,
    [GW_HEADERS.tenantId]: input.tenantId,
    [GW_HEADERS.subject]: input.subject,
    [GW_HEADERS.permissions]: permissions
  };
  if (input.traceParent) {
    headers[GW_HEADERS.traceParent] = input.traceParent;
  }
  return headers;
}

export interface VerifyGatewayHeadersInput {
  method: string;
  pathAndQuery: string;
  bodyHash?: string;
  headers: Headers | Record<string, string | undefined>;
  secret: string;
  replayWindowSecs?: number;
  nowEpochSecs?: number;
}

export type VerifyGatewayResult =
  | {
      ok: true;
      tenantId: string;
      subject: string;
      permissions: string[];
      timestamp: number;
      nonce: string;
    }
  | { ok: false; reason: string };

function readHeader(
  headers: Headers | Record<string, string | undefined>,
  name: string
): string {
  if (headers instanceof Headers) {
    return headers.get(name)?.trim() ?? "";
  }
  const lower = name.toLowerCase();
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === lower && typeof v === "string") {
      return v.trim();
    }
  }
  return "";
}

export async function verifyGatewayHeaders(
  input: VerifyGatewayHeadersInput
): Promise<VerifyGatewayResult> {
  const timestampRaw = readHeader(input.headers, GW_HEADERS.timestamp);
  const nonce = readHeader(input.headers, GW_HEADERS.nonce);
  const signature = readHeader(input.headers, GW_HEADERS.signature).toLowerCase();
  const tenantId = readHeader(input.headers, GW_HEADERS.tenantId);
  const subject = readHeader(input.headers, GW_HEADERS.subject);
  const permissions = normalizePermissions(readHeader(input.headers, GW_HEADERS.permissions));

  if (!timestampRaw || !nonce || !signature || !tenantId || !subject) {
    return { ok: false, reason: "Missing required gateway signature headers" };
  }
  if (!/^\d+$/.test(timestampRaw)) {
    return { ok: false, reason: "Invalid gateway timestamp format" };
  }

  const timestamp = Number.parseInt(timestampRaw, 10);
  const now = input.nowEpochSecs ?? Math.floor(Date.now() / 1000);
  const replayWindow = input.replayWindowSecs ?? 60;
  if (Math.abs(now - timestamp) > replayWindow) {
    return { ok: false, reason: "Gateway signature timestamp outside replay window" };
  }

  const canonical = buildCanonicalGatewayString({
    method: input.method,
    pathAndQuery: input.pathAndQuery,
    bodyHash: (input.bodyHash ?? EMPTY_SHA256_HEX).toLowerCase(),
    timestamp: timestampRaw,
    nonce,
    tenantId,
    subject,
    permissions
  });
  const expected = await hmacSha256Hex(input.secret, canonical);
  const valid = await timingSafeEqualStrings(signature, expected);
  if (!valid) {
    return { ok: false, reason: "Invalid gateway HMAC signature" };
  }

  return {
    ok: true,
    tenantId,
    subject,
    permissions: permissions ? permissions.split(",") : [],
    timestamp,
    nonce
  };
}

export interface SecurityHeaderOptions {
  enableHsts?: boolean;
  frameAncestors?: string;
}

export function createSecurityHeaders(
  options: SecurityHeaderOptions = {}
): Record<string, string> {
  const frameAncestors = options.frameAncestors ?? "'none'";
  const headers: Record<string, string> = {
    "Content-Security-Policy": `default-src 'self'; frame-ancestors ${frameAncestors}; base-uri 'self'; object-src 'none'`,
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Cross-Origin-Opener-Policy": "same-origin",
    "Cross-Origin-Resource-Policy": "same-origin",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=()"
  };
  if (options.enableHsts !== false) {
    headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains";
  }
  return headers;
}

export interface RedactionResult {
  text: string;
  redacted: boolean;
}

const REDACTION_PATTERNS: ReadonlyArray<{ regex: RegExp; replacement: string }> = [
  {
    regex: /\bBearer\s+[A-Za-z0-9\-._~+/]+=*/gi,
    replacement: "Bearer [REDACTED_TOKEN]"
  },
  {
    regex: /\b(sk|pk|ghp|xoxb|cfut|ak)-[A-Za-z0-9_\-]{16,}\b/gi,
    replacement: "[REDACTED_API_KEY]"
  },
  {
    regex: /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g,
    replacement: "[REDACTED_EMAIL]"
  },
  {
    regex: /\b(?:\d[ -]*?){13,16}\b/g,
    replacement: "[REDACTED_CARD]"
  }
];

export function redactSensitiveText(input: string): RedactionResult {
  let output = input;
  let redacted = false;
  for (const pattern of REDACTION_PATTERNS) {
    const next = output.replace(pattern.regex, () => {
      redacted = true;
      return pattern.replacement;
    });
    output = next;
  }
  return { text: output, redacted };
}

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  resetAtEpochSecs: number;
}

export class FixedWindowRateLimiter {
  readonly #kv: KvPort;
  readonly #limit: number;
  readonly #windowSecs: number;

  constructor(kv: KvPort, limit: number, windowSecs = 60) {
    this.#kv = kv;
    this.#limit = limit;
    this.#windowSecs = windowSecs;
  }

  async check(key: string, nowEpochSecs = Math.floor(Date.now() / 1000)): Promise<RateLimitResult> {
    const bucket = Math.floor(nowEpochSecs / this.#windowSecs);
    const resetAtEpochSecs = (bucket + 1) * this.#windowSecs;
    const storageKey = `rl:${key}:${bucket}`;
    const raw = await this.#kv.get(storageKey);
    const current = raw ? Number.parseInt(raw, 10) : 0;
    const next = Number.isFinite(current) && current >= 0 ? current + 1 : 1;

    await this.#kv.put(storageKey, String(next), {
      expirationTtlSeconds: this.#windowSecs * 2
    });

    const allowed = next <= this.#limit;
    return {
      allowed,
      remaining: Math.max(0, this.#limit - next),
      resetAtEpochSecs
    };
  }
}
