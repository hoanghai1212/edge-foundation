import { serve } from "@hono/node-server";
import { createNodePorts } from "@edge-foundation/adapters-node";
import { createEdgeGatewayApp } from "./app.js";

// Build shared adapter instances once for process lifetime (e.g., InMemory KV/Blob in dev).
const ports = createNodePorts(process.env);
const app = createEdgeGatewayApp({
  portsFactory: () => ports
});

const port = Number.parseInt(process.env.PORT ?? "8787", 10);
const hostname = process.env.HOST ?? "0.0.0.0";

const server = serve(
  {
    fetch: app.fetch,
    port,
    hostname
  },
  (info) => {
    ports.logger.info("edge-gateway listening (node escape-hatch mode)", {
      address: `http://${info.address}:${info.port}`,
      domainApiUrl: process.env.DOMAIN_API_URL ?? "http://127.0.0.1:8080"
    });
  }
);

const shutdown = (signal: string): void => {
  ports.logger.info("shutting down edge-gateway", { signal });
  server.close(() => {
    process.exit(0);
  });
};

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
