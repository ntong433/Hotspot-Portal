BEGIN;

-- CreateEnum
CREATE TYPE "PlatformRole" AS ENUM ('SUPER_ADMIN', 'SUPPORT', 'BILLING', 'READ_ONLY');

-- CreateEnum
CREATE TYPE "TenantRole" AS ENUM ('OWNER', 'ADMINISTRATOR', 'NETWORK_ENGINEER', 'BILLING_FINANCE', 'CUSTOMER_SUPPORT', 'READ_ONLY');

-- CreateEnum
CREATE TYPE "TenantStatus" AS ENUM ('TRIAL', 'ACTIVE', 'SUSPENDED', 'CLOSED');

-- CreateEnum
CREATE TYPE "DeploymentMode" AS ENUM ('CLOUD_SAAS', 'PRIVATE_SELF_HOSTED');

-- CreateEnum
CREATE TYPE "ServiceType" AS ENUM ('HOTSPOT', 'PPPOE');

-- CreateEnum
CREATE TYPE "DeviceType" AS ENUM ('ROUTER', 'SWITCH', 'ACCESS_POINT', 'CPE', 'ONU_ONT', 'CONTROLLER');

-- CreateEnum
CREATE TYPE "DeviceVendor" AS ENUM ('MIKROTIK', 'UBIQUITI', 'UNIFI', 'TP_LINK_OMADA', 'GENERIC');

-- CreateEnum
CREATE TYPE "ConnectorStatus" AS ENUM ('PENDING', 'ONLINE', 'OFFLINE', 'REVOKED');

-- CreateEnum
CREATE TYPE "OnboardingMethod" AS ENUM ('ROUTEROS_SCRIPT', 'EXISTING_API_CREDENTIALS');

-- CreateEnum
CREATE TYPE "OnboardingStatus" AS ENUM ('DRAFT', 'PREFLIGHT_BLOCKED', 'SCRIPT_READY', 'AWAITING_IMPORT', 'VERIFYING', 'CONNECTED', 'FAILED');

-- CreateEnum
CREATE TYPE "RouterCredentialPurpose" AS ENUM ('DISCOVERY', 'PROVISIONING');

-- CreateEnum
CREATE TYPE "RouterServiceIntent" AS ENUM ('HOTSPOT', 'PPPOE', 'COMBINED');

-- CreateEnum
CREATE TYPE "CpeAdoptionMethod" AS ENUM ('TR069_CWMP', 'TR369_USP', 'VENDOR_CONTROLLER', 'DIRECT_API', 'DIRECT_SSH');

