# Cloudflare-First, Exit-Ready Rules

Use Cloudflare's platform to move fast and stay cheap, **without trapping your business logic**:

1. **Use Bindings in `packages/adapters-cloudflare/`, Never Public REST APIs:**
   - Call `env.KV`, `env.BUCKET`, `env.QUEUE`, `env.AI`, and `env.HYPERDRIVE` directly inside adapters.
2. **Never Destructure `ExecutionContext` (`ctx`):**
   - Always wrap `waitUntil: (p) => ctx.waitUntil(p)` so `this` stays bound inside Workers.
3. **No Mutable Request State at Module Scope:**
   - Workers reuse isolates across requests. Pass request-scoped data via function args or Hono context (`c.get(...)`), and inject stateful helpers (like `CircuitBreaker`) via app factory options.
4. **Stream Payloads Over Edge:**
   - Do not buffer unbounded bodies with `await req.arrayBuffer()` or `await res.text()` when forwarding to R2/S3 or Domain upstreams. Pass `ReadableStream` bodies through.
5. **Keep Queues Portable (`contentType: 'json'`):**
   - Always publish JSON envelopes (`EventEnvelope<T>`) so consumers, dashboards, and NATS/webhook relays work identically without V8 serialization lock-in.
6. **Always Ship the Escape-Hatch Pair:**
   - Every new Cloudflare capability added to `packages/adapters-cloudflare/` must have a matching port in `packages/platform-ports/` and an exit adapter in `packages/adapters-node/`.
7. **Keep `compatibility_date` Current & Enable Observability:**
   - Every `wrangler.jsonc` must include `compatibility_date`, `"compatibility_flags": ["nodejs_compat"]`, and `"observability": { "enabled": true }`.
