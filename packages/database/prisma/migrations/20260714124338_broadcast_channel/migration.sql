/*
  Warnings:

  - You are about to drop the column `branchId` on the `Device` table. All the data in the column will be lost.
  - You are about to drop the column `assignmentId` on the `PlaybackSession` table. All the data in the column will be lost.
  - You are about to drop the `AssignmentDeviceDelivery` table. If the table is not empty, all the data it contains will be lost.
  - You are about to drop the `AssignmentTarget` table. If the table is not empty, all the data it contains will be lost.
  - You are about to drop the `Branch` table. If the table is not empty, all the data it contains will be lost.
  - You are about to drop the `DeviceGroup` table. If the table is not empty, all the data it contains will be lost.
  - You are about to drop the `DeviceGroupMembership` table. If the table is not empty, all the data it contains will be lost.
  - You are about to drop the `PlaybackAssignment` table. If the table is not empty, all the data it contains will be lost.
  - You are about to drop the `Playlist` table. If the table is not empty, all the data it contains will be lost.
  - You are about to drop the `PlaylistItem` table. If the table is not empty, all the data it contains will be lost.
  - You are about to drop the `Publication` table. If the table is not empty, all the data it contains will be lost.
  - You are about to drop the `SubtitleTrack` table. If the table is not empty, all the data it contains will be lost.

*/
-- CreateEnum
CREATE TYPE "BroadcastTriggerSource" AS ENUM ('PUBLISH', 'SCHEDULE', 'MANUAL_REPLAY');

-- DropForeignKey
ALTER TABLE "AssignmentDeviceDelivery" DROP CONSTRAINT "AssignmentDeviceDelivery_assignmentId_fkey";

-- DropForeignKey
ALTER TABLE "AssignmentDeviceDelivery" DROP CONSTRAINT "AssignmentDeviceDelivery_deviceId_fkey";

-- DropForeignKey
ALTER TABLE "AssignmentTarget" DROP CONSTRAINT "AssignmentTarget_assignmentId_fkey";

-- DropForeignKey
ALTER TABLE "Device" DROP CONSTRAINT "Device_branchId_fkey";

-- DropForeignKey
ALTER TABLE "DeviceGroupMembership" DROP CONSTRAINT "DeviceGroupMembership_deviceId_fkey";

-- DropForeignKey
ALTER TABLE "DeviceGroupMembership" DROP CONSTRAINT "DeviceGroupMembership_groupId_fkey";

-- DropForeignKey
ALTER TABLE "PlaybackAssignment" DROP CONSTRAINT "PlaybackAssignment_createdBy_fkey";

-- DropForeignKey
ALTER TABLE "PlaybackAssignment" DROP CONSTRAINT "PlaybackAssignment_playlistId_fkey";

-- DropForeignKey
ALTER TABLE "PlaybackAssignment" DROP CONSTRAINT "PlaybackAssignment_videoId_fkey";

-- DropForeignKey
ALTER TABLE "PlaybackSession" DROP CONSTRAINT "PlaybackSession_assignmentId_fkey";

-- DropForeignKey
ALTER TABLE "PlaylistItem" DROP CONSTRAINT "PlaylistItem_playlistId_fkey";

-- DropForeignKey
ALTER TABLE "PlaylistItem" DROP CONSTRAINT "PlaylistItem_videoId_fkey";

-- DropForeignKey
ALTER TABLE "Publication" DROP CONSTRAINT "Publication_videoId_fkey";

-- DropForeignKey
ALTER TABLE "SubtitleTrack" DROP CONSTRAINT "SubtitleTrack_videoId_fkey";

-- DropIndex
DROP INDEX "Device_branchId_idx";

-- DropIndex
DROP INDEX "PlaybackSession_assignmentId_startedAt_idx";

-- AlterTable
ALTER TABLE "Device" DROP COLUMN "branchId";

-- AlterTable
ALTER TABLE "PlaybackSession" DROP COLUMN "assignmentId",
ADD COLUMN     "broadcastEventId" UUID;

-- AlterTable
ALTER TABLE "Video" ADD COLUMN     "autoplayEnabled" BOOLEAN NOT NULL DEFAULT true;

-- DropTable
DROP TABLE "AssignmentDeviceDelivery";

-- DropTable
DROP TABLE "AssignmentTarget";

-- DropTable
DROP TABLE "Branch";

-- DropTable
DROP TABLE "DeviceGroup";

