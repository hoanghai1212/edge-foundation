import { describe, expect, it, vi } from "vitest";
import {
  InMemoryBlobAdapter,
  InMemoryKvAdapter,
  OpenAiCompatibleAiAdapter,
  signAwsSigV4Headers
} from "../src/index.js";

describe("adapters-node", () => {
  it("supports TTL expiration in InMemoryKvAdapter", async () => {
    const kv = new InMemoryKvAdapter();
    await kv.put("short", "val", { expirationTtlSeconds: -1 });
    expect(await kv.get("short")).toBeNull();

    await kv.put("live", "ok", { expirationTtlSeconds: 60 });
    expect(await kv.get("live")).toBe("ok");
    await kv.delete("live");
    expect(await kv.get("live")).toBeNull();
  });

  it("stores, heads, streams, and deletes blobs in memory", async () => {
    const blob = new InMemoryBlobAdapter();
    await blob.put("docs/hello.txt", "hello world", { contentType: "text/plain" });
    const head = await blob.head("docs/hello.txt");
    expect(head?.size).toBe(11);
    const obj = await blob.get("docs/hello.txt");
    expect(obj).not.toBeNull();
    const text = obj ? await new Response(obj.body).text() : "";
    expect(text).toBe("hello world");
    await blob.delete("docs/hello.txt");
    expect(await blob.get("docs/hello.txt")).toBeNull();
  });

  it("produces deterministic AWS SigV4 Authorization headers", async () => {
    const headers = await signAwsSigV4Headers({
      method: "PUT",
      url: new URL("http://127.0.0.1:9000/app-assets/file.txt"),
      region: "us-east-1",
      accessKeyId: "AKIAEXAMPLE",
      secretAccessKey: "secret-example",
      payloadHash: "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
      contentType: "text/plain",
      now: new Date("2026-01-01T00:00:00.000Z")
    });
    expect(headers["x-amz-date"]).toBe("20260101T000000Z");
    expect(headers.Authorization).toMatch(
      /^AWS4-HMAC-SHA256 Credential=AKIAEXAMPLE\/20260101\/us-east-1\/s3\/aws4_request, SignedHeaders=content-type;host;x-amz-content-sha256;x-amz-date, Signature=[0-9a-f]{64}$/
    );
  });

  it("redacts PII before sending to OpenAI-compatible provider", async () => {
    const fetcher = vi.fn(async () =>
      new Response(JSON.stringify({ choices: [{ message: { content: "summary" } }] }), {
        status: 200,
        headers: { "content-type": "application/json" }
      })
    );
    const ai = new OpenAiCompatibleAiAdapter({
      baseUrl: "http://localhost:11434/v1",
      model: "llama3.2:3b",
      fetcher
    });
    const res = await ai.complete({
      useCaseId: "core.summarize",
      prompt: "Call me at test@example.org"
    });
    expect(res.redacted).toBe(true);
    expect(res.content).toBe("summary");
    const callInit = (fetcher.mock.calls[0] as unknown as [string, RequestInit])[1];
    expect(String(callInit.body)).not.toContain("test@example.org");
  });
});