-- CreateEnum
CREATE TYPE "AdoptionStatus" AS ENUM ('PENDING', 'DISCOVERING', 'VALIDATING', 'READY_FOR_REVIEW', 'APPLYING', 'ADOPTED', 'FAILED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "SaasSubscriptionStatus" AS ENUM ('TRIAL', 'ACTIVE', 'PAST_DUE', 'SUSPENDED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "SaasInvoiceStatus" AS ENUM ('DRAFT', 'OPEN', 'PAID', 'VOID', 'UNCOLLECTIBLE');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "JobType" ADD VALUE 'VERIFY_ROUTER_ONBOARDING';
ALTER TYPE "JobType" ADD VALUE 'CONNECTOR_COMMAND';

-- DropIndex
DROP INDEX "AdminSession_adminId_expiresAt_idx";

-- DropIndex
DROP INDEX "AuditLog_createdAt_idx";

-- DropIndex
DROP INDEX "AuditLog_resourceType_resourceId_idx";

-- DropIndex
DROP INDEX "Customer_email_key";

-- DropIndex
DROP INDEX "Customer_lastName_firstName_idx";

-- DropIndex
DROP INDEX "Customer_phone_key";

-- DropIndex
DROP INDEX "CustomerSession_customerId_expiresAt_idx";

-- DropIndex
DROP INDEX "HotspotSession_username_active_idx";

-- DropIndex
DROP INDEX "Job_lockedAt_idx";

-- DropIndex
DROP INDEX "Job_status_runAt_idx";

-- DropIndex
DROP INDEX "Job_uniqueKey_key";

-- DropIndex
DROP INDEX "Order_customerId_createdAt_idx";

-- DropIndex
DROP INDEX "Order_status_createdAt_idx";

-- DropIndex
DROP INDEX "Payment_orderId_status_idx";

-- DropIndex
DROP INDEX "PaystackEvent_reference_idx";

-- DropIndex
DROP INDEX "Plan_slug_key";

-- DropIndex
DROP INDEX "Router_status_idx";

-- DropIndex
DROP INDEX "RouterChangePlan_routerId_status_idx";

-- DropIndex
DROP INDEX "RouterInterface_routerId_name_idx";

-- DropIndex
DROP INDEX "RouterSnapshot_routerId_collectedAt_idx";

-- DropIndex
DROP INDEX "Subscription_customerId_createdAt_idx";

-- DropIndex
DROP INDEX "Subscription_status_expiresAt_idx";

-- DropIndex
DROP INDEX "SubscriptionRenewal_subscriptionId_createdAt_idx";

-- DropIndex
DROP INDEX "TrialAccount_fingerprint_status_idx";

-- DropIndex
DROP INDEX "TrialAccount_macAddress_status_idx";

-- DropIndex
DROP INDEX "TrialAccount_username_key";

-- DropIndex
DROP INDEX "UsageSnapshot_routerId_capturedAt_idx";

-- DropIndex
DROP INDEX "UsageSnapshot_subscriptionId_capturedAt_idx";

-- DropIndex
DROP INDEX "Voucher_username_key";

-- AlterTable
ALTER TABLE "Admin" ADD COLUMN "platformRole" "PlatformRole";

-- AlterTable
ALTER TABLE "AdminSession" ADD COLUMN     "tenantId" TEXT;

-- AlterTable
ALTER TABLE "AuditLog" ADD COLUMN     "tenantId" TEXT;

-- AlterTable
ALTER TABLE "Customer" ADD COLUMN     "tenantId" TEXT;

-- AlterTable
ALTER TABLE "CustomerSession" ADD COLUMN     "tenantId" TEXT;

-- AlterTable
ALTER TABLE "HotspotSession" ADD COLUMN     "tenantId" TEXT;

-- AlterTable
ALTER TABLE "Job" ADD COLUMN     "connectorId" TEXT,
ADD COLUMN     "tenantId" TEXT;

-- AlterTable
ALTER TABLE "Order" ADD COLUMN     "tenantId" TEXT;

-- AlterTable
ALTER TABLE "Payment" ADD COLUMN     "tenantId" TEXT;

-- AlterTable
ALTER TABLE "PaystackEvent" ADD COLUMN     "tenantId" TEXT;

-- AlterTable
ALTER TABLE "Plan" ADD COLUMN     "serviceType" "ServiceType" NOT NULL DEFAULT 'HOTSPOT',
ADD COLUMN     "tenantId" TEXT;

-- AlterTable
ALTER TABLE "Router" ADD COLUMN     "deviceId" TEXT,
ADD COLUMN     "encryptedCaPem" TEXT,
ADD COLUMN     "manufacturer" "DeviceVendor" NOT NULL DEFAULT 'MIKROTIK',
ADD COLUMN     "siteId" TEXT,
ADD COLUMN     "tenantId" TEXT,
ALTER COLUMN "encryptedPassword" DROP NOT NULL;

-- AlterTable
ALTER TABLE "RouterBackup" ADD COLUMN     "tenantId" TEXT;

-- AlterTable
ALTER TABLE "RouterChangeItem" ADD COLUMN     "tenantId" TEXT;

-- AlterTable
ALTER TABLE "RouterChangePlan" ADD COLUMN     "tenantId" TEXT;

-- AlterTable
ALTER TABLE "RouterInterface" ADD COLUMN     "tenantId" TEXT;

-- AlterTable
ALTER TABLE "RouterSnapshot" ADD COLUMN     "tenantId" TEXT;

-- AlterTable
ALTER TABLE "Subscription" ADD COLUMN     "serviceType" "ServiceType" NOT NULL DEFAULT 'HOTSPOT',
ADD COLUMN     "tenantId" TEXT;

-- AlterTable
ALTER TABLE "SubscriptionRenewal" ADD COLUMN     "tenantId" TEXT;

-- AlterTable
ALTER TABLE "SystemSetting" DROP CONSTRAINT "SystemSetting_pkey",
ADD COLUMN     "id" TEXT,
ADD COLUMN     "tenantId" TEXT;

-- AlterTable
ALTER TABLE "TrialAccount" ADD COLUMN     "tenantId" TEXT;

-- AlterTable
ALTER TABLE "UsageSnapshot" ADD COLUMN     "tenantId" TEXT;

-- AlterTable
ALTER TABLE "Voucher" ADD COLUMN     "tenantId" TEXT;

-- CreateTable
CREATE TABLE "Tenant" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "legalName" TEXT,
    "status" "TenantStatus" NOT NULL DEFAULT 'TRIAL',
    "deploymentMode" "DeploymentMode" NOT NULL DEFAULT 'CLOUD_SAAS',
    "trialEndsAt" TIMESTAMP(3),
    "suspendedAt" TIMESTAMP(3),
    "supportEmail" TEXT,
    "supportPhone" TEXT,
    "primaryColor" TEXT NOT NULL DEFAULT '#0d6efd',
    "logoUrl" TEXT,
    "featureEntitlements" JSONB NOT NULL DEFAULT '{}',
    "usageLimits" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Tenant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TenantMembership" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT,
    "adminId" TEXT NOT NULL,
    "role" "TenantRole" NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TenantMembership_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Site" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT,
    "name" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "description" TEXT,
    "address" TEXT,
    "timezone" TEXT NOT NULL DEFAULT 'Africa/Lagos',
    "latitude" DECIMAL(9,6),
    "longitude" DECIMAL(9,6),
    "managementCidrs" TEXT[],
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Site_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SiteConnector" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT,
    "siteId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "status" "ConnectorStatus" NOT NULL DEFAULT 'PENDING',
    "tokenHash" TEXT,
    "certificateSubject" TEXT,
    "version" TEXT,
    "capabilities" JSONB NOT NULL DEFAULT '[]',
    "lastHeartbeatAt" TIMESTAMP(3),
    "lastRemoteAddress" TEXT,
    "credentialRotatedAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SiteConnector_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "NetworkDevice" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT,
    "siteId" TEXT NOT NULL,
    "connectorId" TEXT,
    "name" TEXT NOT NULL,
    "type" "DeviceType" NOT NULL,
    "vendor" "DeviceVendor" NOT NULL,
    "model" TEXT,
    "serialNumber" TEXT,
    "macAddress" TEXT,
    "managementAddress" TEXT,
    "managementProtocol" TEXT,
    "firmwareVersion" TEXT,
    "operatingState" "RouterStatus" NOT NULL DEFAULT 'PENDING',
    "capabilities" JSONB NOT NULL DEFAULT '[]',
    "limitations" JSONB NOT NULL DEFAULT '[]',
    "lastSeenAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "NetworkDevice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RouterOnboarding" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT,
    "siteId" TEXT NOT NULL,
    "routerId" TEXT NOT NULL,
    "connectorId" TEXT,
    "createdById" TEXT NOT NULL,
    "method" "OnboardingMethod" NOT NULL,
    "serviceIntent" "RouterServiceIntent" NOT NULL,
    "managementMethod" TEXT NOT NULL DEFAULT 'HTTPS_REST',
    "managementAddress" TEXT NOT NULL,
    "authorizedSourceCidr" TEXT NOT NULL,
    "reportedRouterOs" TEXT,
    "minimumRouterOs" TEXT NOT NULL,
    "securityBaseline" TEXT NOT NULL,
    "status" "OnboardingStatus" NOT NULL DEFAULT 'DRAFT',
    "preflight" JSONB NOT NULL,
    "recoveryInstructions" TEXT NOT NULL,
    "verifiedAt" TIMESTAMP(3),
    "lastError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RouterOnboarding_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RouterOnboardingScript" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT,
    "onboardingId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "checksum" TEXT NOT NULL,
    "encryptedScript" TEXT NOT NULL,
    "changePreview" JSONB NOT NULL,
    "downloadedAt" TIMESTAMP(3),
    "confirmedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RouterOnboardingScript_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RouterCredential" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "routerId" TEXT NOT NULL,
    "purpose" "RouterCredentialPurpose" NOT NULL,
    "username" TEXT NOT NULL,
    "encryptedPassword" TEXT NOT NULL,
    "encryptedCaPem" TEXT,
    "certificatePin" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "rotatedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RouterCredential_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TenantPaymentCredential" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT,
    "provider" TEXT NOT NULL DEFAULT 'PAYSTACK',
    "mode" TEXT NOT NULL DEFAULT 'test',
    "encryptedSecretKey" TEXT NOT NULL,
    "publicKey" TEXT,
    "webhookSecretVersion" INTEGER NOT NULL DEFAULT 1,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "lastValidatedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TenantPaymentCredential_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SaasPlan" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "priceKobo" INTEGER NOT NULL,
    "billingInterval" TEXT NOT NULL DEFAULT 'MONTHLY',
    "featureEntitlements" JSONB NOT NULL DEFAULT '{}',
    "usageLimits" JSONB NOT NULL DEFAULT '{}',
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SaasPlan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SaasSubscription" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT,
    "saasPlanId" TEXT NOT NULL,
    "status" "SaasSubscriptionStatus" NOT NULL DEFAULT 'TRIAL',
    "trialEndsAt" TIMESTAMP(3),
    "currentPeriodStart" TIMESTAMP(3) NOT NULL,
    "currentPeriodEnd" TIMESTAMP(3) NOT NULL,
    "cancelledAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SaasSubscription_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SaasInvoice" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT,
    "subscriptionId" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "status" "SaasInvoiceStatus" NOT NULL DEFAULT 'DRAFT',
    "amountKobo" INTEGER NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'NGN',
    "periodStart" TIMESTAMP(3) NOT NULL,
    "periodEnd" TIMESTAMP(3) NOT NULL,
    "dueAt" TIMESTAMP(3) NOT NULL,
    "paidAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SaasInvoice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SaasPayment" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT,
    "invoiceId" TEXT NOT NULL,
    "provider" TEXT NOT NULL DEFAULT 'PAYSTACK',
    "providerReference" TEXT NOT NULL,
    "status" "PaymentStatus" NOT NULL DEFAULT 'INITIALIZED',
    "amountKobo" INTEGER NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'NGN',
    "paidAt" TIMESTAMP(3),
    "rawVerification" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SaasPayment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RadiusNas" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT,
    "siteId" TEXT NOT NULL,
    "routerId" TEXT,
    "name" TEXT NOT NULL,
    "nasIdentifier" TEXT NOT NULL,
    "ipAddress" TEXT NOT NULL,
    "encryptedSecret" TEXT NOT NULL,
    "coaPort" INTEGER NOT NULL DEFAULT 3799,
    "accountingPort" INTEGER NOT NULL DEFAULT 1813,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "lastSeenAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RadiusNas_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PppoeAccount" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT,
    "subscriptionId" TEXT NOT NULL,
    "radiusNasId" TEXT,
    "routerId" TEXT,
    "username" TEXT NOT NULL,
    "encryptedPassword" TEXT NOT NULL,
    "framedIpAddress" TEXT,
    "framedIpv6Prefix" TEXT,
    "simultaneousUse" INTEGER NOT NULL DEFAULT 1,
    "status" "SubscriptionStatus" NOT NULL DEFAULT 'PENDING',
    "lastAccountingAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PppoeAccount_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CpeDevice" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT,
    "siteId" TEXT NOT NULL,
    "networkDeviceId" TEXT NOT NULL,
    "customerId" TEXT,
    "adoptionMethod" "CpeAdoptionMethod" NOT NULL,
    "provisioningId" TEXT,
    "online" BOOLEAN NOT NULL DEFAULT false,
    "lastContactAt" TIMESTAMP(3),
    "wanIp" TEXT,
    "signalMetrics" JSONB,
    "configVersion" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CpeDevice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CpeAdoption" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT,
    "siteId" TEXT NOT NULL,
    "cpeDeviceId" TEXT,
    "method" "CpeAdoptionMethod" NOT NULL,
    "status" "AdoptionStatus" NOT NULL DEFAULT 'PENDING',
    "ownershipVerifiedAt" TIMESTAMP(3),
    "supportedCapabilities" JSONB NOT NULL DEFAULT '[]',
    "reviewedTemplate" JSONB,
    "lastError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CpeAdoption_pkey" PRIMARY KEY ("id")
);

