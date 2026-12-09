# syntax=docker/dockerfile:1
# Build from the repo root: docker build -f deploy/Dockerfile .

# ---- build: all deps, build shared/server/web, then a prod-only node_modules for the server
FROM node:24-bookworm-slim AS build
# Fallback toolchain for native addons (better-sqlite3, argon2) if no prebuilt binary matches.
RUN apt-get update \
 && apt-get install -y --no-install-recommends python3 make g++ \
 && rm -rf /var/lib/apt/lists/*
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0 CI=true
# pnpm version comes from "packageManager" in package.json.
RUN corepack enable
WORKDIR /src

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages/shared/package.json packages/shared/
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/
RUN pnpm install --frozen-lockfile

COPY . .
# The server build bundles @sd/shared (TS source) into apps/server/dist/main.js.
RUN pnpm --filter "./packages/**" --filter server --filter web build
# Production dependencies of the server only, as a self-contained node_modules.
# --legacy: pnpm 10's default deploy needs inject-workspace-packages=true, which we don't use.
RUN pnpm --filter server deploy --prod --legacy /out

# ---- runtime
FROM node:24-bookworm-slim AS runtime
ENV NODE_ENV=production \
    WEB_DIST=/app/apps/web/dist
WORKDIR /app
COPY --from=build /out/package.json apps/server/package.json
COPY --from=build /out/node_modules apps/server/node_modules
COPY --from=build /src/apps/server/dist apps/server/dist
COPY --from=build /src/apps/web/dist apps/web/dist
# Fail the build here, not at runtime, if a native addon didn't install for this platform.
RUN cd apps/server \
 && node -e "new (require('better-sqlite3'))(':memory:').close(); require('argon2')"
# A new named volume copies this ownership, so the app (uid 1000) can write /data.
RUN mkdir -p /data && chown node:node /data
USER node
EXPOSE 8090
CMD ["node","apps/server/dist/main.js"]
