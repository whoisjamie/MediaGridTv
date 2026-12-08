FROM oven/bun:1.3.5 AS base
WORKDIR /app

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

# Full install (not --production): prisma CLI is a devDependency and is
# required below to generate the Prisma client into node_modules.
# --omit=optional skips macOS-only fsevents, which fails to install on Linux.
RUN bun install --frozen-lockfile --omit=optional

# Copy source code for all dependencies
COPY packages/configuration/src/ packages/configuration/src/
COPY packages/database/src/ packages/database/src/
COPY packages/database/prisma/ packages/database/prisma/
COPY packages/media-contracts/src/ packages/media-contracts/src/
COPY packages/storage/src/ packages/storage/src/
COPY packages/domain-types/src/ packages/domain-types/src/

# Copy app source
COPY apps/media-worker/ apps/media-worker/

# Generate the Prisma client (oven/bun has no Node, so run the CLI with bun)
RUN bun node_modules/prisma/build/index.js generate --schema packages/database/prisma/schema.prisma

# Install FFmpeg for media processing
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg \
    && rm -rf /var/lib/apt/lists/*

# Run as the non-root user that ships with the oven/bun image
USER bun

CMD ["bun", "apps/media-worker/src/worker.ts"]
