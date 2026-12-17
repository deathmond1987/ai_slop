# Pre-baked node_modules image (Dockerfile.deps, built by the CI deps job);
# falls back to the plain node base locally and in the GitHub mirror.
ARG DEPS_IMAGE=node:26-alpine

FROM ${DEPS_IMAGE} AS deps
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1

COPY package.json package-lock.json ./
# The pre-baked image already carries a node_modules built from this very
# lockfile (its tag is the lockfile hash), so the install is skipped there;
# the plain base has none and pays for it. Requires BuildKit for the cache
# mount, which keeps /root/.npm warm across builds on the same daemon.
RUN --mount=type=cache,target=/root/.npm \
    sh -c '[ -d node_modules ] || npm ci'

FROM node:26-alpine AS builder
WORKDIR /app
ARG STEAM_CALENDAR_VERSION=
ENV STEAM_CALENDAR_VERSION=${STEAM_CALENDAR_VERSION}
ENV NEXT_TELEMETRY_DISABLED=1

COPY --from=deps /app/node_modules ./node_modules
COPY . .

RUN mkdir -p public data
RUN npm run build

FROM node:26-alpine AS runner
WORKDIR /app
ARG STEAM_CALENDAR_VERSION=
ENV STEAM_CALENDAR_VERSION=${STEAM_CALENDAR_VERSION}
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV HOSTNAME=0.0.0.0
ENV PORT=3000
ENV DB_SQLITE_PATH=/app/data/steam-calendar.sqlite
ENV APP_DEBUG=1

RUN mkdir -p .next/standalone .next/static public data docker && chown -R node:node /app

COPY --from=builder --chown=node:node /app/public ./public
COPY --from=builder --chown=node:node /app/.next/standalone ./
COPY --from=builder --chown=node:node /app/.next/static ./.next/static
COPY --chown=node:node docker/entrypoint.mjs ./docker/entrypoint.mjs

# Bridge sources ship inside the app image: when the registry is unreachable
# (or its image is older than the app), the bridge deploy uploads these files
# over SSH and builds the image on the remote host instead of pulling it.
COPY --chown=node:node bridge/Dockerfile bridge/package.json bridge/server.mjs ./bridge/
COPY --chown=node:node bridge/lib ./bridge/lib

USER node
EXPOSE 3000
VOLUME ["/app/data"]
ENTRYPOINT ["node", "docker/entrypoint.mjs"]
CMD []
