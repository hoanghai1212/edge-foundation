import net from "node:net";
import {
  AiUseCaseRegistry,
  DEFAULT_AI_USE_CASES,
  createJsonLogger,
  type AiCompletionRequest,
  type AiCompletionResponse,
  type AiPort,
  type AiUseCaseDescriptor,
  type BlobHead,
  type BlobObject,
  type BlobPort,
  type BlobPutOptions,
  type DomainUpstreamPort,
  type EventBusPort,
  type EventEnvelope,
  type KvPort,
  type KvPutOptions,
  type RuntimePorts
} from "@edge-foundation/platform-ports";
import { hmacSha256Hex, redactSensitiveText, sha256Hex } from "@edge-foundation/security";

export class InMemoryKvAdapter implements KvPort {
  readonly #store = new Map<string, { value: string; expiresAt?: number }>();

  async get(key: string): Promise<string | null> {
    const entry = this.#store.get(key);
    if (!entry) return null;
    if (entry.expiresAt !== undefined && Date.now() >= entry.expiresAt) {
      this.#store.delete(key);
      return null;
    }
    return entry.value;
  }

  async put(key: string, value: string, options?: KvPutOptions): Promise<void> {
    const expiresAt =
      options?.expirationTtlSeconds !== undefined
        ? Date.now() + options.expirationTtlSeconds * 1000
        : undefined;
    this.#store.set(key, { value, expiresAt });
  }

  async delete(key: string): Promise<void> {
    this.#store.delete(key);
  }
}

export interface RedisConnectionOptions {
  host: string;
  port: number;
  username?: string;
  password?: string;
  timeoutMs?: number;
}

function encodeRespCommand(args: ReadonlyArray<string>): string {
  let out = `*${args.length}\r\n`;
  for (const arg of args) {
    const len = Buffer.byteLength(arg, "utf8");
    out += `$${len}\r\n${arg}\r\n`;
  }
  return out;
}

/**
 * Minimal dependency-free RESP2 client for Valkey/Redis ACL.
 * Supports GET, SET (with EX), and DEL without pulling heavyweight SDKs.
 */
export class RedisTcpKvAdapter implements KvPort {
  readonly #opts: RedisConnectionOptions;

  constructor(opts: RedisConnectionOptions) {
    this.#opts = opts;
  }

