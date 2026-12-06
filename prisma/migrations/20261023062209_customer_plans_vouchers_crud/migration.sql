-- CreateEnum
CREATE TYPE "PlanDurationUnit" AS ENUM ('MINUTES', 'HOURS', 'DAYS', 'WEEKS', 'MONTHS');

-- CreateEnum
CREATE TYPE "PlanTimeLimitType" AS ENUM ('ELAPSED_VALIDITY', 'ACCUMULATED_ONLINE_TIME');

-- CreateEnum
CREATE TYPE "PlanActivationPolicy" AS ENUM ('FIRST_LOGIN', 'UPON_PURCHASE');

-- CreateEnum
CREATE TYPE "PlanCategory" AS ENUM ('HOURLY', 'DAILY', 'WEEKLY', 'MONTHLY', 'DATA_ONLY', 'CUSTOM');

-- DropForeignKey
ALTER TABLE "Voucher" DROP CONSTRAINT "Voucher_customerId_fkey";

-- DropForeignKey
ALTER TABLE "Voucher" DROP CONSTRAINT "Voucher_orderId_fkey";

-- DropIndex
DROP INDEX "HotspotSession_routerId_macAddress_active_idx";

-- DropIndex
DROP INDEX "Router_tenantId_hotspotPortalHostname_idx";

-- AlterTable
ALTER TABLE "Customer" ADD COLUMN     "notes" TEXT,
ADD COLUMN     "siteId" TEXT,
ALTER COLUMN "privacyConsentAt" SET DEFAULT CURRENT_TIMESTAMP;

-- AlterTable
ALTER TABLE "Plan" ADD COLUMN     "activationPolicy" "PlanActivationPolicy" NOT NULL DEFAULT 'FIRST_LOGIN',
ADD COLUMN     "category" "PlanCategory" NOT NULL DEFAULT 'DAILY',
ADD COLUMN     "displayPriority" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "durationUnit" "PlanDurationUnit" NOT NULL DEFAULT 'DAYS',
ADD COLUMN     "durationValue" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN     "isFeatured" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "isPublished" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "notes" TEXT,
ADD COLUMN     "promoEndAt" TIMESTAMP(3),
ADD COLUMN     "promoStartAt" TIMESTAMP(3),
ADD COLUMN     "siteId" TEXT,
ADD COLUMN     "timeLimitType" "PlanTimeLimitType" NOT NULL DEFAULT 'ELAPSED_VALIDITY',
ADD COLUMN     "validitySeconds" INTEGER NOT NULL DEFAULT 86400,
ALTER COLUMN "validityDays" SET DEFAULT 1;

-- AlterTable
ALTER TABLE "Voucher" ADD COLUMN     "activatedAt" TIMESTAMP(3),
ADD COLUMN     "batchId" TEXT,
ADD COLUMN     "notes" TEXT,
ADD COLUMN     "revocationReason" TEXT,
ADD COLUMN     "revokedAt" TIMESTAMP(3),
ADD COLUMN     "uptimeLimitSeconds" INTEGER,
ALTER COLUMN "orderId" DROP NOT NULL,
ALTER COLUMN "customerId" DROP NOT NULL;

-- CreateTable
CREATE TABLE "VoucherBatch" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "siteId" TEXT,
    "name" TEXT NOT NULL,
    "batchCode" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "planId" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "VoucherBatch_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "VoucherBatch_batchCode_key" ON "VoucherBatch"("batchCode");

-- CreateIndex
CREATE INDEX "VoucherBatch_tenantId_createdAt_idx" ON "VoucherBatch"("tenantId", "createdAt");

-- CreateIndex
CREATE INDEX "Customer_tenantId_siteId_idx" ON "Customer"("tenantId", "siteId");

-- CreateIndex
CREATE INDEX "Plan_tenantId_category_isPublished_idx" ON "Plan"("tenantId", "category", "isPublished");

-- CreateIndex
CREATE INDEX "Voucher_batchId_idx" ON "Voucher"("batchId");

-- AddForeignKey
ALTER TABLE "Customer" ADD CONSTRAINT "Customer_siteId_fkey" FOREIGN KEY ("siteId") REFERENCES "Site"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Plan" ADD CONSTRAINT "Plan_siteId_fkey" FOREIGN KEY ("siteId") REFERENCES "Site"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Voucher" ADD CONSTRAINT "Voucher_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Voucher" ADD CONSTRAINT "Voucher_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "VoucherBatch"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Voucher" ADD CONSTRAINT "Voucher_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VoucherBatch" ADD CONSTRAINT "VoucherBatch_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VoucherBatch" ADD CONSTRAINT "VoucherBatch_siteId_fkey" FOREIGN KEY ("siteId") REFERENCES "Site"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VoucherBatch" ADD CONSTRAINT "VoucherBatch_planId_fkey" FOREIGN KEY ("planId") REFERENCES "Plan"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VoucherBatch" ADD CONSTRAINT "VoucherBatch_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "Admin"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
