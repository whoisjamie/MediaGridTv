-- AlterTable
ALTER TABLE "Device" ADD COLUMN "credentialHash" TEXT;
ALTER TABLE "Device" ADD COLUMN "credentialExpiresAt" TIMESTAMP(3);

-- CreateIndex
CREATE INDEX "Device_credentialExpiresAt_idx" ON "Device"("credentialExpiresAt");