  async #exec(args: ReadonlyArray<string>): Promise<string | null> {
    const timeoutMs = this.#opts.timeoutMs ?? 3000;
    return new Promise((resolve, reject) => {
      const socket = net.createConnection({ host: this.#opts.host, port: this.#opts.port });
      let buffer = "";
      let stage: "auth" | "cmd" = this.#opts.password ? "auth" : "cmd";
      let settled = false;

      const finish = (err?: Error, value?: string | null): void => {
        if (settled) return;
        settled = true;
        socket.destroy();
        if (err) reject(err);
        else resolve(value ?? null);
      };

      socket.setTimeout(timeoutMs, () => finish(new Error("Valkey/Redis request timed out")));
      socket.on("error", (err) => finish(err));

      socket.on("connect", () => {
        if (stage === "auth") {
          const authArgs = this.#opts.username
            ? ["AUTH", this.#opts.username, this.#opts.password ?? ""]
            : ["AUTH", this.#opts.password ?? ""];
          socket.write(encodeRespCommand(authArgs));
        } else {
          socket.write(encodeRespCommand(args));
        }
      });

      socket.on("data", (chunk) => {
        buffer += chunk.toString("utf8");
        const firstLineEnd = buffer.indexOf("\r\n");
        if (firstLineEnd === -1) return;

        const firstLine = buffer.slice(0, firstLineEnd);
        if (firstLine.startsWith("-")) {
          finish(new Error(`Valkey/Redis error: ${firstLine.slice(1)}`));
          return;
        }

        if (stage === "auth") {
          buffer = buffer.slice(firstLineEnd + 2);
          stage = "cmd";
          socket.write(encodeRespCommand(args));
          return;
        }

        if (firstLine.startsWith("+") || firstLine.startsWith(":")) {
          finish(undefined, firstLine.slice(1));
          return;
        }
        if (firstLine.startsWith("$")) {
          const len = Number.parseInt(firstLine.slice(1), 10);
          if (len === -1) {
            finish(undefined, null);
            return;
          }
          const bodyStart = firstLineEnd + 2;
          if (Buffer.byteLength(buffer.slice(bodyStart), "utf8") >= len + 2) {
            const payloadBuf = Buffer.from(buffer.slice(bodyStart), "utf8").subarray(0, len);
            finish(undefined, payloadBuf.toString("utf8"));
          }
          return;
        }
        finish(new Error(`Unsupported RESP reply: ${firstLine}`));
      });
    });
  }

  async get(key: string): Promise<string | null> {
    return this.#exec(["GET", key]);
  }

  async put(key: string, value: string, options?: KvPutOptions): Promise<void> {
    if (options?.expirationTtlSeconds !== undefined) {
      await this.#exec(["SET", key, value, "EX", String(Math.max(1, Math.floor(options.expirationTtlSeconds)))]);
      return;
    }
    await this.#exec(["SET", key, value]);
  }

  async delete(key: string): Promise<void> {
    await this.#exec(["DEL", key]);
  }
}

async function bodyToBytes(
  body: ReadableStream<Uint8Array> | Uint8Array | ArrayBuffer | string
): Promise<Uint8Array> {
  if (typeof body === "string") {
    return new TextEncoder().encode(body);
  }
  if (body instanceof Uint8Array) {
    return body;
  }
  if (body instanceof ArrayBuffer) {
    return new Uint8Array(body);
  }
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    total += value.byteLength;
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return merged;
}

export class InMemoryBlobAdapter implements BlobPort {
  readonly #store = new Map<
    string,
    { bytes: Uint8Array; contentType: string; metadata?: Record<string, string> }
  >();

  async get(key: string): Promise<BlobObject | null> {
    const item = this.#store.get(key);
    if (!item) return null;
    const copy = item.bytes.slice();
    return {
      key,
      body: new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(copy);
          controller.close();
        }
      }),
      contentType: item.contentType,
      size: copy.byteLength,
      metadata: item.metadata
    };
  }

  async put(
    key: string,
    body: ReadableStream<Uint8Array> | Uint8Array | ArrayBuffer | string,
    options?: BlobPutOptions
  ): Promise<void> {
    const bytes = await bodyToBytes(body);
    this.#store.set(key, {
      bytes,
      contentType: options?.contentType ?? "application/octet-stream",
      metadata: options?.metadata
    });
  }

  async delete(key: string): Promise<void> {
    this.#store.delete(key);
  }

  async head(key: string): Promise<BlobHead | null> {
    const item = this.#store.get(key);
    if (!item) return null;
    return {
      key,
      contentType: item.contentType,
      size: item.bytes.byteLength,
      metadata: item.metadata
    };
  }
}

export interface S3CompatibleOptions {
  endpoint: string;
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  forcePathStyle?: boolean;
  fetcher?: typeof fetch;
}

