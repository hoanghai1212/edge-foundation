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
import { redactSensitiveText } from "@edge-foundation/security";

export interface CloudflareAiBinding {
  run(
    model: string,
    input: { messages: Array<{ role: string; content: string }>; max_tokens?: number; temperature?: number }
  ): Promise<{ response?: string } | string>;
}

export interface CloudflareGatewayBindings {
  KV?: KVNamespace;
  BUCKET?: R2Bucket;
  EVENTS_QUEUE?: Queue<EventEnvelope<unknown>>;
  AI?: CloudflareAiBinding;
  DOMAIN_API_URL: string;
  GATEWAY_HMAC_SECRET: string;
  GATEWAY_REPLAY_WINDOW_SECS?: string;
  RATE_LIMIT_MAX_PER_MINUTE?: string;
  CB_FAILURE_THRESHOLD?: string;
  CB_COOLDOWN_MS?: string;
  CORS_ALLOWED_ORIGINS?: string;
  AI_MODEL?: string;
}

export class CfKvAdapter implements KvPort {
  readonly #ns: KVNamespace;

  constructor(ns: KVNamespace) {
    this.#ns = ns;
  }

  async get(key: string): Promise<string | null> {
    return this.#ns.get(key, "text");
  }

  async put(key: string, value: string, options?: KvPutOptions): Promise<void> {
    if (options?.expirationTtlSeconds !== undefined) {
      // Cloudflare KV enforces a minimum TTL of 60 seconds.
      const ttl = Math.max(60, Math.floor(options.expirationTtlSeconds));
      await this.#ns.put(key, value, { expirationTtl: ttl });
      return;
    }
    await this.#ns.put(key, value);
  }

  async delete(key: string): Promise<void> {
    await this.#ns.delete(key);
  }
}

export class CfR2Adapter implements BlobPort {
  readonly #bucket: R2Bucket;

  constructor(bucket: R2Bucket) {
    this.#bucket = bucket;
  }

  async get(key: string): Promise<BlobObject | null> {
    const obj = await this.#bucket.get(key);
    if (!obj) {
      return null;
    }
    return {
      key: obj.key,
      body: obj.body,
      contentType: obj.httpMetadata?.contentType ?? "application/octet-stream",
      size: obj.size,
      metadata: obj.customMetadata
    };
  }

  async put(
    key: string,
    body: ReadableStream<Uint8Array> | Uint8Array | ArrayBuffer | string,
    options?: BlobPutOptions
  ): Promise<void> {
    await this.#bucket.put(key, body, {
      httpMetadata: options?.contentType ? { contentType: options.contentType } : undefined,
      customMetadata: options?.metadata
    });
  }

  async delete(key: string): Promise<void> {
    await this.#bucket.delete(key);
  }

  async head(key: string): Promise<BlobHead | null> {
    const obj = await this.#bucket.head(key);
    if (!obj) {
      return null;
    }
    return {
      key: obj.key,
      contentType: obj.httpMetadata?.contentType ?? "application/octet-stream",
      size: obj.size,
      metadata: obj.customMetadata
    };
  }
}

export class CfQueueEventBus implements EventBusPort {
  readonly #queue: Queue<EventEnvelope<unknown>>;

  constructor(queue: Queue<EventEnvelope<unknown>>) {
    this.#queue = queue;
  }

  async publish<TPayload>(event: EventEnvelope<TPayload>): Promise<void> {
    // Always use JSON contentType for dashboard visibility and pull-consumer parity.
    await this.#queue.send(event, { contentType: "json" });
  }

  async publishBatch<TPayload>(events: ReadonlyArray<EventEnvelope<TPayload>>): Promise<void> {
    if (events.length === 0) return;
    await this.#queue.sendBatch(
      events.map((body) => ({ body, contentType: "json" as const }))
    );
  }
}

export class CfAiAdapter implements AiPort {
  readonly #binding: CloudflareAiBinding;
  readonly #model: string;
  readonly #registry: AiUseCaseRegistry;

  constructor(
    binding: CloudflareAiBinding,
    model = "@cf/meta/llama-3.1-8b-instruct",
    registry = new AiUseCaseRegistry(DEFAULT_AI_USE_CASES)
  ) {
    this.#binding = binding;
    this.#model = model;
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
    const promptResult = useCase.redactPii
      ? redactSensitiveText(request.prompt)
      : { text: request.prompt, redacted: false };
    const systemResult =
      request.systemPrompt && useCase.redactPii
        ? redactSensitiveText(request.systemPrompt)
        : { text: request.systemPrompt ?? "", redacted: false };

    const messages: Array<{ role: string; content: string }> = [];
    if (systemResult.text) {
      messages.push({ role: "system", content: systemResult.text });
    }
    messages.push({ role: "user", content: promptResult.text });

    const maxTokens = Math.min(request.maxTokens ?? useCase.maxTokens, useCase.maxTokens);
    const result = await this.#binding.run(this.#model, {
      messages,
      max_tokens: maxTokens,
      ...(request.temperature !== undefined ? { temperature: request.temperature } : {})
    });

    const content = typeof result === "string" ? result : (result.response ?? "");
    return {
      useCaseId: useCase.id,
      provider: "cloudflare-workers-ai",
      model: this.#model,
      content,
      redacted: promptResult.redacted || systemResult.redacted,
      latencyMs: Date.now() - start
    };
  }
}