-- Backfill the original Bonny deployment into the first tenant and site before constraints are enforced.
INSERT INTO "Tenant" (
  "id", "slug", "name", "legalName", "status", "deploymentMode", "supportEmail",
  "supportPhone", "featureEntitlements", "usageLimits", "createdAt", "updatedAt"
) VALUES (
  'tenant_bonny_pilot', 'bonny-pilot', 'JayTech Bonny ISP', 'JayTech',
  'ACTIVE', 'PRIVATE_SELF_HOSTED', 'support@jaytech.local', '+2348012345678',
  '{"hotspot":true,"routerOnboarding":true,"pppoe":false,"cpeManagement":false}'::jsonb,
  '{"sites":5,"routers":25,"customers":10000}'::jsonb, NOW(), NOW()
);

INSERT INTO "Site" (
  "id", "tenantId", "name", "code", "description", "address", "timezone",
  "managementCidrs", "active", "createdAt", "updatedAt"
) VALUES (
  'site_water_well_8', 'tenant_bonny_pilot', 'Water Well 8 — Main Sector',
  'WW8-MAIN', 'First Starlink-powered mANTBox pilot site', 'Bonny Island, Nigeria',
  'Africa/Lagos', ARRAY['127.0.0.1/32','100.64.0.0/10']::TEXT[], true, NOW(), NOW()
);

UPDATE "Admin"
SET "platformRole" = CASE WHEN "role" = 'SUPER_ADMIN'::"AdminRole" THEN 'SUPER_ADMIN'::"PlatformRole" ELSE NULL END;

