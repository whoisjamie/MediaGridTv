# Architecture

Read `PROJECT_BLUEPRINT.md` first. This directory will hold derived architecture notes that do not replace the blueprint or approved ADRs.

The current completion roadmap is `docs/operations/completion-roadmap.md`. It records production-hardening phases for RBAC, approved enrollment, resumable uploads, TV client completion, operations, scale, documentation, deferred tests, and the final production-readiness gate.

Current process boundaries:

- `apps/backend-api`: Fastify modular monolith for HTTP/WebSocket APIs, including authenticated administrator analytics over durable playback rows.
- `apps/media-worker`: BullMQ media-processing consumer that runs FFprobe/FFmpeg outside request handlers and records durable processing state in PostgreSQL.
- `apps/scheduler-worker`: scheduler process that sweeps recurring `VideoSchedule` rows against PostgreSQL and fans out `PLAY_VIDEO` broadcast commands to every online device when one is due.
- `packages/storage`: S3-compatible private object-storage abstraction used by API upload authorization, private HLS proxy reads, and media-worker object IO.
- `packages/tv-web-core`: shared Tizen/webOS adapter contracts, Tizen AVPlay and webOS HTML-video playback adapters, private-storage device credential manager, command runtime lifecycle controller, durable command WebSocket/REST reconciliation client, playback analytics client, and common handlers for status/config/cache/play-video/stop commands, including the 5-4-3-2-1 broadcast countdown and missed-broadcast catch-up on reconnect. Physical-device validation remains app-specific and unproven until recorded in the device matrix.
