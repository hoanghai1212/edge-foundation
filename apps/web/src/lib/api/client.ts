export interface GatewayHealth {
  status: string;
  provider: "cloudflare" | "node";
  circuitState: string;
  timestamp: string;
}

export interface AiUseCase {
  id: string;
  module: string;
  description: string;
  maxTokens: number;
  redactPii: boolean;
}

export interface GatewayCapabilities {
  provider: "cloudflare" | "node";
  circuitState: string;
  aiUseCases: AiUseCase[];
}

export interface ItemRecord {
  id: string;
  tenantId: string;
  name: string;
  category: string;
  createdBy: string;
  createdAt: string;
}

export interface AiCompletionResult {
  useCaseId: string;
  provider: string;
  model: string;
  content: string;
  redacted: boolean;
  latencyMs: number;
}

const DEFAULT_TENANT = "00000000-0000-0000-0000-000000000001";

async function jsonRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  if (!headers.has("x-tenant-id")) {
    headers.set("x-tenant-id", DEFAULT_TENANT);
  }
  if (!headers.has("x-auth-subject")) {
    headers.set("x-auth-subject", "web-console");
  }
  if (!headers.has("x-auth-permissions")) {
    headers.set("x-auth-permissions", "items:read,items:write");
  }
  if (init?.body && !headers.has("content-type")) {
    headers.set("content-type", "application/json");
  }

  const res = await fetch(path, { ...init, headers });
  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(`HTTP ${res.status}: ${errText || res.statusText}`);
  }
  return (await res.json()) as T;
}

export function fetchHealth(): Promise<GatewayHealth> {
  return jsonRequest<GatewayHealth>("/health");
}

export function fetchCapabilities(): Promise<GatewayCapabilities> {
  return jsonRequest<GatewayCapabilities>("/api/v1/capabilities");
}

export async function listItems(): Promise<ItemRecord[]> {
  const res = await jsonRequest<{ items: ItemRecord[] }>("/api/v1/domain/items");
  return res.items;
}

export function createItem(name: string, category: string): Promise<ItemRecord> {
  return jsonRequest<ItemRecord>("/api/v1/domain/items", {
    method: "POST",
    body: JSON.stringify({ name, category })
  });
}

export function runAiCompletion(useCaseId: string, prompt: string): Promise<AiCompletionResult> {
  return jsonRequest<AiCompletionResult>("/api/v1/ai/complete", {
    method: "POST",
    body: JSON.stringify({ useCaseId, prompt })
  });
}