INSERT INTO "TenantMembership" ("id", "tenantId", "adminId", "role", "active", "createdAt", "updatedAt")
SELECT
  'membership_' || md5("id" || ':tenant_bonny_pilot'),
  'tenant_bonny_pilot',
  "id",
  CASE "role"
    WHEN 'SUPER_ADMIN'::"AdminRole" THEN 'OWNER'::"TenantRole"
    WHEN 'NETWORK_ADMIN'::"AdminRole" THEN 'NETWORK_ENGINEER'::"TenantRole"
    WHEN 'BILLING_ADMIN'::"AdminRole" THEN 'BILLING_FINANCE'::"TenantRole"
    WHEN 'SUPPORT_AGENT'::"AdminRole" THEN 'CUSTOMER_SUPPORT'::"TenantRole"
    ELSE 'READ_ONLY'::"TenantRole"
  END,
  "active", NOW(), NOW()
FROM "Admin";

UPDATE "AdminSession" SET "tenantId" = 'tenant_bonny_pilot';
UPDATE "AuditLog" SET "tenantId" = 'tenant_bonny_pilot';
UPDATE "Customer" SET "tenantId" = 'tenant_bonny_pilot';
UPDATE "CustomerSession" SET "tenantId" = 'tenant_bonny_pilot';
UPDATE "HotspotSession" SET "tenantId" = 'tenant_bonny_pilot';
UPDATE "Job" SET "tenantId" = 'tenant_bonny_pilot';
UPDATE "Order" SET "tenantId" = 'tenant_bonny_pilot';
UPDATE "Payment" SET "tenantId" = 'tenant_bonny_pilot';
UPDATE "PaystackEvent" SET "tenantId" = 'tenant_bonny_pilot';
UPDATE "Plan" SET "tenantId" = 'tenant_bonny_pilot';
UPDATE "Router" SET "tenantId" = 'tenant_bonny_pilot', "siteId" = 'site_water_well_8';
UPDATE "RouterBackup" SET "tenantId" = 'tenant_bonny_pilot';
UPDATE "RouterChangeItem" SET "tenantId" = 'tenant_bonny_pilot';
UPDATE "RouterChangePlan" SET "tenantId" = 'tenant_bonny_pilot';
UPDATE "RouterInterface" SET "tenantId" = 'tenant_bonny_pilot';
UPDATE "RouterSnapshot" SET "tenantId" = 'tenant_bonny_pilot';
UPDATE "Subscription" SET "tenantId" = 'tenant_bonny_pilot';
UPDATE "SubscriptionRenewal" SET "tenantId" = 'tenant_bonny_pilot';
UPDATE "SystemSetting" SET "id" = 'setting_' || md5("key"), "tenantId" = 'tenant_bonny_pilot';
UPDATE "TrialAccount" SET "tenantId" = 'tenant_bonny_pilot';
UPDATE "UsageSnapshot" SET "tenantId" = 'tenant_bonny_pilot';
UPDATE "Voucher" SET "tenantId" = 'tenant_bonny_pilot';

INSERT INTO "NetworkDevice" (
  "id", "tenantId", "siteId", "name", "type", "vendor", "model", "serialNumber",
  "managementAddress", "managementProtocol", "firmwareVersion", "operatingState",
  "capabilities", "limitations", "lastSeenAt", "createdAt", "updatedAt"
)
SELECT
  'device_' || "id", "tenantId", "siteId", "name", 'ROUTER'::"DeviceType",
  "manufacturer", "model", "serialNumber", "baseUrl", 'HTTPS_REST',
  "firmwareVersion", "status",
  '["monitoring","hotspot","backup","configuration"]'::jsonb, '[]'::jsonb,
  "lastSeenAt", "createdAt", "updatedAt"
FROM "Router";

UPDATE "Router" SET "deviceId" = 'device_' || "id";

ALTER TABLE "Customer" ALTER COLUMN "tenantId" SET NOT NULL;
ALTER TABLE "CustomerSession" ALTER COLUMN "tenantId" SET NOT NULL;
ALTER TABLE "HotspotSession" ALTER COLUMN "tenantId" SET NOT NULL;
ALTER TABLE "Job" ALTER COLUMN "tenantId" SET NOT NULL;
ALTER TABLE "Order" ALTER COLUMN "tenantId" SET NOT NULL;
ALTER TABLE "Payment" ALTER COLUMN "tenantId" SET NOT NULL;
ALTER TABLE "PaystackEvent" ALTER COLUMN "tenantId" SET NOT NULL;
ALTER TABLE "Plan" ALTER COLUMN "tenantId" SET NOT NULL;
ALTER TABLE "Router" ALTER COLUMN "tenantId" SET NOT NULL, ALTER COLUMN "siteId" SET NOT NULL;
ALTER TABLE "RouterBackup" ALTER COLUMN "tenantId" SET NOT NULL;
ALTER TABLE "RouterChangeItem" ALTER COLUMN "tenantId" SET NOT NULL;
ALTER TABLE "RouterChangePlan" ALTER COLUMN "tenantId" SET NOT NULL;
ALTER TABLE "RouterInterface" ALTER COLUMN "tenantId" SET NOT NULL;
ALTER TABLE "RouterSnapshot" ALTER COLUMN "tenantId" SET NOT NULL;
ALTER TABLE "Subscription" ALTER COLUMN "tenantId" SET NOT NULL;
ALTER TABLE "SubscriptionRenewal" ALTER COLUMN "tenantId" SET NOT NULL;
ALTER TABLE "SystemSetting" ALTER COLUMN "id" SET NOT NULL, ALTER COLUMN "tenantId" SET NOT NULL;
ALTER TABLE "SystemSetting" ADD CONSTRAINT "SystemSetting_pkey" PRIMARY KEY ("id");
ALTER TABLE "TrialAccount" ALTER COLUMN "tenantId" SET NOT NULL;
ALTER TABLE "UsageSnapshot" ALTER COLUMN "tenantId" SET NOT NULL;
ALTER TABLE "Voucher" ALTER COLUMN "tenantId" SET NOT NULL;

