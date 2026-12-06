-- CreateEnum
CREATE TYPE "DeviceRoleKind" AS ENUM ('ROUTER', 'INTERNET_GATEWAY', 'ACCESS_POINT', 'SECTOR_ACCESS_POINT', 'HOTSPOT_GATEWAY', 'CAPTIVE_PORTAL_HOST', 'PPPOE_GATEWAY', 'BANDWIDTH_ENFORCER', 'MONITORING_TARGET', 'SWITCH', 'CPE', 'ONU_ONT', 'CONTROLLER');

-- CreateEnum
CREATE TYPE "DeviceCapabilityStatus" AS ENUM ('SUPPORTED', 'DETECTED', 'CONFIGURED', 'OPERATIONAL', 'REQUIRES_SETUP', 'VERIFICATION_PENDING', 'TEMPORARILY_UNREACHABLE', 'PERMISSION_RESTRICTED', 'IMPLEMENTATION_PENDING', 'DEGRADED', 'FAILED', 'UNSUPPORTED');

-- CreateEnum
CREATE TYPE "ActivationCheckStatus" AS ENUM ('NOT_CONFIGURED', 'CONFIGURATION_REQUIRED', 'CONFIGURED', 'VERIFICATION_PENDING', 'OPERATIONAL_TEST_VERIFIED', 'PRODUCTION_READY', 'DEGRADED', 'FAILED', 'UNSUPPORTED');

-- CreateEnum
CREATE TYPE "PortalTemplateVersionStatus" AS ENUM ('DRAFT', 'VALIDATED', 'READY_FOR_DEPLOYMENT', 'DEPLOYED', 'SUPERSEDED', 'ROLLED_BACK', 'FAILED');

-- CreateTable
CREATE TABLE "DeviceRoleAssignment" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "deviceId" TEXT NOT NULL,
    "role" "DeviceRoleKind" NOT NULL,
    "status" "DeviceCapabilityStatus" NOT NULL,
    "source" TEXT NOT NULL,
    "evidence" JSONB NOT NULL DEFAULT '{}',
    "detectedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "verifiedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DeviceRoleAssignment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DeviceCapabilityState" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "deviceId" TEXT NOT NULL,
    "capability" TEXT NOT NULL,
    "status" "DeviceCapabilityStatus" NOT NULL,
    "supported" BOOLEAN NOT NULL DEFAULT false,
    "configured" BOOLEAN NOT NULL DEFAULT false,
    "operational" BOOLEAN NOT NULL DEFAULT false,
    "source" TEXT NOT NULL,
    "evidence" JSONB NOT NULL DEFAULT '{}',
    "checkedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DeviceCapabilityState_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DeviceActivationCheck" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "deviceId" TEXT NOT NULL,
    "checkKey" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "status" "ActivationCheckStatus" NOT NULL,
    "details" TEXT NOT NULL,
    "actionPath" TEXT,
    "evidence" JSONB NOT NULL DEFAULT '{}',
    "checkedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "confirmedById" TEXT,
    "confirmedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DeviceActivationCheck_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CaptivePortalTemplate" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "deviceId" TEXT,
    "name" TEXT NOT NULL,
    "hotspotServerName" TEXT,
    "config" JSONB NOT NULL,
    "activeVersionNumber" INTEGER,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CaptivePortalTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CaptivePortalTemplateVersion" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "templateId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "status" "PortalTemplateVersionStatus" NOT NULL DEFAULT 'DRAFT',
    "config" JSONB NOT NULL,
    "files" JSONB NOT NULL,
    "checksum" TEXT NOT NULL,
    "validation" JSONB NOT NULL DEFAULT '{}',
    "createdById" TEXT NOT NULL,
    "deployedAt" TIMESTAMP(3),
    "deployment" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CaptivePortalTemplateVersion_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "DeviceRoleAssignment_tenantId_role_status_idx" ON "DeviceRoleAssignment"("tenantId", "role", "status");

-- CreateIndex
CREATE UNIQUE INDEX "DeviceRoleAssignment_deviceId_role_key" ON "DeviceRoleAssignment"("deviceId", "role");

-- CreateIndex
CREATE INDEX "DeviceCapabilityState_tenantId_capability_status_idx" ON "DeviceCapabilityState"("tenantId", "capability", "status");

-- CreateIndex
CREATE UNIQUE INDEX "DeviceCapabilityState_deviceId_capability_key" ON "DeviceCapabilityState"("deviceId", "capability");

-- CreateIndex
CREATE INDEX "DeviceActivationCheck_tenantId_status_checkedAt_idx" ON "DeviceActivationCheck"("tenantId", "status", "checkedAt");

-- CreateIndex
CREATE UNIQUE INDEX "DeviceActivationCheck_deviceId_checkKey_key" ON "DeviceActivationCheck"("deviceId", "checkKey");

-- CreateIndex
CREATE INDEX "CaptivePortalTemplate_tenantId_deviceId_idx" ON "CaptivePortalTemplate"("tenantId", "deviceId");

-- CreateIndex
CREATE UNIQUE INDEX "CaptivePortalTemplate_tenantId_name_key" ON "CaptivePortalTemplate"("tenantId", "name");

-- CreateIndex
CREATE INDEX "CaptivePortalTemplateVersion_tenantId_status_createdAt_idx" ON "CaptivePortalTemplateVersion"("tenantId", "status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "CaptivePortalTemplateVersion_templateId_version_key" ON "CaptivePortalTemplateVersion"("templateId", "version");

-- AddForeignKey
ALTER TABLE "DeviceRoleAssignment" ADD CONSTRAINT "DeviceRoleAssignment_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DeviceRoleAssignment" ADD CONSTRAINT "DeviceRoleAssignment_deviceId_fkey" FOREIGN KEY ("deviceId") REFERENCES "NetworkDevice"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DeviceCapabilityState" ADD CONSTRAINT "DeviceCapabilityState_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DeviceCapabilityState" ADD CONSTRAINT "DeviceCapabilityState_deviceId_fkey" FOREIGN KEY ("deviceId") REFERENCES "NetworkDevice"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DeviceActivationCheck" ADD CONSTRAINT "DeviceActivationCheck_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DeviceActivationCheck" ADD CONSTRAINT "DeviceActivationCheck_deviceId_fkey" FOREIGN KEY ("deviceId") REFERENCES "NetworkDevice"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CaptivePortalTemplate" ADD CONSTRAINT "CaptivePortalTemplate_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CaptivePortalTemplate" ADD CONSTRAINT "CaptivePortalTemplate_deviceId_fkey" FOREIGN KEY ("deviceId") REFERENCES "NetworkDevice"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CaptivePortalTemplateVersion" ADD CONSTRAINT "CaptivePortalTemplateVersion_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CaptivePortalTemplateVersion" ADD CONSTRAINT "CaptivePortalTemplateVersion_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "CaptivePortalTemplate"("id") ON DELETE CASCADE ON UPDATE CASCADE;