async function hmacRaw(key: Uint8Array | string, data: string): Promise<Uint8Array> {
  const raw = typeof key === "string" ? new TextEncoder().encode(key) : key;
  const keyBytes = new Uint8Array(raw.byteLength);
  keyBytes.set(raw);
  const cryptoKey = await globalThis.crypto.subtle.importKey(
    "raw",
    keyBytes,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await globalThis.crypto.subtle.sign("HMAC", cryptoKey, new TextEncoder().encode(data));
  return new Uint8Array(sig);
}

export async function signAwsSigV4Headers(input: {
  method: string;
  url: URL;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  payloadHash: string;
  contentType?: string;
  now?: Date;
}): Promise<Record<string, string>> {
  const now = input.now ?? new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, "");
  const dateStamp = amzDate.slice(0, 8);
  const host = input.url.host;

  const headerMap: Array<[string, string]> = [
    ["host", host],
    ["x-amz-content-sha256", input.payloadHash],
    ["x-amz-date", amzDate]
  ];
  if (input.contentType) {
    headerMap.push(["content-type", input.contentType]);
  }
  headerMap.sort(([a], [b]) => a.localeCompare(b));

  const canonicalHeaders = headerMap.map(([k, v]) => `${k}:${v.trim()}\n`).join("");
  const signedHeaders = headerMap.map(([k]) => k).join(";");
  const canonicalQuery = [...input.url.searchParams.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
    .join("&");

  const canonicalRequest = [
    input.method.toUpperCase(),
    input.url.pathname,
    canonicalQuery,
    canonicalHeaders,
    signedHeaders,
    input.payloadHash
  ].join("\n");

  const scope = `${dateStamp}/${input.region}/s3/aws4_request`;
  const stringToSign = [
    "AWS4-HMAC-SHA256",
    amzDate,
    scope,
    await sha256Hex(canonicalRequest)
  ].join("\n");

  const kDate = await hmacRaw(`AWS4${input.secretAccessKey}`, dateStamp);
  const kRegion = await hmacRaw(kDate, input.region);
  const kService = await hmacRaw(kRegion, "s3");
  const kSigning = await hmacRaw(kService, "aws4_request");
  const sigHex = await hmacSha256HexFromKey(kSigning, stringToSign);

  const out: Record<string, string> = {
    "x-amz-date": amzDate,
    "x-amz-content-sha256": input.payloadHash,
    Authorization: `AWS4-HMAC-SHA256 Credential=${input.accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${sigHex}`
  };
  if (input.contentType) {
    out["content-type"] = input.contentType;
  }
  return out;
}

async function hmacSha256HexFromKey(keyBytes: Uint8Array, message: string): Promise<string> {
  const sig = await hmacRaw(keyBytes, message);
  let hex = "";
  for (let i = 0; i < sig.length; i += 1) {
    hex += (sig[i] ?? 0).toString(16).padStart(2, "0");
  }
  return hex;
}

/**
 * Dependency-free S3-compatible BlobPort adapter using Web Crypto AWS SigV4.
 * Works with RustFS, MinIO, AWS S3, or Cloudflare R2's S3-compatible API.
 */
export class S3CompatibleBlobAdapter implements BlobPort {
  readonly #opts: S3CompatibleOptions;
  readonly #fetcher: typeof fetch;

  constructor(opts: S3CompatibleOptions) {
    this.#opts = opts;
    this.#fetcher = opts.fetcher ?? globalThis.fetch.bind(globalThis);
  }

  #buildUrl(key: string): URL {
    const cleanKey = key.replace(/^\/+/, "");
    const base = this.#opts.endpoint.replace(/\/+$/, "");
    if (this.#opts.forcePathStyle !== false) {
      return new URL(`${base}/${this.#opts.bucket}/${cleanKey}`);
    }
    const parsed = new URL(base);
    parsed.hostname = `${this.#opts.bucket}.${parsed.hostname}`;
    parsed.pathname = `/${cleanKey}`;
    return parsed;
  }

  async get(key: string): Promise<BlobObject | null> {
    const url = this.#buildUrl(key);
    const headers = await signAwsSigV4Headers({
      method: "GET",
      url,
      region: this.#opts.region,
      accessKeyId: this.#opts.accessKeyId,
      secretAccessKey: this.#opts.secretAccessKey,
      payloadHash: "UNSIGNED-PAYLOAD"
    });
    const res = await this.#fetcher(url.toString(), { method: "GET", headers });
    if (res.status === 404) return null;
    if (!res.ok || !res.body) {
      throw new Error(`S3 GET failed with HTTP ${res.status}`);
    }
    const sizeHeader = res.headers.get("content-length");
    return {
      key,
      body: res.body,
      contentType: res.headers.get("content-type") ?? "application/octet-stream",
      size: sizeHeader ? Number.parseInt(sizeHeader, 10) : undefined
    };
  }

  async put(
    key: string,
    body: ReadableStream<Uint8Array> | Uint8Array | ArrayBuffer | string,
    options?: BlobPutOptions
  ): Promise<void> {
    const url = this.#buildUrl(key);
    const bytes = await bodyToBytes(body);
    const payloadHash = await sha256Hex(bytes);
    const headers = await signAwsSigV4Headers({
      method: "PUT",
      url,
      region: this.#opts.region,
      accessKeyId: this.#opts.accessKeyId,
      secretAccessKey: this.#opts.secretAccessKey,
      payloadHash,
      contentType: options?.contentType ?? "application/octet-stream"
    });
    const ownedBody = new Uint8Array(bytes.byteLength);
    ownedBody.set(bytes);
    const res = await this.#fetcher(url.toString(), {
      method: "PUT",
      headers,
      body: ownedBody
    });
    if (!res.ok) {
      throw new Error(`S3 PUT failed with HTTP ${res.status}`);
    }
  }

  async delete(key: string): Promise<void> {
    const url = this.#buildUrl(key);
    const headers = await signAwsSigV4Headers({
      method: "DELETE",
      url,
      region: this.#opts.region,
      accessKeyId: this.#opts.accessKeyId,
      secretAccessKey: this.#opts.secretAccessKey,
      payloadHash: "UNSIGNED-PAYLOAD"
    });
    const res = await this.#fetcher(url.toString(), { method: "DELETE", headers });
    if (!res.ok && res.status !== 404) {
      throw new Error(`S3 DELETE failed with HTTP ${res.status}`);
    }
  }

  async head(key: string): Promise<BlobHead | null> {
    const url = this.#buildUrl(key);
    const headers = await signAwsSigV4Headers({
      method: "HEAD",
      url,
      region: this.#opts.region,
      accessKeyId: this.#opts.accessKeyId,
      secretAccessKey: this.#opts.secretAccessKey,
      payloadHash: "UNSIGNED-PAYLOAD"
    });
    const res = await this.#fetcher(url.toString(), { method: "HEAD", headers });
    if (res.status === 404) return null;
    if (!res.ok) {
      throw new Error(`S3 HEAD failed with HTTP ${res.status}`);
    }
    const len = Number.parseInt(res.headers.get("content-length") ?? "0", 10);
    return {
      key,
      contentType: res.headers.get("content-type") ?? "application/octet-stream",
      size: Number.isFinite(len) ? len : 0
    };
  }
}

