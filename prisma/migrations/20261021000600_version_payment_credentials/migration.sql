BEGIN;

DROP INDEX "TenantPaymentCredential_tenantId_provider_mode_key";
CREATE UNIQUE INDEX "TenantPaymentCredential_tenantId_provider_mode_webhookSecretVersion_key" ON "TenantPaymentCredential"("tenantId", "provider", "mode", "webhookSecretVersion");
CREATE INDEX "TenantPaymentCredential_tenantId_provider_active_updatedAt_idx" ON "TenantPaymentCredential"("tenantId", "provider", "active", "updatedAt");

COMMIT;
