-- AlterTable
ALTER TABLE "NetworkDevice" ADD COLUMN     "adoptionStatus" "AdoptionStatus" NOT NULL DEFAULT 'ADOPTED',
ADD COLUMN     "controllerId" TEXT,
ADD COLUMN     "deviceCapabilities" "DeviceCapability"[] DEFAULT ARRAY[]::"DeviceCapability"[],
ADD COLUMN     "deviceRole" "DeviceRole" NOT NULL DEFAULT 'GATEWAY_COMPOSITE',
ADD COLUMN     "encryptedSnmpAuth" TEXT,
ADD COLUMN     "managementIp" TEXT,
ADD COLUMN     "parentDeviceId" TEXT,
ADD COLUMN     "snmpVersion" TEXT,
ADD COLUMN     "uplinkPort" TEXT,
ADD COLUMN     "vendorType" "DeviceVendor" NOT NULL DEFAULT 'MIKROTIK';

-- AlterTable
ALTER TABLE "PppoeAccount" ADD COLUMN     "callerIdMac" TEXT,
ADD COLUMN     "cpeDeviceId" TEXT,
ADD COLUMN     "customerId" TEXT,
ADD COLUMN     "lastRxBytes" BIGINT NOT NULL DEFAULT 0,
ADD COLUMN     "lastSeenAt" TIMESTAMP(3),
ADD COLUMN     "lastTxBytes" BIGINT NOT NULL DEFAULT 0,
ADD COLUMN     "profile" TEXT,
ADD COLUMN     "siteId" TEXT,
ADD COLUMN     "staticIp" TEXT,
ALTER COLUMN "subscriptionId" DROP NOT NULL;

-- AlterTable
ALTER TABLE "Router" ADD COLUMN     "adoptionStatus" "AdoptionStatus" NOT NULL DEFAULT 'ADOPTED',
ADD COLUMN     "capabilities" "DeviceCapability"[] DEFAULT ARRAY['HOTSPOT_GATEWAY', 'WIRELESS_RADIO', 'SECTOR_MONITOR', 'DHCP_ARP', 'CHANGE_PLANS']::"DeviceCapability"[],
ADD COLUMN     "controllerId" TEXT,
ADD COLUMN     "deviceRole" "DeviceRole" NOT NULL DEFAULT 'GATEWAY_COMPOSITE',
ADD COLUMN     "encryptedSnmpAuth" TEXT,
ADD COLUMN     "macAddress" TEXT,
ADD COLUMN     "managementIp" TEXT,
ADD COLUMN     "parentDeviceId" TEXT,
ADD COLUMN     "snmpVersion" TEXT,
ADD COLUMN     "uplinkPort" TEXT,
ADD COLUMN     "vendorType" "DeviceVendor" NOT NULL DEFAULT 'MIKROTIK';

-- CreateTable
CREATE TABLE "NetworkController" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "siteId" TEXT,
    "name" TEXT NOT NULL,
    "controllerType" "ControllerType" NOT NULL,
    "baseUrl" TEXT NOT NULL,
    "externalOrgId" TEXT,
    "authMode" "ControllerAuthMode" NOT NULL,
    "encryptedCredentials" TEXT NOT NULL,
    "status" "RouterStatus" NOT NULL DEFAULT 'PENDING',
    "lastSyncAt" TIMESTAMP(3),
    "lastError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "NetworkController_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SmsDelivery" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "voucherId" TEXT NOT NULL,
    "recipient" TEXT NOT NULL,
    "uniqueKey" TEXT NOT NULL,
    "status" "SmsDeliveryStatus" NOT NULL DEFAULT 'PENDING',
    "provider" TEXT,
    "providerMessageId" TEXT,
    "lastError" TEXT,
    "sentAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SmsDelivery_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "NotificationProviderConfig" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "channel" "NotificationChannel" NOT NULL,
    "provider" "NotificationProvider" NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "encryptedConfig" TEXT NOT NULL,
    "lastTestedAt" TIMESTAMP(3),
    "lastError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "NotificationProviderConfig_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CpeAdoptionCandidate" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "siteId" TEXT NOT NULL,
    "sourceRouterId" TEXT,
    "adoptedDeviceId" TEXT,
    "discoverySource" "CpeDiscoverySource" NOT NULL,
    "macAddress" TEXT NOT NULL,
    "ipAddress" TEXT,
    "detectedVendor" TEXT,
    "hostname" TEXT,
    "ingressInterface" TEXT,
    "pppoeUsername" TEXT,
    "signalDbm" INTEGER,
    "rawMetadata" JSONB NOT NULL DEFAULT '{}',
    "status" "AdoptionStatus" NOT NULL DEFAULT 'DISCOVERED',
    "firstSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CpeAdoptionCandidate_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "NetworkController_tenantId_controllerType_status_idx" ON "NetworkController"("tenantId", "controllerType", "status");

