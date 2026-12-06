BEGIN;

ALTER TYPE "JobType" ADD VALUE 'SEND_VOUCHER_EMAIL';
ALTER TYPE "JobType" ADD VALUE 'SYNC_MONITORING';

CREATE TYPE "EmailDeliveryStatus" AS ENUM ('PENDING', 'SENDING', 'SENT', 'FAILED');

ALTER TABLE "TenantPaymentCredential"
  ADD COLUMN "healthStatus" TEXT NOT NULL DEFAULT 'NOT_TESTED',
  ADD COLUMN "lastWebhookAt" TIMESTAMP(3),
  ADD COLUMN "lastError" TEXT;

ALTER TABLE "Payment" ADD COLUMN "merchantCredentialId" TEXT;

CREATE TABLE "TenantEmailCredential" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "enabled" BOOLEAN NOT NULL DEFAULT false,
  "host" TEXT NOT NULL,
  "port" INTEGER NOT NULL,
  "security" TEXT NOT NULL DEFAULT 'STARTTLS',
  "senderEmail" TEXT NOT NULL,
  "senderName" TEXT NOT NULL,
  "username" TEXT,
  "encryptedPassword" TEXT,
  "sendCredentials" BOOLEAN NOT NULL DEFAULT true,
  "healthStatus" TEXT NOT NULL DEFAULT 'NOT_TESTED',
  "lastValidatedAt" TIMESTAMP(3),
  "lastError" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "TenantEmailCredential_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "EmailDelivery" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "voucherId" TEXT NOT NULL,
  "recipient" TEXT NOT NULL,
  "subject" TEXT NOT NULL,
  "uniqueKey" TEXT NOT NULL,
  "status" "EmailDeliveryStatus" NOT NULL DEFAULT 'PENDING',
  "providerMessageId" TEXT,
  "lastError" TEXT,
  "sentAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "EmailDelivery_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "RouterMetricSample" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "routerId" TEXT NOT NULL,
  "cpuLoadPercent" INTEGER,
  "totalMemoryBytes" BIGINT,
  "freeMemoryBytes" BIGINT,
  "totalStorageBytes" BIGINT,
  "freeStorageBytes" BIGINT,
  "uptimeSeconds" BIGINT,
  "temperatureC" DOUBLE PRECISION,
  "supplyVoltage" DOUBLE PRECISION,
  "rxBytes" BIGINT NOT NULL DEFAULT 0,
  "txBytes" BIGINT NOT NULL DEFAULT 0,
  "wirelessClientCount" INTEGER NOT NULL DEFAULT 0,
  "apiLatencyMs" INTEGER,
  "radioMetrics" JSONB NOT NULL DEFAULT '[]',
  "clientMetrics" JSONB NOT NULL DEFAULT '[]',
  "healthMetrics" JSONB NOT NULL DEFAULT '{}',
  "capturedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "RouterMetricSample_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "TenantEmailCredential_tenantId_key" ON "TenantEmailCredential"("tenantId");
CREATE UNIQUE INDEX "EmailDelivery_tenantId_uniqueKey_key" ON "EmailDelivery"("tenantId", "uniqueKey");
CREATE INDEX "EmailDelivery_tenantId_status_createdAt_idx" ON "EmailDelivery"("tenantId", "status", "createdAt");
CREATE INDEX "EmailDelivery_voucherId_createdAt_idx" ON "EmailDelivery"("voucherId", "createdAt");
CREATE INDEX "RouterMetricSample_tenantId_routerId_capturedAt_idx" ON "RouterMetricSample"("tenantId", "routerId", "capturedAt");
CREATE INDEX "Payment_merchantCredentialId_idx" ON "Payment"("merchantCredentialId");

ALTER TABLE "Payment" ADD CONSTRAINT "Payment_merchantCredentialId_fkey" FOREIGN KEY ("merchantCredentialId") REFERENCES "TenantPaymentCredential"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "TenantEmailCredential" ADD CONSTRAINT "TenantEmailCredential_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "EmailDelivery" ADD CONSTRAINT "EmailDelivery_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "EmailDelivery" ADD CONSTRAINT "EmailDelivery_voucherId_fkey" FOREIGN KEY ("voucherId") REFERENCES "Voucher"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "RouterMetricSample" ADD CONSTRAINT "RouterMetricSample_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "RouterMetricSample" ADD CONSTRAINT "RouterMetricSample_routerId_fkey" FOREIGN KEY ("routerId") REFERENCES "Router"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "TenantEmailCredential" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "TenantEmailCredential_tenant_isolation" ON "TenantEmailCredential" USING ("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')) WITH CHECK ("tenantId" = NULLIF(current_setting('app.tenant_id', true), ''));
ALTER TABLE "EmailDelivery" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "EmailDelivery_tenant_isolation" ON "EmailDelivery" USING ("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')) WITH CHECK ("tenantId" = NULLIF(current_setting('app.tenant_id', true), ''));
ALTER TABLE "RouterMetricSample" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "RouterMetricSample_tenant_isolation" ON "RouterMetricSample" USING ("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')) WITH CHECK ("tenantId" = NULLIF(current_setting('app.tenant_id', true), ''));

COMMIT;
