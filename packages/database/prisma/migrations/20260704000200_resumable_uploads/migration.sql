-- Resumable multipart upload state for large originals.
ALTER TABLE "Video" ADD COLUMN "uploadMultipartId" TEXT;

ALTER TABLE "Video" ADD COLUMN "uploadPartSizeBytes" INTEGER;

ALTER TABLE "Video" ADD COLUMN "uploadExpiresAt" TIMESTAMP(3);

-- Supports the abandoned-upload cleanup scan over stale UPLOADING sessions.
CREATE INDEX "Video_status_uploadExpiresAt_idx" ON "Video"("status", "uploadExpiresAt");