-- DropTable
DROP TABLE "DeviceGroupMembership";

-- DropTable
DROP TABLE "PlaybackAssignment";

-- DropTable
DROP TABLE "Playlist";

-- DropTable
DROP TABLE "PlaylistItem";

-- DropTable
DROP TABLE "Publication";

-- DropTable
DROP TABLE "SubtitleTrack";

-- DropEnum
DROP TYPE "AssignmentStatus";

-- DropEnum
DROP TYPE "AssignmentTargetType";

-- DropEnum
DROP TYPE "AssignmentUrgency";

-- DropEnum
DROP TYPE "DeviceDeliveryStatus";

-- CreateTable
CREATE TABLE "VideoSchedule" (
    "id" UUID NOT NULL,
    "videoId" UUID NOT NULL,
    "daysOfWeek" INTEGER[],
    "timeOfDay" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdBy" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "VideoSchedule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BroadcastEvent" (
    "id" UUID NOT NULL,
    "videoId" UUID NOT NULL,
    "triggerSource" "BroadcastTriggerSource" NOT NULL,
    "scheduleId" UUID,
    "triggeredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "triggeredBy" UUID,

    CONSTRAINT "BroadcastEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "daily_analytics_aggregates" (
    "date" TIMESTAMP(3) NOT NULL,
    "totalSessions" INTEGER NOT NULL DEFAULT 0,
    "completedSessions" INTEGER NOT NULL DEFAULT 0,
    "totalViews" INTEGER NOT NULL DEFAULT 0,
    "totalEvents" INTEGER NOT NULL DEFAULT 0,
    "uniqueDevices" INTEGER NOT NULL DEFAULT 0,
    "uniqueVideos" INTEGER NOT NULL DEFAULT 0,
    "averageWatchedPercentage" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "averageStartupTimeMs" DOUBLE PRECISION,
    "totalErrors" INTEGER NOT NULL DEFAULT 0,
    "resolvedErrors" INTEGER NOT NULL DEFAULT 0,
    "uniqueErrorDevices" INTEGER NOT NULL DEFAULT 0,
    "topVideos" JSONB,
    "topDevices" JSONB,
    "eventTypeCounts" JSONB,
    "errorSeverityCounts" JSONB,
    "topErrorCodes" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "daily_analytics_aggregates_pkey" PRIMARY KEY ("date")
);

-- CreateIndex
CREATE INDEX "VideoSchedule_videoId_idx" ON "VideoSchedule"("videoId");

-- CreateIndex
CREATE INDEX "VideoSchedule_isActive_idx" ON "VideoSchedule"("isActive");

-- CreateIndex
CREATE INDEX "BroadcastEvent_triggeredAt_idx" ON "BroadcastEvent"("triggeredAt");

-- CreateIndex
CREATE INDEX "BroadcastEvent_videoId_triggeredAt_idx" ON "BroadcastEvent"("videoId", "triggeredAt");

-- CreateIndex
CREATE INDEX "BroadcastEvent_scheduleId_triggeredAt_idx" ON "BroadcastEvent"("scheduleId", "triggeredAt");

-- CreateIndex
CREATE INDEX "PlaybackSession_broadcastEventId_startedAt_idx" ON "PlaybackSession"("broadcastEventId", "startedAt");

-- AddForeignKey
ALTER TABLE "VideoSchedule" ADD CONSTRAINT "VideoSchedule_videoId_fkey" FOREIGN KEY ("videoId") REFERENCES "Video"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VideoSchedule" ADD CONSTRAINT "VideoSchedule_createdBy_fkey" FOREIGN KEY ("createdBy") REFERENCES "AdminUser"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BroadcastEvent" ADD CONSTRAINT "BroadcastEvent_videoId_fkey" FOREIGN KEY ("videoId") REFERENCES "Video"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BroadcastEvent" ADD CONSTRAINT "BroadcastEvent_scheduleId_fkey" FOREIGN KEY ("scheduleId") REFERENCES "VideoSchedule"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BroadcastEvent" ADD CONSTRAINT "BroadcastEvent_triggeredBy_fkey" FOREIGN KEY ("triggeredBy") REFERENCES "AdminUser"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlaybackSession" ADD CONSTRAINT "PlaybackSession_broadcastEventId_fkey" FOREIGN KEY ("broadcastEventId") REFERENCES "BroadcastEvent"("id") ON DELETE SET NULL ON UPDATE CASCADE;