-- CreateIndex
CREATE UNIQUE INDEX "NetworkController_tenantId_name_key" ON "NetworkController"("tenantId", "name");

-- CreateIndex
CREATE INDEX "SmsDelivery_tenantId_status_createdAt_idx" ON "SmsDelivery"("tenantId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "SmsDelivery_voucherId_createdAt_idx" ON "SmsDelivery"("voucherId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "SmsDelivery_tenantId_uniqueKey_key" ON "SmsDelivery"("tenantId", "uniqueKey");

-- CreateIndex
CREATE INDEX "NotificationProviderConfig_tenantId_channel_isActive_isDefa_idx" ON "NotificationProviderConfig"("tenantId", "channel", "isActive", "isDefault");

-- CreateIndex
CREATE UNIQUE INDEX "NotificationProviderConfig_tenantId_channel_provider_key" ON "NotificationProviderConfig"("tenantId", "channel", "provider");

-- CreateIndex
CREATE INDEX "CpeAdoptionCandidate_tenantId_status_lastSeenAt_idx" ON "CpeAdoptionCandidate"("tenantId", "status", "lastSeenAt");

-- CreateIndex
CREATE INDEX "CpeAdoptionCandidate_tenantId_discoverySource_idx" ON "CpeAdoptionCandidate"("tenantId", "discoverySource");

-- CreateIndex
CREATE UNIQUE INDEX "CpeAdoptionCandidate_tenantId_siteId_macAddress_key" ON "CpeAdoptionCandidate"("tenantId", "siteId", "macAddress");

-- CreateIndex
CREATE INDEX "NetworkDevice_tenantId_siteId_deviceRole_idx" ON "NetworkDevice"("tenantId", "siteId", "deviceRole");

-- CreateIndex
CREATE INDEX "NetworkDevice_parentDeviceId_idx" ON "NetworkDevice"("parentDeviceId");

-- CreateIndex
CREATE INDEX "NetworkDevice_controllerId_idx" ON "NetworkDevice"("controllerId");

-- CreateIndex
CREATE INDEX "PppoeAccount_tenantId_siteId_idx" ON "PppoeAccount"("tenantId", "siteId");

-- CreateIndex
CREATE INDEX "PppoeAccount_cpeDeviceId_idx" ON "PppoeAccount"("cpeDeviceId");

-- CreateIndex
CREATE UNIQUE INDEX "PppoeAccount_routerId_username_key" ON "PppoeAccount"("routerId", "username");

-- CreateIndex
CREATE INDEX "Router_tenantId_deviceRole_idx" ON "Router"("tenantId", "deviceRole");

-- CreateIndex
CREATE INDEX "Router_controllerId_idx" ON "Router"("controllerId");

-- AddForeignKey
ALTER TABLE "NetworkDevice" ADD CONSTRAINT "NetworkDevice_controllerId_fkey" FOREIGN KEY ("controllerId") REFERENCES "NetworkController"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NetworkDevice" ADD CONSTRAINT "NetworkDevice_parentDeviceId_fkey" FOREIGN KEY ("parentDeviceId") REFERENCES "NetworkDevice"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NetworkController" ADD CONSTRAINT "NetworkController_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NetworkController" ADD CONSTRAINT "NetworkController_siteId_fkey" FOREIGN KEY ("siteId") REFERENCES "Site"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Router" ADD CONSTRAINT "Router_controllerId_fkey" FOREIGN KEY ("controllerId") REFERENCES "NetworkController"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Router" ADD CONSTRAINT "Router_parentDeviceId_fkey" FOREIGN KEY ("parentDeviceId") REFERENCES "Router"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SmsDelivery" ADD CONSTRAINT "SmsDelivery_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SmsDelivery" ADD CONSTRAINT "SmsDelivery_voucherId_fkey" FOREIGN KEY ("voucherId") REFERENCES "Voucher"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NotificationProviderConfig" ADD CONSTRAINT "NotificationProviderConfig_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PppoeAccount" ADD CONSTRAINT "PppoeAccount_siteId_fkey" FOREIGN KEY ("siteId") REFERENCES "Site"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PppoeAccount" ADD CONSTRAINT "PppoeAccount_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PppoeAccount" ADD CONSTRAINT "PppoeAccount_cpeDeviceId_fkey" FOREIGN KEY ("cpeDeviceId") REFERENCES "NetworkDevice"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CpeAdoptionCandidate" ADD CONSTRAINT "CpeAdoptionCandidate_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CpeAdoptionCandidate" ADD CONSTRAINT "CpeAdoptionCandidate_siteId_fkey" FOREIGN KEY ("siteId") REFERENCES "Site"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CpeAdoptionCandidate" ADD CONSTRAINT "CpeAdoptionCandidate_sourceRouterId_fkey" FOREIGN KEY ("sourceRouterId") REFERENCES "Router"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CpeAdoptionCandidate" ADD CONSTRAINT "CpeAdoptionCandidate_adoptedDeviceId_fkey" FOREIGN KEY ("adoptedDeviceId") REFERENCES "NetworkDevice"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Backwards-compatible SQL backfill for existing MikroTik routers and canonical devices
UPDATE "Router"
SET
  "vendorType" = 'MIKROTIK'::"DeviceVendor",
  "deviceRole" = 'GATEWAY_COMPOSITE'::"DeviceRole",
  "adoptionStatus" = 'ADOPTED'::"AdoptionStatus",
  "capabilities" = ARRAY['HOTSPOT_GATEWAY','WIRELESS_RADIO','SECTOR_MONITOR','DHCP_ARP','CHANGE_PLANS']::"DeviceCapability"[]
WHERE "manufacturer" = 'MIKROTIK'::"DeviceVendor";

UPDATE "NetworkDevice"
SET
  "vendorType" = "vendor",
  "deviceRole" = CASE
    WHEN "type" = 'SWITCH'::"DeviceType" THEN 'SWITCH'::"DeviceRole"
    WHEN "type" = 'ACCESS_POINT'::"DeviceType" THEN 'ACCESS_POINT'::"DeviceRole"
    WHEN "type" = 'CPE'::"DeviceType" THEN 'CPE_BRIDGE'::"DeviceRole"
    ELSE 'GATEWAY_COMPOSITE'::"DeviceRole"
  END,
  "adoptionStatus" = 'ADOPTED'::"AdoptionStatus",
  "deviceCapabilities" = CASE
    WHEN "type" = 'ROUTER'::"DeviceType" AND "vendor" = 'MIKROTIK'::"DeviceVendor" THEN
      ARRAY['HOTSPOT_GATEWAY','WIRELESS_RADIO','SECTOR_MONITOR','DHCP_ARP','CHANGE_PLANS']::"DeviceCapability"[]
    WHEN "type" = 'SWITCH'::"DeviceType" THEN
      ARRAY['L2_SWITCH','SNMP_POLL']::"DeviceCapability"[]
    WHEN "type" = 'ACCESS_POINT'::"DeviceType" THEN
      ARRAY['WIRELESS_AP','SNMP_POLL']::"DeviceCapability"[]
    WHEN "type" = 'CPE'::"DeviceType" THEN
      ARRAY['BRIDGE_CPE','SNMP_POLL']::"DeviceCapability"[]
    ELSE ARRAY[]::"DeviceCapability"[]
  END;