export class InMemoryEventBus implements EventBusPort {
  readonly events: Array<EventEnvelope<unknown>> = [];

  async publish<TPayload>(event: EventEnvelope<TPayload>): Promise<void> {
    this.events.push(event);
  }

  async publishBatch<TPayload>(events: ReadonlyArray<EventEnvelope<TPayload>>): Promise<void> {
    for (const ev of events) {
      this.events.push(ev);
    }
  }
}

export class WebhookEventBus implements EventBusPort {
  readonly #url: string;
  readonly #token?: string;
  readonly #fetcher: typeof fetch;

  constructor(url: string, token?: string, fetcher: typeof fetch = globalThis.fetch.bind(globalThis)) {
    this.#url = url;
    this.#token = token;
    this.#fetcher = fetcher;
  }

  async publish<TPayload>(event: EventEnvelope<TPayload>): Promise<void> {
    await this.publishBatch([event]);
  }

  async publishBatch<TPayload>(events: ReadonlyArray<EventEnvelope<TPayload>>): Promise<void> {
    if (events.length === 0) return;
    const headers: Record<string, string> = { "content-type": "application/json" };
    if (this.#token) {
      headers.authorization = `Bearer ${this.#token}`;
    }
    const res = await this.#fetcher(this.#url, {
      method: "POST",
      headers,
      body: JSON.stringify({ events })
    });
    if (!res.ok) {
      throw new Error(`Event webhook rejected batch with HTTP ${res.status}`);
    }
  }
}

export class MockAiAdapter implements AiPort {
  readonly #registry: AiUseCaseRegistry;

  constructor(registry = new AiUseCaseRegistry(DEFAULT_AI_USE_CASES)) {
    this.#registry = registry;
  }

  registerUseCase(descriptor: AiUseCaseDescriptor): void {
    this.#registry.register(descriptor);
  }

  listUseCases(): ReadonlyArray<AiUseCaseDescriptor> {
    return this.#registry.list();
  }

