# syntax=docker/dockerfile:1

# ---- Build stage -----------------------------------------------------
FROM node:24-alpine AS build
WORKDIR /app

# Enable pnpm via corepack (version pinned by packageManager field / lockfile)
RUN corepack enable

# Install dependencies first for better layer caching
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile

# Build the static app
COPY . .
RUN pnpm build

# ---- Runtime stage: static files served by nginx ---------------------
FROM nginx:1.27-alpine

# Remove the default config; ours lives in templates so $PORT can be injected
RUN rm /etc/nginx/conf.d/default.conf

COPY nginx/default.conf.template /etc/nginx/templates/default.conf.template
COPY --from=build /app/dist /usr/share/nginx/html

# OCI labels (the image name itself is supplied by the publisher; see
# docs/rebrand/DISTRIBUTION-MIGRATION-PLAN.md). The source URL follows the
# current repository name and updates at repository-rename time.
LABEL org.opencontainers.image.title="DataFlow" \
      org.opencontainers.image.description="Privacy-first client-side data workspace" \
      org.opencontainers.image.version="0.7.0" \
      org.opencontainers.image.licenses="MIT" \
      org.opencontainers.image.source="https://github.com/Cyxno/dataflow"

ENV PORT=8080
# CSP connect-src extra origins for the API connector (ADR-0002).
# Default allows any HTTPS origin plus explicit loopback-http literals
# for local development APIs. Self-hosters may restrict this (e.g.
# CONNECT_SRC_EXTRA="" for strict same-origin only) via compose env.
# NOTE: no http://[::1]:* entry — Chromium rejects the IPv6-literal +
# wildcard-port host-source as invalid and warns on every page load.
# IPv6 loopback APIs can be allowed with an explicit port instead,
# e.g. CONNECT_SRC_EXTRA="https: http://[::1]:8080".
ENV CONNECT_SRC_EXTRA="https: http://localhost:* http://127.0.0.1:*"
EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD wget -qO- "http://127.0.0.1:${PORT}/healthz" >/dev/null 2>&1 || exit 1

CMD ["nginx", "-g", "daemon off;"]
