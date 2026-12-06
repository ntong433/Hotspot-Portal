BEGIN;

ALTER TYPE "JobType" ADD VALUE 'SEND_VOUCHER_WHATSAPP';

CREATE TYPE "WhatsAppDeliveryStatus" AS ENUM ('PENDING', 'SENDING', 'SENT', 'FAILED');

CREATE TABLE "WhatsAppDelivery" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "voucherId" TEXT NOT NULL,
  "recipient" TEXT NOT NULL,
  "uniqueKey" TEXT NOT NULL,
  "status" "WhatsAppDeliveryStatus" NOT NULL DEFAULT 'PENDING',
  "providerMessageId" TEXT,
  "lastError" TEXT,
  "sentAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "WhatsAppDelivery_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "WhatsAppDelivery_tenantId_uniqueKey_key" ON "WhatsAppDelivery"("tenantId", "uniqueKey");
CREATE INDEX "WhatsAppDelivery_tenantId_status_createdAt_idx" ON "WhatsAppDelivery"("tenantId", "status", "createdAt");
CREATE INDEX "WhatsAppDelivery_voucherId_createdAt_idx" ON "WhatsAppDelivery"("voucherId", "createdAt");

ALTER TABLE "WhatsAppDelivery"
  ADD CONSTRAINT "WhatsAppDelivery_tenantId_fkey"
  FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "WhatsAppDelivery"
  ADD CONSTRAINT "WhatsAppDelivery_voucherId_fkey"
  FOREIGN KEY ("voucherId") REFERENCES "Voucher"("id") ON DELETE CASCADE ON UPDATE CASCADE;

COMMIT;
