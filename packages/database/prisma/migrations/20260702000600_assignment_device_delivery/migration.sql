-- Track assignment delivery and execution state per physical device.
CREATE TABLE "AssignmentDeviceDelivery" (
  "id" UUID NOT NULL,
  "assignmentId" UUID NOT NULL,
  "deviceId" UUID NOT NULL,
  "status" "DeviceDeliveryStatus" NOT NULL DEFAULT 'PENDING',
  "details" JSONB,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "AssignmentDeviceDelivery_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "AssignmentDeviceDelivery_assignmentId_deviceId_key"
  ON "AssignmentDeviceDelivery"("assignmentId", "deviceId");

CREATE INDEX "AssignmentDeviceDelivery_deviceId_status_idx"
  ON "AssignmentDeviceDelivery"("deviceId", "status");

CREATE INDEX "AssignmentDeviceDelivery_assignmentId_status_idx"
  ON "AssignmentDeviceDelivery"("assignmentId", "status");

ALTER TABLE "AssignmentDeviceDelivery"
  ADD CONSTRAINT "AssignmentDeviceDelivery_assignmentId_fkey"
  FOREIGN KEY ("assignmentId") REFERENCES "PlaybackAssignment"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "AssignmentDeviceDelivery"
  ADD CONSTRAINT "AssignmentDeviceDelivery_deviceId_fkey"
  FOREIGN KEY ("deviceId") REFERENCES "Device"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;
