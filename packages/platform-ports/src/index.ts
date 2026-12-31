export type RuntimeProvider = "cloudflare" | "node";

export interface KvPutOptions {
  expirationTtlSeconds?: number;
}

export interface KvPort {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, options?: KvPutOptions): Promise<void>;
  delete(key: string): Promise<void>;
}

export interface BlobPutOptions {
  contentType?: string;
  metadata?: Record<string, string>;
}

export interface BlobObject {
  key: string;
  body: ReadableStream<Uint8Array>;
  contentType: string;
  size?: number;
  metadata?: Record<string, string>;
}

export interface BlobHead {
  key: string;
  contentType: string;
  size: number;
  metadata?: Record<string, string>;
}

export interface BlobPort {
  get(key: string): Promise<BlobObject | null>;
  put(
    key: string,
    body: ReadableStream<Uint8Array> | Uint8Array | ArrayBuffer | string,
    options?: BlobPutOptions
  ): Promise<void>;
  delete(key: string): Promise<void>;
  head(key: string): Promise<BlobHead | null>;
}

export interface EventEnvelope<TPayload = unknown> {
  id: string;
  type: string;
  version: number;
  occurredAt: string;
  tenantId?: string;
  traceId?: string;
  payload: TPayload;
}

export interface EventBusPort {
  publish<TPayload>(event: EventEnvelope<TPayload>): Promise<void>;
  publishBatch<TPayload>(events: ReadonlyArray<EventEnvelope<TPayload>>): Promise<void>;
}

export interface AiUseCaseDescriptor {
  id: string;
  module: string;
  description: string;
  maxTokens: number;
  redactPii: boolean;
}

export interface AiCompletionRequest {
  useCaseId: string;
  prompt: string;
  systemPrompt?: string;
  maxTokens?: number;
  temperature?: number;
  tenantId?: string;
  traceId?: string;
}

export interface AiCompletionResponse {
  useCaseId: string;
  provider: string;
  model: string;
  content: string;
  redacted: boolean;
  latencyMs: number;
}

export interface AiPort {
  complete(request: AiCompletionRequest): Promise<AiCompletionResponse>;
  registerUseCase(descriptor: AiUseCaseDescriptor): void;
  listUseCases(): ReadonlyArray<AiUseCaseDescriptor>;
  getUseCase(id: string): AiUseCaseDescriptor | undefined;
}

export interface DomainUpstreamPort {
  forward(request: Request, targetPath: string): Promise<Response>;
}

export interface LoggerPort {
  info(message: string, meta?: Record<string, unknown>): void;
  warn(message: string, meta?: Record<string, unknown>): void;
  error(message: string, meta?: Record<string, unknown>): void;
}

export interface ExecutionRuntime {
  readonly provider: RuntimeProvider;
  waitUntil(promise: Promise<unknown>): void;
}

export interface GatewayConfig {
  readonly hmacSecret: string;
  readonly replayWindowSecs: number;
  readonly rateLimitMaxPerMinute: number;
  readonly circuitBreakerThreshold: number;
  readonly circuitBreakerCooldownMs: number;
  readonly allowedOrigins: ReadonlyArray<string>;
}

export interface RuntimePorts {
  readonly kv: KvPort;
  readonly blob: BlobPort;
  readonly events: EventBusPort;
  readonly ai: AiPort;
  readonly upstream: DomainUpstreamPort;
  readonly logger: LoggerPort;
  readonly runtime: ExecutionRuntime;
  readonly config: GatewayConfig;
}

/**
 * Registry shared by all AI adapters so domain modules declare use cases
 * explicitly and the gateway validates every completion request against it.
 */
export class AiUseCaseRegistry {
  readonly #items = new Map<string, AiUseCaseDescriptor>();

  constructor(initial: ReadonlyArray<AiUseCaseDescriptor> = []) {
    for (const item of initial) {
      this.register(item);
    }
  }

  register(descriptor: AiUseCaseDescriptor): void {
    const id = descriptor.id.trim();
    if (!id) {
      throw new Error("AI use case id must not be empty");
    }
    if (descriptor.maxTokens <= 0) {
      throw new Error(`AI use case "${id}" maxTokens must be > 0`);
    }
    this.#items.set(id, { ...descriptor, id });
  }

  get(id: string): AiUseCaseDescriptor | undefined {
    return this.#items.get(id);
  }

  list(): ReadonlyArray<AiUseCaseDescriptor> {
    return [...this.#items.values()].sort((a, b) => a.id.localeCompare(b.id));
  }
}

export const DEFAULT_AI_USE_CASES: ReadonlyArray<AiUseCaseDescriptor> = [
  {
    id: "core.summarize",
    module: "core",
    description: "Summarize internal notes or ticket threads safely",
    maxTokens: 512,
    redactPii: true
  },
  {
    id: "items.classify",
    module: "items",
    description: "Classify domain item records into structured categories",
    maxTokens: 256,
    redactPii: true
  }
];

export function createEventEnvelope<TPayload>(input: {
  type: string;
  payload: TPayload;
  version?: number;
  tenantId?: string;
  traceId?: string;
  id?: string;
  occurredAt?: string;
}): EventEnvelope<TPayload> {
  return {
    id: input.id ?? globalThis.crypto.randomUUID(),
    type: input.type,
    version: input.version ?? 1,
    occurredAt: input.occurredAt ?? new Date().toISOString(),
    ...(input.tenantId ? { tenantId: input.tenantId } : {}),
    ...(input.traceId ? { traceId: input.traceId } : {}),
    payload: input.payload
  };
}

export function createJsonLogger(service: string): LoggerPort {
  const emit = (
    level: "info" | "warn" | "error",
    message: string,
    meta?: Record<string, unknown>
  ): void => {
    const line = JSON.stringify({
      ts: new Date().toISOString(),
      level,
      service,
      message,
      ...(meta ?? {})
    });
    if (level === "error") {
      console.error(line);
    } else if (level === "warn") {
      console.warn(line);
    } else {
      console.log(line);
    }
  };

  return {
    info: (message, meta) => emit("info", message, meta),
    warn: (message, meta) => emit("warn", message, meta),
    error: (message, meta) => emit("error", message, meta)
  };
}
