# syntax=docker/dockerfile:1.7
#
# Huvela standalone image: apps/standalone built with Nuxt/Nitro (node-server),
# run as `node .output/server/index.mjs`.
#
#   docker build -t huvela .
#   docker run --rm -p 3000:3000 \
#     -e NUXT_DATABASE_URL='postgres://huvela:huvela@host.docker.internal:5437/huvela' \
#     -e NUXT_BETTER_AUTH_SECRET="$(openssl rand -hex 32)" \
#     huvela
#
# With NUXT_DATABASE_URL empty the Host falls back to PGlite under
# NUXT_PGLITE_DIR. Mount a volume on /data to keep PGlite data and stored files.
# On Linux, reach a database on the host with `--add-host=host.docker.internal:host-gateway`.
# The Host
# refuses to boot without NUXT_BETTER_AUTH_SECRET.
#
# The vendored tarballs under vendor/ are the only source of the @imans/*
# packages, so the build needs no registry credentials and no sibling checkout.

ARG NODE_VERSION=22

# ---- dependencies: manifests only, so this layer survives source edits -------
FROM node:${NODE_VERSION}-alpine AS deps
WORKDIR /repo
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/standalone/package.json apps/standalone/package.json
COPY packages/huvela/package.json packages/huvela/package.json
COPY vendor vendor
RUN --mount=type=cache,id=pnpm-store,target=/root/.local/share/pnpm/store \
    pnpm install --frozen-lockfile

# ---- build ------------------------------------------------------------------
FROM deps AS build
COPY . .
# Nuxt writes .nuxt and .output under apps/standalone.
RUN pnpm --filter huvela-standalone build

# ---- runtime ----------------------------------------------------------------
FROM node:${NODE_VERSION}-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production \
    NITRO_HOST=0.0.0.0 \
    NITRO_PORT=3000 \
    NUXT_PGLITE_DIR=/data/pglite \
    NUXT_ASSETS_DIR=/data/assets

COPY --from=build /repo/apps/standalone/.output ./.output

# @electric-sql/pglite is kept external by @imans/host (it loads its wasm and
# data files relative to its own package), and Nitro's dependency trace copies
# it, wasm and data included, into .output/server/node_modules at the version of
# pnpm-lock.yaml. Nothing else needs installing.
RUN mkdir -p /data \
    && chown -R node:node /data /app

USER node
VOLUME ["/data"]
EXPOSE 3000

# The Host's /api/health answers without a session and reports the database:
# unlike / (the static SPA shell), it fails when the database does.
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD wget -q -O /dev/null http://127.0.0.1:3000/api/health || exit 1

CMD ["node", ".output/server/index.mjs"]
