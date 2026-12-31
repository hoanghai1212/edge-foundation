import adapterCloudflare from "@sveltejs/adapter-cloudflare";
import adapterNode from "@sveltejs/adapter-node";
import { sveltekit } from "@sveltejs/kit/vite";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vitest/config";

const deployTarget =
  process.env.DEPLOY_TARGET === "cloudflare" || process.env.CF_PAGES === "1"
    ? "cloudflare"
    : "node";

const gatewayTarget = process.env.PUBLIC_GATEWAY_URL ?? "http://127.0.0.1:8787";

export default defineConfig({
  plugins: [
    tailwindcss(),
    sveltekit({
      adapter: deployTarget === "cloudflare" ? adapterCloudflare() : adapterNode(),
      csp: {
        mode: "nonce",
        directives: {
          "default-src": ["self"],
          "script-src": ["self"],
          "style-src": ["self", "unsafe-inline"],
          "img-src": ["self", "data:", "blob:", "https:"],
          "font-src": ["self", "data:"],
          "connect-src": ["self", "https:", "http://127.0.0.1:8787", "http://localhost:8787"],
          "frame-ancestors": ["none"],
          "base-uri": ["self"],
          "form-action": ["self"],
          "object-src": ["none"]
        }
      }
    })
  ],
  resolve: process.env.VITEST ? { conditions: ["browser"] } : undefined,
  test: {
    environment: "jsdom",
    include: ["src/**/*.{test,spec}.{js,ts}", "tests/**/*.{test,spec}.{js,ts}"]
  },
  server: {
    host: "127.0.0.1",
    port: 5173,
    proxy: {
      "/api": {
        target: gatewayTarget,
        changeOrigin: true
      },
      "/health": {
        target: gatewayTarget,
        changeOrigin: true
      }
    }
  }
});
