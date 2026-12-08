-- Branch and device-group archival markers for the Phase 2 archival/deletion policy.
ALTER TABLE "Branch" ADD COLUMN "archivedAt" TIMESTAMP(3);

ALTER TABLE "DeviceGroup" ADD COLUMN "archivedAt" TIMESTAMP(3);
