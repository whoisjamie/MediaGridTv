# MediaGrid

Self-hosted media distribution for TV screens. An admin publishes videos to a shared broadcast channel, and enrolled TVs receive playback commands, schedules, and replays. The admin dashboard shows delivery status by device.

## Components

- `apps/admin-web` is the operator dashboard.
- `apps/backend-api` is the Fastify API for media, devices, and broadcasts.
- `apps/media-worker` and `apps/scheduler-worker` process media and scheduled playback.
- `apps/tv-android`, `apps/tv-tizen`, and `apps/tv-webos` are the TV clients.
- `packages/database` contains the Prisma schema and migrations.

## Run locally

Install Bun and Docker Compose. Copy `.env.example` to `.env` and set development values. Then run:

```sh
bun install --frozen-lockfile
bun run infra:up
bun run db:generate
bun run db:migrate:dev
bun run dev
```

The local stack provides PostgreSQL, Redis, and S3-compatible object storage. Install FFmpeg and ffprobe to run the media worker with `bun run dev:media-worker`.

Run `bun run typecheck` and `bun run test` for workspace checks. This snapshot is for local development and source review. Production infrastructure and settings are managed separately.
