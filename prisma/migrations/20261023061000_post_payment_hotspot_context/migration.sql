ALTER TABLE "Router"
  ADD COLUMN "hotspotServerName" TEXT,
  ADD COLUMN "hotspotProfileName" TEXT,
  ADD COLUMN "hotspotPortalHostname" TEXT,
  ADD COLUMN "hotspotLoginUrl" TEXT,
  ADD COLUMN "hotspotStatusUrl" TEXT,
  ADD COLUMN "hotspotLogoutUrl" TEXT,
  ADD COLUMN "hotspotSslCertificate" TEXT,
  ADD COLUMN "hotspotPortalVerifiedAt" TIMESTAMP(3);

ALTER TABLE "HotspotSession"
  ADD COLUMN "loginBy" TEXT,
  ADD COLUMN "serverName" TEXT,
  ADD COLUMN "sessionTimeLeftSeconds" INTEGER;

CREATE INDEX "Router_tenantId_hotspotPortalHostname_idx"
  ON "Router"("tenantId", "hotspotPortalHostname");

CREATE INDEX "HotspotSession_routerId_macAddress_active_idx"
  ON "HotspotSession"("routerId", "macAddress", "active");
