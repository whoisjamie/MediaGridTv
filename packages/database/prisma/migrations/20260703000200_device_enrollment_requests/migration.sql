-- CreateEnum
CREATE TYPE "DeviceEnrollmentStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

-- CreateTable
CREATE TABLE "DeviceEnrollmentRequest" (
    "id" UUID NOT NULL,
    "deviceUuid" TEXT NOT NULL,
    "platform" "DevicePlatform" NOT NULL,
    "manufacturer" TEXT,
    "model" TEXT,
    "osVersion" TEXT,
    "appVersion" TEXT,
    "appVersionCode" INTEGER,
    "capabilities" JSONB,
    "status" "DeviceEnrollmentStatus" NOT NULL DEFAULT 'PENDING',
    "deviceId" UUID,
    "reviewedByAdminUserId" UUID,
    "reviewedAt" TIMESTAMP(3),
    "rejectionReason" TEXT,
    "requestIpAddress" TEXT,
    "lastRequestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DeviceEnrollmentRequest_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "DeviceEnrollmentRequest_deviceUuid_key" ON "DeviceEnrollmentRequest"("deviceUuid");

-- CreateIndex
CREATE INDEX "DeviceEnrollmentRequest_status_lastRequestedAt_idx" ON "DeviceEnrollmentRequest"("status", "lastRequestedAt");

-- CreateIndex
CREATE INDEX "DeviceEnrollmentRequest_platform_idx" ON "DeviceEnrollmentRequest"("platform");

-- CreateIndex
CREATE INDEX "DeviceEnrollmentRequest_reviewedByAdminUserId_idx" ON "DeviceEnrollmentRequest"("reviewedByAdminUserId");

-- AddForeignKey
ALTER TABLE "DeviceEnrollmentRequest" ADD CONSTRAINT "DeviceEnrollmentRequest_deviceId_fkey" FOREIGN KEY ("deviceId") REFERENCES "Device"("id") ON DELETE SET NULL ON UPDATE CASCADE;
