-- CreateEnum
CREATE TYPE "OutageCategory" AS ENUM ('POWER_FAILURE', 'ROUTER_OFFLINE', 'INTERNET_UPLINK_FAILURE', 'HOTSPOT_SERVICE_FAILURE', 'PLANNED_MAINTENANCE', 'OTHER_SERVICE_INTERRUPTION');

-- CreateEnum
CREATE TYPE "OutageClassification" AS ENUM ('ROUTER_UNAVAILABLE', 'UPSTREAM_INTERNET_UNAVAILABLE', 'HOTSPOT_UNAVAILABLE', 'CONNECTOR_UNAVAILABLE', 'UNKNOWN');

-- CreateEnum
CREATE TYPE "OutageStatus" AS ENUM ('DRAFT', 'AWAITING_APPROVAL', 'APPROVED', 'OPEN', 'RESTORED', 'VERIFIED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "OutageConfidence" AS ENUM ('LOW', 'MEDIUM', 'HIGH', 'VERIFIED');

-- CreateEnum
CREATE TYPE "CompensationStatus" AS ENUM ('DRAFT', 'AWAITING_APPROVAL', 'APPROVED', 'PENDING_ROUTER_SYNCHRONIZATION', 'APPLYING', 'APPLIED', 'VERIFICATION_FAILED', 'RETRY_REQUIRED', 'CANCELLED', 'REVERSED');

-- CreateEnum
CREATE TYPE "CompensationSource" AS ENUM ('MANUAL', 'OUTAGE_POLICY', 'AUTOMATIC_RECOMMENDATION');

-- AlterEnum
ALTER TYPE "JobType" ADD VALUE 'APPLY_COMPENSATION';

-- CreateTable
CREATE TABLE "OutageIncident" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "siteId" TEXT NOT NULL,
    "routerId" TEXT,
    "hotspotServerName" TEXT,
    "category" "OutageCategory" NOT NULL,
    "classification" "OutageClassification" NOT NULL DEFAULT 'UNKNOWN',
    "status" "OutageStatus" NOT NULL DEFAULT 'DRAFT',
    "confidence" "OutageConfidence" NOT NULL DEFAULT 'LOW',
    "startedAt" TIMESTAMP(3) NOT NULL,
    "restoredAt" TIMESTAMP(3),
    "durationSeconds" INTEGER,
    "adjustedDurationSeconds" INTEGER,
    "estimatedStart" BOOLEAN NOT NULL DEFAULT false,
    "estimatedEnd" BOOLEAN NOT NULL DEFAULT false,
    "reason" TEXT NOT NULL,
    "evidenceSource" TEXT NOT NULL,
    "evidence" JSONB NOT NULL DEFAULT '{}',
    "internalNotes" TEXT,
    "createdById" TEXT,
    "approvedById" TEXT,
    "approvedAt" TIMESTAMP(3),
    "verifiedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OutageIncident_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OutageMonitorState" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "routerId" TEXT NOT NULL,
    "consecutiveFailures" INTEGER NOT NULL DEFAULT 0,
    "consecutiveSuccesses" INTEGER NOT NULL DEFAULT 0,
    "firstFailureAt" TIMESTAMP(3),
    "lastFailureAt" TIMESTAMP(3),
    "lastSuccessAt" TIMESTAMP(3),
    "lastObservedUptimeSeconds" BIGINT,
    "openOutageId" TEXT,
    "lastFailure" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OutageMonitorState_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CompensationOperation" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "outageId" TEXT,
    "siteId" TEXT NOT NULL,
    "routerId" TEXT,
    "source" "CompensationSource" NOT NULL,
    "status" "CompensationStatus" NOT NULL DEFAULT 'DRAFT',
    "reason" TEXT NOT NULL,
    "selectionScope" JSONB NOT NULL,
    "totalCreditSeconds" INTEGER NOT NULL DEFAULT 0,
    "idempotencyKey" TEXT NOT NULL,
    "initiatedById" TEXT,
    "approvedById" TEXT,
    "approvedAt" TIMESTAMP(3),
    "appliedAt" TIMESTAMP(3),
    "cancelledAt" TIMESTAMP(3),
    "lastError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CompensationOperation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CompensationItem" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "operationId" TEXT NOT NULL,
    "outageId" TEXT,
    "customerId" TEXT NOT NULL,
    "subscriptionId" TEXT NOT NULL,
    "voucherId" TEXT NOT NULL,
    "status" "CompensationStatus" NOT NULL DEFAULT 'DRAFT',
    "entitlementModel" TEXT NOT NULL,
    "creditSeconds" INTEGER NOT NULL,
    "originalExpiresAt" TIMESTAMP(3),
    "proposedExpiresAt" TIMESTAMP(3),
    "originalUptimeLimitSeconds" INTEGER,
    "proposedUptimeLimitSeconds" INTEGER,
    "existingUptimeSeconds" INTEGER,
    "routerAction" JSONB NOT NULL,
    "verification" JSONB,
    "notificationStatus" TEXT NOT NULL DEFAULT 'PENDING',
    "notificationError" TEXT,
    "lastError" TEXT,
    "idempotencyKey" TEXT NOT NULL,
    "appliedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CompensationItem_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "OutageIncident_tenantId_siteId_startedAt_idx" ON "OutageIncident"("tenantId", "siteId", "startedAt");

-- CreateIndex
CREATE INDEX "OutageIncident_tenantId_status_startedAt_idx" ON "OutageIncident"("tenantId", "status", "startedAt");

-- CreateIndex
CREATE INDEX "OutageIncident_routerId_status_idx" ON "OutageIncident"("routerId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "OutageMonitorState_routerId_key" ON "OutageMonitorState"("routerId");

-- CreateIndex
CREATE INDEX "OutageMonitorState_tenantId_consecutiveFailures_idx" ON "OutageMonitorState"("tenantId", "consecutiveFailures");

-- CreateIndex
CREATE INDEX "CompensationOperation_tenantId_status_createdAt_idx" ON "CompensationOperation"("tenantId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "CompensationOperation_tenantId_outageId_idx" ON "CompensationOperation"("tenantId", "outageId");

-- CreateIndex
CREATE UNIQUE INDEX "CompensationOperation_tenantId_idempotencyKey_key" ON "CompensationOperation"("tenantId", "idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "CompensationItem_idempotencyKey_key" ON "CompensationItem"("idempotencyKey");

-- CreateIndex
CREATE INDEX "CompensationItem_tenantId_customerId_createdAt_idx" ON "CompensationItem"("tenantId", "customerId", "createdAt");

-- CreateIndex
CREATE INDEX "CompensationItem_tenantId_status_createdAt_idx" ON "CompensationItem"("tenantId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "CompensationItem_outageId_subscriptionId_idx" ON "CompensationItem"("outageId", "subscriptionId");

-- CreateIndex
CREATE UNIQUE INDEX "CompensationItem_operationId_subscriptionId_key" ON "CompensationItem"("operationId", "subscriptionId");

-- AddForeignKey
ALTER TABLE "OutageIncident" ADD CONSTRAINT "OutageIncident_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OutageIncident" ADD CONSTRAINT "OutageIncident_siteId_fkey" FOREIGN KEY ("siteId") REFERENCES "Site"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OutageIncident" ADD CONSTRAINT "OutageIncident_routerId_fkey" FOREIGN KEY ("routerId") REFERENCES "Router"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OutageIncident" ADD CONSTRAINT "OutageIncident_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "Admin"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OutageIncident" ADD CONSTRAINT "OutageIncident_approvedById_fkey" FOREIGN KEY ("approvedById") REFERENCES "Admin"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OutageMonitorState" ADD CONSTRAINT "OutageMonitorState_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OutageMonitorState" ADD CONSTRAINT "OutageMonitorState_routerId_fkey" FOREIGN KEY ("routerId") REFERENCES "Router"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CompensationOperation" ADD CONSTRAINT "CompensationOperation_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CompensationOperation" ADD CONSTRAINT "CompensationOperation_outageId_fkey" FOREIGN KEY ("outageId") REFERENCES "OutageIncident"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CompensationOperation" ADD CONSTRAINT "CompensationOperation_siteId_fkey" FOREIGN KEY ("siteId") REFERENCES "Site"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CompensationOperation" ADD CONSTRAINT "CompensationOperation_routerId_fkey" FOREIGN KEY ("routerId") REFERENCES "Router"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CompensationOperation" ADD CONSTRAINT "CompensationOperation_initiatedById_fkey" FOREIGN KEY ("initiatedById") REFERENCES "Admin"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CompensationOperation" ADD CONSTRAINT "CompensationOperation_approvedById_fkey" FOREIGN KEY ("approvedById") REFERENCES "Admin"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CompensationItem" ADD CONSTRAINT "CompensationItem_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CompensationItem" ADD CONSTRAINT "CompensationItem_operationId_fkey" FOREIGN KEY ("operationId") REFERENCES "CompensationOperation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CompensationItem" ADD CONSTRAINT "CompensationItem_outageId_fkey" FOREIGN KEY ("outageId") REFERENCES "OutageIncident"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CompensationItem" ADD CONSTRAINT "CompensationItem_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CompensationItem" ADD CONSTRAINT "CompensationItem_subscriptionId_fkey" FOREIGN KEY ("subscriptionId") REFERENCES "Subscription"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CompensationItem" ADD CONSTRAINT "CompensationItem_voucherId_fkey" FOREIGN KEY ("voucherId") REFERENCES "Voucher"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
