# syntax=docker/dockerfile:1.7
FROM node:22-alpine AS builder
WORKDIR /app
RUN corepack enable && corepack prepare pnpm@10.8.1 --activate

COPY pnpm-workspace.yaml package.json tsconfig.base.json ./
COPY apps/web ./apps/web

RUN pnpm install --filter "@edge-foundation/web..." --no-frozen-lockfile && \
    pnpm --filter @edge-foundation/web run build:node

FROM node:22-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=3000
ENV HOST=0.0.0.0

COPY --from=builder --chown=node:node /app/apps/web/build ./build
COPY --from=builder --chown=node:node /app/apps/web/package.json ./package.json
USER node

EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=3s --start-period=5s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3000/ || exit 1

CMD ["node", "build"]
