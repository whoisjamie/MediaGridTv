ALTER TABLE "Video"
ADD COLUMN "sourceContentType" TEXT,
ADD COLUMN "sourceSizeBytes" BIGINT,
ADD COLUMN "sourceChecksumSha256" TEXT,
ADD COLUMN "uploadCompletedAt" TIMESTAMP(3),
ADD COLUMN "processingQueuedAt" TIMESTAMP(3),
ADD COLUMN "processingStartedAt" TIMESTAMP(3),
ADD COLUMN "processingCompletedAt" TIMESTAMP(3),
ADD COLUMN "processingError" TEXT;
