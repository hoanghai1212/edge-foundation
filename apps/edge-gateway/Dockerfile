# syntax=docker/dockerfile:1.7
FROM node:22-alpine AS builder
WORKDIR /app
RUN corepack enable && corepack prepare pnpm@10.8.1 --activate

COPY pnpm-workspace.yaml package.json tsconfig.base.json ./
COPY packages ./packages
COPY apps/edge-gateway ./apps/edge-gateway

RUN pnpm install --filter "@edge-foundation/edge-gateway..." --no-frozen-lockfile

FROM node:22-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=8787
RUN corepack enable && corepack prepare pnpm@10.8.1 --activate

COPY --from=builder --chown=node:node /app /app
USER node

EXPOSE 8787
HEALTHCHECK --interval=15s --timeout=3s --start-period=5s --retries=3 \
  CMD wget -qO- http://127.0.0.1:8787/health || exit 1

CMD ["pnpm", "--filter", "@edge-foundation/edge-gateway", "run", "start:node"]
