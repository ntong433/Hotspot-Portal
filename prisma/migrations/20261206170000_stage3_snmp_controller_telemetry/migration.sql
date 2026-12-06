-- Stage 3: Add durable job types for SNMP polling and Vendor Controller sync,
-- plus bounded DeviceTelemetrySample table for non-MikroTik / multi-vendor telemetry.

ALTER TYPE "JobType" ADD VALUE IF NOT EXISTS 'SYNC_SNMP_DEVICES';
ALTER TYPE "JobType" ADD VALUE IF NOT EXISTS 'SYNC_CONTROLLER';

CREATE TABLE IF NOT EXISTS "DeviceTelemetrySample" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "deviceId" TEXT NOT NULL,
    "source" TEXT NOT NULL DEFAULT 'SNMP',
    "reachable" BOOLEAN NOT NULL DEFAULT true,
    "latencyMs" INTEGER,
    "sysName" TEXT,
    "sysDescr" TEXT,
    "uptimeSeconds" BIGINT,
    "connectedClients" INTEGER,
    "interfaceMetrics" JSONB NOT NULL DEFAULT '[]',
    "wirelessMetrics" JSONB NOT NULL DEFAULT '{}',
    "rawMetrics" JSONB NOT NULL DEFAULT '{}',
    "lastError" TEXT,
    "capturedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DeviceTelemetrySample_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "DeviceTelemetrySample_tenantId_deviceId_capturedAt_idx"
    ON "DeviceTelemetrySample"("tenantId", "deviceId", "capturedAt");

CREATE INDEX IF NOT EXISTS "DeviceTelemetrySample_tenantId_capturedAt_idx"
    ON "DeviceTelemetrySample"("tenantId", "capturedAt");

ALTER TABLE "DeviceTelemetrySample"
    DROP CONSTRAINT IF EXISTS "DeviceTelemetrySample_tenantId_fkey";
ALTER TABLE "DeviceTelemetrySample"
    ADD CONSTRAINT "DeviceTelemetrySample_tenantId_fkey"
    FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "DeviceTelemetrySample"
    DROP CONSTRAINT IF EXISTS "DeviceTelemetrySample_deviceId_fkey";
ALTER TABLE "DeviceTelemetrySample"
    ADD CONSTRAINT "DeviceTelemetrySample_deviceId_fkey"
    FOREIGN KEY ("deviceId") REFERENCES "NetworkDevice"("id") ON DELETE CASCADE ON UPDATE CASCADE;