export class HttpDomainUpstream implements DomainUpstreamPort {
  readonly #baseUrl: string;
  readonly #fetcher: typeof fetch;

  constructor(baseUrl: string, fetcher: typeof fetch = globalThis.fetch.bind(globalThis)) {
    this.#baseUrl = baseUrl.replace(/\/+$/, "");
    this.#fetcher = fetcher;
  }

  async forward(request: Request, targetPath: string): Promise<Response> {
    const normalizedPath = targetPath.startsWith("/") ? targetPath : `/${targetPath}`;
    const targetUrl = `${this.#baseUrl}${normalizedPath}`;
    const init: RequestInit = {
      method: request.method,
      headers: request.headers,
      redirect: "manual"
    };
    if (request.method !== "GET" && request.method !== "HEAD") {
      init.body = request.body;
    }
    return this.#fetcher(targetUrl, init);
  }
}

class NoopKvAdapter implements KvPort {
  async get(): Promise<null> {
    return null;
  }
  async put(): Promise<void> {}
  async delete(): Promise<void> {}
}

class UnconfiguredBlobAdapter implements BlobPort {
  async get(): Promise<null> {
    return null;
  }
  async put(): Promise<void> {
    throw new Error("R2 bucket binding is not configured");
  }
  async delete(): Promise<void> {}
  async head(): Promise<null> {
    return null;
  }
}

class NoopEventBus implements EventBusPort {
  async publish(): Promise<void> {}
  async publishBatch(): Promise<void> {}
}

class UnconfiguredAiAdapter implements AiPort {
  readonly #registry = new AiUseCaseRegistry(DEFAULT_AI_USE_CASES);
  registerUseCase(descriptor: AiUseCaseDescriptor): void {
    this.#registry.register(descriptor);
  }
  listUseCases(): ReadonlyArray<AiUseCaseDescriptor> {
    return this.#registry.list();
  }
  getUseCase(id: string): AiUseCaseDescriptor | undefined {
    return this.#registry.get(id);
  }
  async complete(): Promise<AiCompletionResponse> {
    throw new Error("Workers AI binding is not configured");
  }
}

export function createCloudflarePorts(
  env: CloudflareGatewayBindings,
  ctx: Pick<ExecutionContext, "waitUntil">
): RuntimePorts {
  const logger = createJsonLogger("edge-gateway:cf");
  const parsePositiveInt = (raw: string | undefined, fallback: number): number => {
    const parsed = raw ? Number.parseInt(raw, 10) : Number.NaN;
    return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
  };

  return {
    kv: env.KV ? new CfKvAdapter(env.KV) : new NoopKvAdapter(),
    blob: env.BUCKET ? new CfR2Adapter(env.BUCKET) : new UnconfiguredBlobAdapter(),
    events: env.EVENTS_QUEUE ? new CfQueueEventBus(env.EVENTS_QUEUE) : new NoopEventBus(),
    ai: env.AI
      ? new CfAiAdapter(env.AI, env.AI_MODEL || "@cf/meta/llama-3.1-8b-instruct")
      : new UnconfiguredAiAdapter(),
    upstream: new HttpDomainUpstream(env.DOMAIN_API_URL),
    logger,
    runtime: {
      provider: "cloudflare",
      // Never destructure ctx — keep `this` bound inside Workers runtime.
      waitUntil: (promise) => ctx.waitUntil(promise)
    },
    config: {
      hmacSecret: env.GATEWAY_HMAC_SECRET,
      replayWindowSecs: parsePositiveInt(env.GATEWAY_REPLAY_WINDOW_SECS, 60),
      rateLimitMaxPerMinute: parsePositiveInt(env.RATE_LIMIT_MAX_PER_MINUTE, 120),
      circuitBreakerThreshold: parsePositiveInt(env.CB_FAILURE_THRESHOLD, 5),
      circuitBreakerCooldownMs: parsePositiveInt(env.CB_COOLDOWN_MS, 15000),
      allowedOrigins: (env.CORS_ALLOWED_ORIGINS ?? "")
        .split(",")
        .map((s) => s.trim())
        .filter((s) => s.length > 0)
    }
  };
}
