-- Support device playback authorization checks by active publication,
-- assignment time window, and assignment target.
CREATE INDEX "Publication_videoId_status_startsAt_endsAt_idx"
  ON "Publication"("videoId", "status", "startsAt", "endsAt");

CREATE INDEX "PlaybackAssignment_videoId_status_startsAt_endsAt_idx"
  ON "PlaybackAssignment"("videoId", "status", "startsAt", "endsAt");

CREATE INDEX "PlaybackAssignment_playlistId_status_startsAt_endsAt_idx"
  ON "PlaybackAssignment"("playlistId", "status", "startsAt", "endsAt");

CREATE INDEX "AssignmentTarget_targetType_targetId_status_idx"
  ON "AssignmentTarget"("targetType", "targetId", "status");