ALTER TABLE "Admin" DROP COLUMN "role";
DROP TYPE "AdminRole";

-- CreateIndex
CREATE UNIQUE INDEX "Tenant_slug_key" ON "Tenant"("slug");

-- CreateIndex
CREATE INDEX "Tenant_status_idx" ON "Tenant"("status");

-- CreateIndex
CREATE INDEX "TenantMembership_adminId_active_idx" ON "TenantMembership"("adminId", "active");

-- CreateIndex
CREATE UNIQUE INDEX "TenantMembership_tenantId_adminId_key" ON "TenantMembership"("tenantId", "adminId");

-- CreateIndex
CREATE INDEX "Site_tenantId_active_idx" ON "Site"("tenantId", "active");

-- CreateIndex
CREATE UNIQUE INDEX "Site_tenantId_code_key" ON "Site"("tenantId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "SiteConnector_tokenHash_key" ON "SiteConnector"("tokenHash");

-- CreateIndex
CREATE INDEX "SiteConnector_tenantId_status_idx" ON "SiteConnector"("tenantId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "SiteConnector_tenantId_siteId_name_key" ON "SiteConnector"("tenantId", "siteId", "name");

-- CreateIndex
CREATE INDEX "NetworkDevice_tenantId_siteId_type_idx" ON "NetworkDevice"("tenantId", "siteId", "type");

-- CreateIndex
CREATE INDEX "NetworkDevice_tenantId_operatingState_idx" ON "NetworkDevice"("tenantId", "operatingState");

-- CreateIndex
CREATE UNIQUE INDEX "NetworkDevice_tenantId_serialNumber_key" ON "NetworkDevice"("tenantId", "serialNumber");

-- CreateIndex
CREATE INDEX "RouterOnboarding_tenantId_status_createdAt_idx" ON "RouterOnboarding"("tenantId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "RouterOnboarding_tenantId_siteId_idx" ON "RouterOnboarding"("tenantId", "siteId");

-- CreateIndex
CREATE INDEX "RouterOnboardingScript_tenantId_createdAt_idx" ON "RouterOnboardingScript"("tenantId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "RouterOnboardingScript_onboardingId_version_key" ON "RouterOnboardingScript"("onboardingId", "version");

-- CreateIndex
CREATE INDEX "RouterCredential_tenantId_purpose_active_idx" ON "RouterCredential"("tenantId", "purpose", "active");

-- CreateIndex
CREATE UNIQUE INDEX "RouterCredential_routerId_purpose_key" ON "RouterCredential"("routerId", "purpose");

-- CreateIndex
CREATE UNIQUE INDEX "TenantPaymentCredential_tenantId_provider_mode_key" ON "TenantPaymentCredential"("tenantId", "provider", "mode");

-- CreateIndex
CREATE UNIQUE INDEX "SaasPlan_code_key" ON "SaasPlan"("code");

-- CreateIndex
CREATE INDEX "SaasSubscription_tenantId_status_idx" ON "SaasSubscription"("tenantId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "SaasInvoice_number_key" ON "SaasInvoice"("number");

-- CreateIndex
CREATE INDEX "SaasInvoice_tenantId_status_dueAt_idx" ON "SaasInvoice"("tenantId", "status", "dueAt");

-- CreateIndex
CREATE UNIQUE INDEX "SaasPayment_providerReference_key" ON "SaasPayment"("providerReference");

-- CreateIndex
CREATE INDEX "SaasPayment_tenantId_invoiceId_status_idx" ON "SaasPayment"("tenantId", "invoiceId", "status");

-- CreateIndex
CREATE INDEX "RadiusNas_tenantId_siteId_idx" ON "RadiusNas"("tenantId", "siteId");

-- CreateIndex
CREATE UNIQUE INDEX "RadiusNas_tenantId_nasIdentifier_key" ON "RadiusNas"("tenantId", "nasIdentifier");

-- CreateIndex
CREATE UNIQUE INDEX "PppoeAccount_subscriptionId_key" ON "PppoeAccount"("subscriptionId");

-- CreateIndex
CREATE INDEX "PppoeAccount_tenantId_status_idx" ON "PppoeAccount"("tenantId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "PppoeAccount_tenantId_username_key" ON "PppoeAccount"("tenantId", "username");

-- CreateIndex
CREATE UNIQUE INDEX "CpeDevice_networkDeviceId_key" ON "CpeDevice"("networkDeviceId");

-- CreateIndex
CREATE INDEX "CpeDevice_tenantId_siteId_online_idx" ON "CpeDevice"("tenantId", "siteId", "online");

-- CreateIndex
CREATE INDEX "CpeAdoption_tenantId_status_createdAt_idx" ON "CpeAdoption"("tenantId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "AdminSession_tenantId_adminId_expiresAt_idx" ON "AdminSession"("tenantId", "adminId", "expiresAt");

-- CreateIndex
CREATE INDEX "AuditLog_tenantId_createdAt_idx" ON "AuditLog"("tenantId", "createdAt");

-- CreateIndex
CREATE INDEX "AuditLog_tenantId_resourceType_resourceId_idx" ON "AuditLog"("tenantId", "resourceType", "resourceId");

-- CreateIndex
CREATE INDEX "Customer_tenantId_lastName_firstName_idx" ON "Customer"("tenantId", "lastName", "firstName");

-- CreateIndex
CREATE UNIQUE INDEX "Customer_tenantId_email_key" ON "Customer"("tenantId", "email");

-- CreateIndex
CREATE UNIQUE INDEX "Customer_tenantId_phone_key" ON "Customer"("tenantId", "phone");

-- CreateIndex
CREATE INDEX "CustomerSession_tenantId_customerId_expiresAt_idx" ON "CustomerSession"("tenantId", "customerId", "expiresAt");

-- CreateIndex
CREATE INDEX "HotspotSession_tenantId_username_active_idx" ON "HotspotSession"("tenantId", "username", "active");

-- CreateIndex
CREATE INDEX "Job_tenantId_status_runAt_idx" ON "Job"("tenantId", "status", "runAt");

-- CreateIndex
CREATE INDEX "Job_tenantId_lockedAt_idx" ON "Job"("tenantId", "lockedAt");

-- CreateIndex
CREATE UNIQUE INDEX "Job_tenantId_uniqueKey_key" ON "Job"("tenantId", "uniqueKey");

-- CreateIndex
CREATE INDEX "Order_tenantId_customerId_createdAt_idx" ON "Order"("tenantId", "customerId", "createdAt");

-- CreateIndex
CREATE INDEX "Order_tenantId_status_createdAt_idx" ON "Order"("tenantId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "Payment_tenantId_orderId_status_idx" ON "Payment"("tenantId", "orderId", "status");

-- CreateIndex
CREATE INDEX "PaystackEvent_tenantId_reference_idx" ON "PaystackEvent"("tenantId", "reference");

-- CreateIndex
CREATE INDEX "Plan_tenantId_serviceType_active_idx" ON "Plan"("tenantId", "serviceType", "active");

-- CreateIndex
CREATE UNIQUE INDEX "Plan_tenantId_slug_key" ON "Plan"("tenantId", "slug");

-- CreateIndex
CREATE UNIQUE INDEX "Router_deviceId_key" ON "Router"("deviceId");

-- CreateIndex
CREATE INDEX "Router_tenantId_siteId_idx" ON "Router"("tenantId", "siteId");

-- CreateIndex
CREATE INDEX "Router_tenantId_status_idx" ON "Router"("tenantId", "status");

-- CreateIndex
CREATE INDEX "RouterChangePlan_tenantId_routerId_status_idx" ON "RouterChangePlan"("tenantId", "routerId", "status");

-- CreateIndex
CREATE INDEX "RouterInterface_tenantId_routerId_name_idx" ON "RouterInterface"("tenantId", "routerId", "name");

-- CreateIndex
CREATE INDEX "RouterSnapshot_tenantId_routerId_collectedAt_idx" ON "RouterSnapshot"("tenantId", "routerId", "collectedAt");

-- CreateIndex
CREATE INDEX "Subscription_tenantId_serviceType_status_expiresAt_idx" ON "Subscription"("tenantId", "serviceType", "status", "expiresAt");

-- CreateIndex
CREATE INDEX "Subscription_tenantId_customerId_createdAt_idx" ON "Subscription"("tenantId", "customerId", "createdAt");

-- CreateIndex
CREATE INDEX "SubscriptionRenewal_tenantId_subscriptionId_createdAt_idx" ON "SubscriptionRenewal"("tenantId", "subscriptionId", "createdAt");

-- CreateIndex
CREATE INDEX "SystemSetting_tenantId_idx" ON "SystemSetting"("tenantId");

-- CreateIndex
CREATE UNIQUE INDEX "SystemSetting_tenantId_key_key" ON "SystemSetting"("tenantId", "key");

-- CreateIndex
CREATE INDEX "TrialAccount_tenantId_fingerprint_status_idx" ON "TrialAccount"("tenantId", "fingerprint", "status");

-- CreateIndex
CREATE INDEX "TrialAccount_tenantId_macAddress_status_idx" ON "TrialAccount"("tenantId", "macAddress", "status");

-- CreateIndex
CREATE UNIQUE INDEX "TrialAccount_tenantId_username_key" ON "TrialAccount"("tenantId", "username");

-- CreateIndex
CREATE INDEX "UsageSnapshot_tenantId_subscriptionId_capturedAt_idx" ON "UsageSnapshot"("tenantId", "subscriptionId", "capturedAt");

-- CreateIndex
CREATE INDEX "UsageSnapshot_tenantId_routerId_capturedAt_idx" ON "UsageSnapshot"("tenantId", "routerId", "capturedAt");

-- CreateIndex
CREATE INDEX "Voucher_tenantId_status_idx" ON "Voucher"("tenantId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "Voucher_tenantId_username_key" ON "Voucher"("tenantId", "username");

-- AddForeignKey
ALTER TABLE "TenantMembership" ADD CONSTRAINT "TenantMembership_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TenantMembership" ADD CONSTRAINT "TenantMembership_adminId_fkey" FOREIGN KEY ("adminId") REFERENCES "Admin"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Site" ADD CONSTRAINT "Site_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SiteConnector" ADD CONSTRAINT "SiteConnector_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SiteConnector" ADD CONSTRAINT "SiteConnector_siteId_fkey" FOREIGN KEY ("siteId") REFERENCES "Site"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NetworkDevice" ADD CONSTRAINT "NetworkDevice_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NetworkDevice" ADD CONSTRAINT "NetworkDevice_siteId_fkey" FOREIGN KEY ("siteId") REFERENCES "Site"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NetworkDevice" ADD CONSTRAINT "NetworkDevice_connectorId_fkey" FOREIGN KEY ("connectorId") REFERENCES "SiteConnector"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Router" ADD CONSTRAINT "Router_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Router" ADD CONSTRAINT "Router_siteId_fkey" FOREIGN KEY ("siteId") REFERENCES "Site"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Router" ADD CONSTRAINT "Router_deviceId_fkey" FOREIGN KEY ("deviceId") REFERENCES "NetworkDevice"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RouterInterface" ADD CONSTRAINT "RouterInterface_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RouterSnapshot" ADD CONSTRAINT "RouterSnapshot_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RouterBackup" ADD CONSTRAINT "RouterBackup_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RouterChangePlan" ADD CONSTRAINT "RouterChangePlan_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RouterChangeItem" ADD CONSTRAINT "RouterChangeItem_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RouterOnboarding" ADD CONSTRAINT "RouterOnboarding_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RouterOnboarding" ADD CONSTRAINT "RouterOnboarding_siteId_fkey" FOREIGN KEY ("siteId") REFERENCES "Site"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RouterOnboarding" ADD CONSTRAINT "RouterOnboarding_routerId_fkey" FOREIGN KEY ("routerId") REFERENCES "Router"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RouterOnboarding" ADD CONSTRAINT "RouterOnboarding_connectorId_fkey" FOREIGN KEY ("connectorId") REFERENCES "SiteConnector"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RouterOnboarding" ADD CONSTRAINT "RouterOnboarding_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "Admin"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RouterOnboardingScript" ADD CONSTRAINT "RouterOnboardingScript_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RouterOnboardingScript" ADD CONSTRAINT "RouterOnboardingScript_onboardingId_fkey" FOREIGN KEY ("onboardingId") REFERENCES "RouterOnboarding"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RouterCredential" ADD CONSTRAINT "RouterCredential_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RouterCredential" ADD CONSTRAINT "RouterCredential_routerId_fkey" FOREIGN KEY ("routerId") REFERENCES "Router"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Customer" ADD CONSTRAINT "Customer_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomerSession" ADD CONSTRAINT "CustomerSession_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Plan" ADD CONSTRAINT "Plan_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Order" ADD CONSTRAINT "Order_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaystackEvent" ADD CONSTRAINT "PaystackEvent_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Voucher" ADD CONSTRAINT "Voucher_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Subscription" ADD CONSTRAINT "Subscription_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SubscriptionRenewal" ADD CONSTRAINT "SubscriptionRenewal_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HotspotSession" ADD CONSTRAINT "HotspotSession_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UsageSnapshot" ADD CONSTRAINT "UsageSnapshot_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TrialAccount" ADD CONSTRAINT "TrialAccount_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AdminSession" ADD CONSTRAINT "AdminSession_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditLog" ADD CONSTRAINT "AuditLog_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SystemSetting" ADD CONSTRAINT "SystemSetting_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Job" ADD CONSTRAINT "Job_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Job" ADD CONSTRAINT "Job_connectorId_fkey" FOREIGN KEY ("connectorId") REFERENCES "SiteConnector"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TenantPaymentCredential" ADD CONSTRAINT "TenantPaymentCredential_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SaasSubscription" ADD CONSTRAINT "SaasSubscription_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SaasSubscription" ADD CONSTRAINT "SaasSubscription_saasPlanId_fkey" FOREIGN KEY ("saasPlanId") REFERENCES "SaasPlan"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SaasInvoice" ADD CONSTRAINT "SaasInvoice_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SaasInvoice" ADD CONSTRAINT "SaasInvoice_subscriptionId_fkey" FOREIGN KEY ("subscriptionId") REFERENCES "SaasSubscription"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SaasPayment" ADD CONSTRAINT "SaasPayment_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SaasPayment" ADD CONSTRAINT "SaasPayment_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "SaasInvoice"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RadiusNas" ADD CONSTRAINT "RadiusNas_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RadiusNas" ADD CONSTRAINT "RadiusNas_siteId_fkey" FOREIGN KEY ("siteId") REFERENCES "Site"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RadiusNas" ADD CONSTRAINT "RadiusNas_routerId_fkey" FOREIGN KEY ("routerId") REFERENCES "Router"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PppoeAccount" ADD CONSTRAINT "PppoeAccount_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PppoeAccount" ADD CONSTRAINT "PppoeAccount_subscriptionId_fkey" FOREIGN KEY ("subscriptionId") REFERENCES "Subscription"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PppoeAccount" ADD CONSTRAINT "PppoeAccount_radiusNasId_fkey" FOREIGN KEY ("radiusNasId") REFERENCES "RadiusNas"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PppoeAccount" ADD CONSTRAINT "PppoeAccount_routerId_fkey" FOREIGN KEY ("routerId") REFERENCES "Router"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CpeDevice" ADD CONSTRAINT "CpeDevice_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CpeDevice" ADD CONSTRAINT "CpeDevice_siteId_fkey" FOREIGN KEY ("siteId") REFERENCES "Site"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CpeDevice" ADD CONSTRAINT "CpeDevice_networkDeviceId_fkey" FOREIGN KEY ("networkDeviceId") REFERENCES "NetworkDevice"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CpeDevice" ADD CONSTRAINT "CpeDevice_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CpeAdoption" ADD CONSTRAINT "CpeAdoption_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CpeAdoption" ADD CONSTRAINT "CpeAdoption_siteId_fkey" FOREIGN KEY ("siteId") REFERENCES "Site"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CpeAdoption" ADD CONSTRAINT "CpeAdoption_cpeDeviceId_fkey" FOREIGN KEY ("cpeDeviceId") REFERENCES "CpeDevice"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Tenant isolation defense-in-depth for least-privileged runtime/reporting roles.
-- Server-side tenant predicates remain mandatory; table owners bypass PostgreSQL RLS unless FORCE is enabled.
ALTER TABLE "Site" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Site_tenant_isolation" ON "Site" USING ("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')) WITH CHECK ("tenantId" = NULLIF(current_setting('app.tenant_id', true), ''));
ALTER TABLE "SiteConnector" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "SiteConnector_tenant_isolation" ON "SiteConnector" USING ("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')) WITH CHECK ("tenantId" = NULLIF(current_setting('app.tenant_id', true), ''));
ALTER TABLE "NetworkDevice" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "NetworkDevice_tenant_isolation" ON "NetworkDevice" USING ("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')) WITH CHECK ("tenantId" = NULLIF(current_setting('app.tenant_id', true), ''));
ALTER TABLE "Router" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Router_tenant_isolation" ON "Router" USING ("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')) WITH CHECK ("tenantId" = NULLIF(current_setting('app.tenant_id', true), ''));
ALTER TABLE "RouterInterface" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "RouterInterface_tenant_isolation" ON "RouterInterface" USING ("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')) WITH CHECK ("tenantId" = NULLIF(current_setting('app.tenant_id', true), ''));
ALTER TABLE "RouterSnapshot" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "RouterSnapshot_tenant_isolation" ON "RouterSnapshot" USING ("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')) WITH CHECK ("tenantId" = NULLIF(current_setting('app.tenant_id', true), ''));
ALTER TABLE "RouterBackup" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "RouterBackup_tenant_isolation" ON "RouterBackup" USING ("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')) WITH CHECK ("tenantId" = NULLIF(current_setting('app.tenant_id', true), ''));
ALTER TABLE "RouterChangePlan" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "RouterChangePlan_tenant_isolation" ON "RouterChangePlan" USING ("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')) WITH CHECK ("tenantId" = NULLIF(current_setting('app.tenant_id', true), ''));
ALTER TABLE "RouterChangeItem" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "RouterChangeItem_tenant_isolation" ON "RouterChangeItem" USING ("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')) WITH CHECK ("tenantId" = NULLIF(current_setting('app.tenant_id', true), ''));
ALTER TABLE "RouterOnboarding" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "RouterOnboarding_tenant_isolation" ON "RouterOnboarding" USING ("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')) WITH CHECK ("tenantId" = NULLIF(current_setting('app.tenant_id', true), ''));
ALTER TABLE "RouterOnboardingScript" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "RouterOnboardingScript_tenant_isolation" ON "RouterOnboardingScript" USING ("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')) WITH CHECK ("tenantId" = NULLIF(current_setting('app.tenant_id', true), ''));
ALTER TABLE "RouterCredential" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "RouterCredential_tenant_isolation" ON "RouterCredential" USING ("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')) WITH CHECK ("tenantId" = NULLIF(current_setting('app.tenant_id', true), ''));
ALTER TABLE "Customer" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Customer_tenant_isolation" ON "Customer" USING ("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')) WITH CHECK ("tenantId" = NULLIF(current_setting('app.tenant_id', true), ''));
ALTER TABLE "CustomerSession" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "CustomerSession_tenant_isolation" ON "CustomerSession" USING ("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')) WITH CHECK ("tenantId" = NULLIF(current_setting('app.tenant_id', true), ''));
ALTER TABLE "Plan" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Plan_tenant_isolation" ON "Plan" USING ("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')) WITH CHECK ("tenantId" = NULLIF(current_setting('app.tenant_id', true), ''));
ALTER TABLE "Order" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Order_tenant_isolation" ON "Order" USING ("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')) WITH CHECK ("tenantId" = NULLIF(current_setting('app.tenant_id', true), ''));
ALTER TABLE "Payment" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Payment_tenant_isolation" ON "Payment" USING ("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')) WITH CHECK ("tenantId" = NULLIF(current_setting('app.tenant_id', true), ''));
ALTER TABLE "PaystackEvent" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "PaystackEvent_tenant_isolation" ON "PaystackEvent" USING ("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')) WITH CHECK ("tenantId" = NULLIF(current_setting('app.tenant_id', true), ''));
ALTER TABLE "Voucher" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Voucher_tenant_isolation" ON "Voucher" USING ("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')) WITH CHECK ("tenantId" = NULLIF(current_setting('app.tenant_id', true), ''));
ALTER TABLE "Subscription" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Subscription_tenant_isolation" ON "Subscription" USING ("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')) WITH CHECK ("tenantId" = NULLIF(current_setting('app.tenant_id', true), ''));
ALTER TABLE "SubscriptionRenewal" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "SubscriptionRenewal_tenant_isolation" ON "SubscriptionRenewal" USING ("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')) WITH CHECK ("tenantId" = NULLIF(current_setting('app.tenant_id', true), ''));
ALTER TABLE "HotspotSession" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "HotspotSession_tenant_isolation" ON "HotspotSession" USING ("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')) WITH CHECK ("tenantId" = NULLIF(current_setting('app.tenant_id', true), ''));
ALTER TABLE "UsageSnapshot" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "UsageSnapshot_tenant_isolation" ON "UsageSnapshot" USING ("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')) WITH CHECK ("tenantId" = NULLIF(current_setting('app.tenant_id', true), ''));
ALTER TABLE "TrialAccount" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "TrialAccount_tenant_isolation" ON "TrialAccount" USING ("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')) WITH CHECK ("tenantId" = NULLIF(current_setting('app.tenant_id', true), ''));
ALTER TABLE "AuditLog" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "AuditLog_tenant_isolation" ON "AuditLog" USING ("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')) WITH CHECK ("tenantId" = NULLIF(current_setting('app.tenant_id', true), ''));
ALTER TABLE "SystemSetting" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "SystemSetting_tenant_isolation" ON "SystemSetting" USING ("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')) WITH CHECK ("tenantId" = NULLIF(current_setting('app.tenant_id', true), ''));
ALTER TABLE "Job" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Job_tenant_isolation" ON "Job" USING ("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')) WITH CHECK ("tenantId" = NULLIF(current_setting('app.tenant_id', true), ''));
ALTER TABLE "TenantPaymentCredential" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "TenantPaymentCredential_tenant_isolation" ON "TenantPaymentCredential" USING ("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')) WITH CHECK ("tenantId" = NULLIF(current_setting('app.tenant_id', true), ''));
ALTER TABLE "SaasSubscription" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "SaasSubscription_tenant_isolation" ON "SaasSubscription" USING ("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')) WITH CHECK ("tenantId" = NULLIF(current_setting('app.tenant_id', true), ''));
ALTER TABLE "SaasInvoice" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "SaasInvoice_tenant_isolation" ON "SaasInvoice" USING ("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')) WITH CHECK ("tenantId" = NULLIF(current_setting('app.tenant_id', true), ''));
ALTER TABLE "SaasPayment" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "SaasPayment_tenant_isolation" ON "SaasPayment" USING ("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')) WITH CHECK ("tenantId" = NULLIF(current_setting('app.tenant_id', true), ''));
ALTER TABLE "RadiusNas" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "RadiusNas_tenant_isolation" ON "RadiusNas" USING ("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')) WITH CHECK ("tenantId" = NULLIF(current_setting('app.tenant_id', true), ''));
ALTER TABLE "PppoeAccount" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "PppoeAccount_tenant_isolation" ON "PppoeAccount" USING ("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')) WITH CHECK ("tenantId" = NULLIF(current_setting('app.tenant_id', true), ''));
ALTER TABLE "CpeDevice" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "CpeDevice_tenant_isolation" ON "CpeDevice" USING ("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')) WITH CHECK ("tenantId" = NULLIF(current_setting('app.tenant_id', true), ''));
ALTER TABLE "CpeAdoption" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "CpeAdoption_tenant_isolation" ON "CpeAdoption" USING ("tenantId" = NULLIF(current_setting('app.tenant_id', true), '')) WITH CHECK ("tenantId" = NULLIF(current_setting('app.tenant_id', true), ''));

COMMIT;
