BEGIN;

DROP INDEX "TenantPaymentCredential_tenantId_provider_mode_webhookSecretVer";
CREATE UNIQUE INDEX "TenantPayCredential_tenant_provider_mode_version_key" ON "TenantPaymentCredential"("tenantId", "provider", "mode", "webhookSecretVersion");

COMMIT;