  getUseCase(id: string): AiUseCaseDescriptor | undefined {
    return this.#registry.get(id);
  }

  async complete(request: AiCompletionRequest): Promise<AiCompletionResponse> {
    const useCase = this.#registry.get(request.useCaseId);
    if (!useCase) {
      throw new Error(`Unknown AI use case: ${request.useCaseId}`);
    }
    const start = Date.now();
    const cleaned = useCase.redactPii
      ? redactSensitiveText(request.prompt)
      : { text: request.prompt, redacted: false };
    return {
      useCaseId: useCase.id,
      provider: "node-mock-ai",
      model: "mock-local",
      content: `[mock:${useCase.id}] ${cleaned.text.slice(0, 160)}`,
      redacted: cleaned.redacted,
      latencyMs: Date.now() - start
    };
  }
}

export interface OpenAiCompatibleOptions {
  baseUrl: string;
  model: string;
  apiKey?: string;
  fetcher?: typeof fetch;
  registry?: AiUseCaseRegistry;
}

/**
 * Works with OpenAI, Ollama (/v1), LiteLLM, vLLM, or Cloudflare AI Gateway REST compat.
 */
export class OpenAiCompatibleAiAdapter implements AiPort {
  readonly #opts: OpenAiCompatibleOptions;
  readonly #fetcher: typeof fetch;
  readonly #registry: AiUseCaseRegistry;

  constructor(opts: OpenAiCompatibleOptions) {
    this.#opts = opts;
    this.#fetcher = opts.fetcher ?? globalThis.fetch.bind(globalThis);
    this.#registry = opts.registry ?? new AiUseCaseRegistry(DEFAULT_AI_USE_CASES);
  }

  registerUseCase(descriptor: AiUseCaseDescriptor): void {
    this.#registry.register(descriptor);
  }

  listUseCases(): ReadonlyArray<AiUseCaseDescriptor> {
    return this.#registry.list();
  }

  getUseCase(id: string): AiUseCaseDescriptor | undefined {
    return this.#registry.get(id);
  }

  async complete(request: AiCompletionRequest): Promise<AiCompletionResponse> {
    const useCase = this.#registry.get(request.useCaseId);
    if (!useCase) {
      throw new Error(`Unknown AI use case: ${request.useCaseId}`);
    }
    const start = Date.now();
    const promptRes = useCase.redactPii
      ? redactSensitiveText(request.prompt)
      : { text: request.prompt, redacted: false };
    const sysRes =
      request.systemPrompt && useCase.redactPii
        ? redactSensitiveText(request.systemPrompt)
        : { text: request.systemPrompt ?? "", redacted: false };

    const messages: Array<{ role: string; content: string }> = [];
    if (sysRes.text) {
      messages.push({ role: "system", content: sysRes.text });
    }
    messages.push({ role: "user", content: promptRes.text });

    const headers: Record<string, string> = { "content-type": "application/json" };
    if (this.#opts.apiKey) {
      headers.authorization = `Bearer ${this.#opts.apiKey}`;
    }

    const endpoint = `${this.#opts.baseUrl.replace(/\/+$/, "")}/chat/completions`;
    const res = await this.#fetcher(endpoint, {
      method: "POST",
      headers,
      body: JSON.stringify({
        model: this.#opts.model,
        messages,
        max_tokens: Math.min(request.maxTokens ?? useCase.maxTokens, useCase.maxTokens),
        ...(request.temperature !== undefined ? { temperature: request.temperature } : {})
      })
    });
    if (!res.ok) {
      throw new Error(`AI provider returned HTTP ${res.status}`);
    }
    const json = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const content = json.choices?.[0]?.message?.content ?? "";
    return {
      useCaseId: useCase.id,
      provider: "openai-compatible",
      model: this.#opts.model,
      content,
      redacted: promptRes.redacted || sysRes.redacted,
      latencyMs: Date.now() - start
    };
  }
}

export class NodeHttpDomainUpstream implements DomainUpstreamPort {
  readonly #baseUrl: string;
  readonly #fetcher: typeof fetch;

