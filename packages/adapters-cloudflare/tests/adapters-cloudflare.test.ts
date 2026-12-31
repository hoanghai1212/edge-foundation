import { createEventEnvelope } from "@edge-foundation/platform-ports";
import { describe, expect, it, vi } from "vitest";
import {
  CfAiAdapter,
  CfKvAdapter,
  CfQueueEventBus,
  CfR2Adapter,
  createCloudflarePorts
} from "../src/index.js";

describe("adapters-cloudflare", () => {
  it("clamps KV TTL to Cloudflare minimum of 60 seconds and handles null", async () => {
    const put = vi.fn(async () => {});
    const get = vi.fn(async () => null);
    const del = vi.fn(async () => {});
    const kv = new CfKvAdapter({ get, put, delete: del } as unknown as KVNamespace);

    expect(await kv.get("missing")).toBeNull();
    await kv.put("k", "v", { expirationTtlSeconds: 10 });
    expect(put).toHaveBeenCalledWith("k", "v", { expirationTtl: 60 });
    await kv.delete("k");
    expect(del).toHaveBeenCalledWith("k");
  });

  it("publishes JSON envelopes to Cloudflare Queues", async () => {
    const send = vi.fn(async () => {});
    const sendBatch = vi.fn(async () => {});
    const bus = new CfQueueEventBus({ send, sendBatch } as unknown as Queue<unknown>);
    const event = createEventEnvelope({ type: "items.created", payload: { id: "1" } });

    await bus.publish(event);
    expect(send).toHaveBeenCalledWith(event, { contentType: "json" });
    await bus.publishBatch([event]);
    expect(sendBatch).toHaveBeenCalledWith([{ body: event, contentType: "json" }]);
  });

  it("redacts PII before invoking Workers AI binding", async () => {
    const run = vi.fn(async () => ({ response: "ok" }));
    const ai = new CfAiAdapter({ run });
    const res = await ai.complete({
      useCaseId: "core.summarize",
      prompt: "User email is secret@company.com"
    });
    expect(res.redacted).toBe(true);
    expect(res.provider).toBe("cloudflare-workers-ai");
    expect(run).toHaveBeenCalledOnce();
    const firstCall = run.mock.calls[0] as unknown as [string, { messages: Array<{ content: string }> }];
    expect(firstCall[1].messages[0]?.content).not.toContain("secret@company.com");
  });

  it("streams R2 objects and preserves waitUntil binding", async () => {
    const stream = new ReadableStream<Uint8Array>({
      start(c) {
        c.enqueue(new TextEncoder().encode("hello"));
        c.close();
      }
    });
    const bucket = {
      get: vi.fn(async () => ({
        key: "a.txt",
        body: stream,
        size: 5,
        httpMetadata: { contentType: "text/plain" },
        customMetadata: {}
      })),
      put: vi.fn(async () => {}),
      delete: vi.fn(async () => {}),
      head: vi.fn(async () => null)
    } as unknown as R2Bucket;

    const r2 = new CfR2Adapter(bucket);
    const obj = await r2.get("a.txt");
    expect(obj?.contentType).toBe("text/plain");
    expect(await r2.head("missing")).toBeNull();

    let calledWithThis = false;
    const fakeCtx = {
      marker: true,
      waitUntil(promise: Promise<unknown>) {
        calledWithThis = this.marker === true;
        return promise;
      }
    };
    const ports = createCloudflarePorts(
      { DOMAIN_API_URL: "https://api.example.com", GATEWAY_HMAC_SECRET: "s" },
      fakeCtx
    );
    ports.runtime.waitUntil(Promise.resolve());
    expect(calledWithThis).toBe(true);
  });
});
