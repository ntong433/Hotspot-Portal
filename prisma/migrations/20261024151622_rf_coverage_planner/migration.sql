-- CreateTable
CREATE TABLE "RfInstallation" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "siteId" TEXT NOT NULL,
    "deviceId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "antennaType" TEXT NOT NULL DEFAULT 'SECTOR',
    "latitude" DECIMAL(10,7) NOT NULL,
    "longitude" DECIMAL(10,7) NOT NULL,
    "locationAccuracyM" DOUBLE PRECISION,
    "locationSource" TEXT NOT NULL DEFAULT 'MANUAL',
    "bearingDeg" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "downtiltDeg" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "heightM" DOUBLE PRECISION,
    "positionConfirmed" BOOLEAN NOT NULL DEFAULT false,
    "modelConfidence" TEXT NOT NULL DEFAULT 'LOW',
    "lastCalibratedAt" TIMESTAMP(3),
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RfInstallation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RfBandProfile" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "installationId" TEXT NOT NULL,
    "band" TEXT NOT NULL,
    "interfaceName" TEXT NOT NULL,
    "ssid" TEXT NOT NULL,
    "antennaGainDbi" DOUBLE PRECISION NOT NULL,
    "beamwidthDeg" DOUBLE PRECISION NOT NULL DEFAULT 120,
    "strongRangeM" DOUBLE PRECISION NOT NULL,
    "marginalRangeM" DOUBLE PRECISION NOT NULL,
    "clientTransmitDbm" DOUBLE PRECISION NOT NULL DEFAULT 15,
    "pathLossExponent" DOUBLE PRECISION NOT NULL DEFAULT 2.7,
    "systemLossDb" DOUBLE PRECISION NOT NULL DEFAULT 3,
    "manufacturerPattern" JSONB NOT NULL DEFAULT '{}',
    "activeForPlanning" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RfBandProfile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RfLandmark" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "siteId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "category" TEXT NOT NULL DEFAULT 'LANDMARK',
    "latitude" DECIMAL(10,7) NOT NULL,
    "longitude" DECIMAL(10,7) NOT NULL,
    "verified" BOOLEAN NOT NULL DEFAULT false,
    "notes" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RfLandmark_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RfObstruction" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "siteId" TEXT NOT NULL,
    "installationId" TEXT,
    "name" TEXT NOT NULL,
    "obstructionType" TEXT NOT NULL,
    "geometry" JSONB NOT NULL,
    "heightM" DOUBLE PRECISION,
    "verified" BOOLEAN NOT NULL DEFAULT false,
    "notes" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RfObstruction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RfSurveyMeasurement" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "siteId" TEXT NOT NULL,
    "installationId" TEXT NOT NULL,
    "band" TEXT NOT NULL,
    "interfaceName" TEXT,
    "ssid" TEXT,
    "latitude" DECIMAL(10,7) NOT NULL,
    "longitude" DECIMAL(10,7) NOT NULL,
    "locationAccuracyM" DOUBLE PRECISION,
    "rssiDbm" INTEGER,
    "downloadMbps" DOUBLE PRECISION,
    "uploadMbps" DOUBLE PRECISION,
    "latencyMs" DOUBLE PRECISION,
    "packetLossPercent" DOUBLE PRECISION,
    "captivePortalUsable" BOOLEAN,
    "obstacleNotes" TEXT,
    "notes" TEXT,
    "source" TEXT NOT NULL DEFAULT 'ANDROID_BROWSER',
    "locationConsentAt" TIMESTAMP(3) NOT NULL,
    "measuredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RfSurveyMeasurement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RfInstallationHistory" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "installationId" TEXT NOT NULL,
    "revision" INTEGER NOT NULL,
    "snapshot" JSONB NOT NULL,
    "changeReason" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RfInstallationHistory_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "RfInstallation_tenantId_siteId_updatedAt_idx" ON "RfInstallation"("tenantId", "siteId", "updatedAt");

-- CreateIndex
CREATE INDEX "RfInstallation_tenantId_deviceId_idx" ON "RfInstallation"("tenantId", "deviceId");

