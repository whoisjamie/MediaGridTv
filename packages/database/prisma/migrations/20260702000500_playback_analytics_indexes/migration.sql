-- Support playback-session reporting and event lookup by session/device/video timelines.
CREATE INDEX "PlaybackSession_assignmentId_startedAt_idx"
  ON "PlaybackSession"("assignmentId", "startedAt");

CREATE INDEX "PlaybackSession_deviceId_videoId_startedAt_idx"
  ON "PlaybackSession"("deviceId", "videoId", "startedAt");

CREATE INDEX "PlaybackEvent_playbackSessionId_occurredAt_idx"
  ON "PlaybackEvent"("playbackSessionId", "occurredAt");