  constructor(baseUrl: string, fetcher: typeof fetch = globalThis.fetch.bind(globalThis)) {
    this.#baseUrl = baseUrl.replace(/\/+$/, "");
    this.#fetcher = fetcher;
  }

  async forward(request: Request, targetPath: string): Promise<Response> {
    const normalizedPath = targetPath.startsWith("/") ? targetPath : `/${targetPath}`;
    const targetUrl = `${this.#baseUrl}${normalizedPath}`;
    const init: RequestInit & { duplex?: "half" } = {
      method: request.method,
      headers: request.headers,
      redirect: "manual"
    };
    if (request.method !== "GET" && request.method !== "HEAD") {
      init.body = request.body;
      init.duplex = "half";
    }
    return this.#fetcher(targetUrl, init);
  }
}

export interface NodeEnvMap {
  [key: string]: string | undefined;
}

export function createNodePorts(env: NodeEnvMap): RuntimePorts {
  const logger = createJsonLogger("edge-gateway:node");
  const parsePositiveInt = (raw: string | undefined, fallback: number): number => {
    const parsed = raw ? Number.parseInt(raw, 10) : Number.NaN;
    return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
  };

  const kv: KvPort = env.VALKEY_HOST
    ? new RedisTcpKvAdapter({
        host: env.VALKEY_HOST,
        port: parsePositiveInt(env.VALKEY_PORT, 6379),
        username: env.VALKEY_USERNAME || undefined,
        password: env.VALKEY_PASSWORD || undefined
      })
    : new InMemoryKvAdapter();

  const blob: BlobPort =
    env.S3_ENDPOINT && env.S3_BUCKET && env.S3_ACCESS_KEY_ID && env.S3_SECRET_ACCESS_KEY
      ? new S3CompatibleBlobAdapter({
          endpoint: env.S3_ENDPOINT,
          region: env.S3_REGION || "us-east-1",
          bucket: env.S3_BUCKET,
          accessKeyId: env.S3_ACCESS_KEY_ID,
          secretAccessKey: env.S3_SECRET_ACCESS_KEY,
          forcePathStyle: env.S3_FORCE_PATH_STYLE !== "false"
        })
      : new InMemoryBlobAdapter();

  const events: EventBusPort = env.EVENT_WEBHOOK_URL
    ? new WebhookEventBus(env.EVENT_WEBHOOK_URL, env.EVENT_WEBHOOK_TOKEN || undefined)
    : new InMemoryEventBus();

  const ai: AiPort =
    env.AI_PROVIDER === "openai-compatible" && env.AI_BASE_URL && env.AI_MODEL
      ? new OpenAiCompatibleAiAdapter({
          baseUrl: env.AI_BASE_URL,
          model: env.AI_MODEL,
          apiKey: env.AI_API_KEY || undefined
        })
      : new MockAiAdapter();

  return {
    kv,
    blob,
    events,
    ai,
    upstream: new NodeHttpDomainUpstream(env.DOMAIN_API_URL || "http://127.0.0.1:8080"),
    logger,
    runtime: {
      provider: "node",
      waitUntil: (promise) => {
        promise.catch((err: unknown) => {
          logger.error("background task failed", {
            error: err instanceof Error ? err.message : String(err)
          });
        });
      }
    },
    config: {
      hmacSecret: env.GATEWAY_HMAC_SECRET ?? "",
      replayWindowSecs: parsePositiveInt(env.GATEWAY_REPLAY_WINDOW_SECS, 60),
      rateLimitMaxPerMinute: parsePositiveInt(env.RATE_LIMIT_MAX_PER_MINUTE, 120),
      circuitBreakerThreshold: parsePositiveInt(env.CB_FAILURE_THRESHOLD, 5),
      circuitBreakerCooldownMs: parsePositiveInt(env.CB_COOLDOWN_MS, 15000),
      allowedOrigins: (env.DOMAIN_CORS_ALLOWED_ORIGINS ?? env.CORS_ALLOWED_ORIGINS ?? "")
        .split(",")
        .map((s) => s.trim())
        .filter((s) => s.length > 0)
    }
  };
}
