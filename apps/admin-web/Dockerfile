# Stage 1: Build the Vite application
FROM oven/bun:1.3.5 AS builder
WORKDIR /app

# Only the variables admin-web actually reads (see import.meta.env usage).
# VITE_MEDIAGRID_* vars belong to the TV web clients, not this app.
ARG VITE_API_BASE_URL
ARG VITE_ADMIN_IDLE_TIMEOUT_SECONDS

ENV VITE_API_BASE_URL=$VITE_API_BASE_URL
ENV VITE_ADMIN_IDLE_TIMEOUT_SECONDS=$VITE_ADMIN_IDLE_TIMEOUT_SECONDS

# Copy ALL workspace manifests — bun install --frozen-lockfile requires the
# complete workspace set from bun.lock, not just this app's dependencies
COPY package.json bun.lock tsconfig.base.json ./
COPY apps/admin-web/package.json apps/admin-web/package.json
COPY apps/backend-api/package.json apps/backend-api/package.json
COPY apps/media-worker/package.json apps/media-worker/package.json
COPY apps/scheduler-worker/package.json apps/scheduler-worker/package.json
COPY apps/tv-tizen/package.json apps/tv-tizen/package.json
COPY apps/tv-webos/package.json apps/tv-webos/package.json
COPY packages/analytics-events/package.json packages/analytics-events/package.json
COPY packages/api-contracts/package.json packages/api-contracts/package.json
COPY packages/backend-core/package.json packages/backend-core/package.json
COPY packages/command-contracts/package.json packages/command-contracts/package.json
COPY packages/configuration/package.json packages/configuration/package.json
COPY packages/database/package.json packages/database/package.json
COPY packages/domain-types/package.json packages/domain-types/package.json
COPY packages/localization/package.json packages/localization/package.json
COPY packages/media-contracts/package.json packages/media-contracts/package.json
COPY packages/observability/package.json packages/observability/package.json
COPY packages/storage/package.json packages/storage/package.json
COPY packages/testing/package.json packages/testing/package.json
COPY packages/tv-web-core/package.json packages/tv-web-core/package.json
COPY packages/validation/package.json packages/validation/package.json

# Install dependencies (including devDependencies for Vite build).
# Optional deps are required here: rolldown (Vite 8) loads its platform-native
# binding from optionalDependencies, so --omit=optional is not usable. On
# Linux, Bun exits 1 because the macOS-only fsevents package cannot install;
# that is the only expected failure, so the exit code is tolerated and the
# Vite build below fails loudly if anything real is missing.
RUN bun install --frozen-lockfile || true

# Copy source code
COPY apps/admin-web/ apps/admin-web/
COPY packages/api-contracts/src/ packages/api-contracts/src/
COPY packages/domain-types/src/ packages/domain-types/src/

# Build the static site
WORKDIR /app/apps/admin-web
RUN bun run build

# Stage 2: Serve with Nginx
FROM nginx:1.27-alpine
WORKDIR /usr/share/nginx/html

# Remove default nginx config
RUN rm -rf /etc/nginx/conf.d/default.conf

# Copy built static files
COPY --from=builder /app/apps/admin-web/dist/ .

# Copy custom nginx config for admin-web
RUN echo 'server { \
    listen 80; \
    server_name _; \
    root /usr/share/nginx/html; \
    index index.html; \
    location / { \
        try_files $uri $uri/ /index.html; \
    } \
    location ~* \.(js|css|png|jpg|jpeg|gif|ico|svg|woff2?)$ { \
        expires 1y; \
        add_header Cache-Control "public, immutable"; \
    } \
}' > /etc/nginx/conf.d/default.conf

EXPOSE 80
