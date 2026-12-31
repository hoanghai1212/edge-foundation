import {
  createCloudflarePorts,
  type CloudflareGatewayBindings
} from "@edge-foundation/adapters-cloudflare";
import type { EventEnvelope } from "@edge-foundation/platform-ports";
import { createEdgeGatewayApp } from "./app.js";

const app = createEdgeGatewayApp({
  portsFactory: (env, ctx) =>
    createCloudflarePorts(
      env as CloudflareGatewayBindings,
      ctx as Pick<ExecutionContext, "waitUntil">
    )
});

export default {
  async fetch(
    request: Request,
    env: CloudflareGatewayBindings,
    ctx: ExecutionContext
  ): Promise<Response> {
    return app.fetch(request, env, ctx);
  },

  async queue(
    batch: MessageBatch<EventEnvelope<unknown>>,
    env: CloudflareGatewayBindings,
    ctx: ExecutionContext
  ): Promise<void> {
    const ports = createCloudflarePorts(env, ctx);
    for (const msg of batch.messages) {
      try {
        ports.logger.info("processed queue event", {
          queue: batch.queue,
          eventId: msg.body.id,
          type: msg.body.type,
          tenantId: msg.body.tenantId
        });
        msg.ack();
      } catch (err) {
        ports.logger.error("queue message processing failed", {
          queue: batch.queue,
          messageId: msg.id,
          error: err instanceof Error ? err.message : String(err)
        });
        msg.retry();
      }
    }
  }
} satisfies ExportedHandler<CloudflareGatewayBindings, EventEnvelope<unknown>>;