-- CreateIndex
CREATE UNIQUE INDEX "RfInstallation_tenantId_deviceId_name_key" ON "RfInstallation"("tenantId", "deviceId", "name");

-- CreateIndex
CREATE INDEX "RfBandProfile_tenantId_band_idx" ON "RfBandProfile"("tenantId", "band");

-- CreateIndex
CREATE UNIQUE INDEX "RfBandProfile_installationId_interfaceName_key" ON "RfBandProfile"("installationId", "interfaceName");

-- CreateIndex
CREATE INDEX "RfLandmark_tenantId_siteId_idx" ON "RfLandmark"("tenantId", "siteId");

-- CreateIndex
CREATE UNIQUE INDEX "RfLandmark_tenantId_siteId_name_key" ON "RfLandmark"("tenantId", "siteId", "name");

-- CreateIndex
CREATE INDEX "RfObstruction_tenantId_siteId_idx" ON "RfObstruction"("tenantId", "siteId");

-- CreateIndex
CREATE INDEX "RfObstruction_installationId_idx" ON "RfObstruction"("installationId");

-- CreateIndex
CREATE INDEX "RfSurveyMeasurement_tenantId_siteId_measuredAt_idx" ON "RfSurveyMeasurement"("tenantId", "siteId", "measuredAt");

-- CreateIndex
CREATE INDEX "RfSurveyMeasurement_installationId_band_measuredAt_idx" ON "RfSurveyMeasurement"("installationId", "band", "measuredAt");

-- CreateIndex
CREATE INDEX "RfInstallationHistory_tenantId_createdAt_idx" ON "RfInstallationHistory"("tenantId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "RfInstallationHistory_installationId_revision_key" ON "RfInstallationHistory"("installationId", "revision");

-- AddForeignKey
ALTER TABLE "RfInstallation" ADD CONSTRAINT "RfInstallation_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RfInstallation" ADD CONSTRAINT "RfInstallation_siteId_fkey" FOREIGN KEY ("siteId") REFERENCES "Site"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RfInstallation" ADD CONSTRAINT "RfInstallation_deviceId_fkey" FOREIGN KEY ("deviceId") REFERENCES "NetworkDevice"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RfInstallation" ADD CONSTRAINT "RfInstallation_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "Admin"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RfBandProfile" ADD CONSTRAINT "RfBandProfile_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RfBandProfile" ADD CONSTRAINT "RfBandProfile_installationId_fkey" FOREIGN KEY ("installationId") REFERENCES "RfInstallation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RfLandmark" ADD CONSTRAINT "RfLandmark_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RfLandmark" ADD CONSTRAINT "RfLandmark_siteId_fkey" FOREIGN KEY ("siteId") REFERENCES "Site"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RfLandmark" ADD CONSTRAINT "RfLandmark_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "Admin"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RfObstruction" ADD CONSTRAINT "RfObstruction_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RfObstruction" ADD CONSTRAINT "RfObstruction_siteId_fkey" FOREIGN KEY ("siteId") REFERENCES "Site"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RfObstruction" ADD CONSTRAINT "RfObstruction_installationId_fkey" FOREIGN KEY ("installationId") REFERENCES "RfInstallation"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RfObstruction" ADD CONSTRAINT "RfObstruction_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "Admin"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RfSurveyMeasurement" ADD CONSTRAINT "RfSurveyMeasurement_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RfSurveyMeasurement" ADD CONSTRAINT "RfSurveyMeasurement_siteId_fkey" FOREIGN KEY ("siteId") REFERENCES "Site"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RfSurveyMeasurement" ADD CONSTRAINT "RfSurveyMeasurement_installationId_fkey" FOREIGN KEY ("installationId") REFERENCES "RfInstallation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RfSurveyMeasurement" ADD CONSTRAINT "RfSurveyMeasurement_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "Admin"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RfInstallationHistory" ADD CONSTRAINT "RfInstallationHistory_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RfInstallationHistory" ADD CONSTRAINT "RfInstallationHistory_installationId_fkey" FOREIGN KEY ("installationId") REFERENCES "RfInstallation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RfInstallationHistory" ADD CONSTRAINT "RfInstallationHistory_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "Admin"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
