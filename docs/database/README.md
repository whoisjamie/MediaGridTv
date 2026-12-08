# Database

PostgreSQL is the durable source of truth. Prisma owns the schema and migrations.

Current migration set:

- `20260702000100_initial_schema`: initial blueprint schema for administrators, sessions, audit logs, branches, devices, media, playlists, publications, assignments, commands, analytics, errors, and releases.
- `20260702000200_device_credentials`: adds hashed per-device refresh credential storage and expiration indexing.
- `20260702000300_video_upload_metadata`: adds original upload content type, size, checksum, upload completion, processing timestamps, and processing error metadata to `Video`.
- `20260702000400_playback_authorization_indexes`: adds lookup indexes for active publication and assignment-based playback authorization.
- `20260702000500_playback_analytics_indexes`: adds reporting indexes for playback sessions and event lookup by session timeline.
- `20260702000600_assignment_device_delivery`: adds per-device assignment delivery/status tracking with assignment/device uniqueness.
- `20260703000100_admin_rbac_roles`: expands `AdminRole` for production RBAC while preserving existing `SUPER_ADMIN` rows.
- `20260703000200_device_enrollment_requests`: adds pending/approved/rejected device enrollment requests for administrator-approved production enrollment.
- `20260704000100_organization_archival`: adds nullable `archivedAt` markers to `Branch` and `DeviceGroup` for the archival-first branch/group retirement policy.
- `20260704000200_resumable_uploads`: adds multipart upload state (`uploadMultipartId`, `uploadPartSizeBytes`, `uploadExpiresAt`) to `Video` plus a `(status, uploadExpiresAt)` index for the abandoned-upload cleanup scan.
- `20260714124338_broadcast_channel`: replaces the per-device targeting model with a single global broadcast channel. Drops `PlaybackAssignment`, `AssignmentTarget`, `AssignmentDeviceDelivery`, `Playlist`, `PlaylistItem`, `Publication`, `SubtitleTrack`, `Branch`, `DeviceGroup`, and `DeviceGroupMembership`. Adds `Video.autoplayEnabled`, `VideoSchedule` (recurring weekly broadcast rule), and `BroadcastEvent` (publish/schedule/manual-replay trigger audit — the source of truth devices poll to catch up after reconnecting). `PlaybackSession.assignmentId` becomes `broadcastEventId`.

Media object keys stored on `Video` are private storage references, not public playback URLs.

Operational rules:

- Use `bun run db:migrate:dev` only for local development.
- Use `bun run db:migrate:deploy` for production-like deployment.
- Never use `prisma db push` in production.
- Review migration SQL before applying it to shared environments.
- Create the first administrator with `bun run db:seed:admin`; the script hashes the supplied password with bcrypt and never logs the password or hash.
- Existing administrator rows remain `SUPER_ADMIN` until a future administrator-management workflow assigns narrower roles.
- Device enrollment requests are keyed by `deviceUuid`; a repeated registration attempt updates the latest request metadata instead of issuing credentials when approval is required.
