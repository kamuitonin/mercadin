# Multi-stage, cloud-agnostic container image for Mercadin (apps/api + static Vue 3 build)
FROM node:22-alpine AS builder

WORKDIR /app

# Native build toolchain required for better-sqlite3 on Alpine
RUN apk add --no-cache python3 make g++

RUN corepack enable

# Copy workspace manifests first for layer caching
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/core/package.json ./packages/core/
COPY packages/auth/package.json ./packages/auth/
COPY packages/ai/package.json ./packages/ai/
COPY apps/pos/package.json ./apps/pos/
COPY apps/api/package.json ./apps/api/

RUN pnpm install --frozen-lockfile

# Copy workspace sources and build all packages + apps
COPY packages ./packages
COPY apps ./apps

RUN pnpm -r build

# Remove devDependencies before copying into the runtime image
RUN pnpm prune --prod

# ------------------------------------------------------------------------------
# Runtime stage
# ------------------------------------------------------------------------------
FROM node:22-alpine AS runtime

WORKDIR /app

# Non-root user and writable data directory for local SQLite + snapshots
RUN addgroup -g 1001 -S mercadin \
  && adduser -u 1001 -S mercadin -G mercadin \
  && mkdir -p /data/snapshots /app/public \
  && chown -R mercadin:mercadin /data /app

COPY --from=builder --chown=mercadin:mercadin /app/package.json /app/pnpm-workspace.yaml ./
COPY --from=builder --chown=mercadin:mercadin /app/node_modules ./node_modules
COPY --from=builder --chown=mercadin:mercadin /app/packages/core/package.json ./packages/core/
COPY --from=builder --chown=mercadin:mercadin /app/packages/core/dist ./packages/core/dist
COPY --from=builder --chown=mercadin:mercadin /app/packages/core/node_modules ./packages/core/node_modules
COPY --from=builder --chown=mercadin:mercadin /app/packages/auth/package.json ./packages/auth/
COPY --from=builder --chown=mercadin:mercadin /app/packages/auth/dist ./packages/auth/dist
COPY --from=builder --chown=mercadin:mercadin /app/packages/auth/node_modules ./packages/auth/node_modules
COPY --from=builder --chown=mercadin:mercadin /app/packages/ai/package.json ./packages/ai/
COPY --from=builder --chown=mercadin:mercadin /app/packages/ai/dist ./packages/ai/dist
COPY --from=builder --chown=mercadin:mercadin /app/packages/ai/node_modules ./packages/ai/node_modules
COPY --from=builder --chown=mercadin:mercadin /app/apps/api/package.json ./apps/api/
COPY --from=builder --chown=mercadin:mercadin /app/apps/api/dist ./apps/api/dist
COPY --from=builder --chown=mercadin:mercadin /app/apps/api/node_modules ./apps/api/node_modules
COPY --from=builder --chown=mercadin:mercadin /app/apps/pos/dist ./public

ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=8787 \
    LOG_LEVEL=info \
    DATABASE_PATH=/data/mercadin.sqlite \
    SNAPSHOT_STORAGE=local \
    SNAPSHOT_LOCAL_DIR=/data/snapshots \
    STATIC_DIR=/app/public

USER mercadin

EXPOSE 8787

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 8787) + '/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "apps/api/dist/main.js"]
