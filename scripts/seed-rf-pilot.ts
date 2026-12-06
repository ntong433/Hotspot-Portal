import { db } from "../src/lib/db";
import { calculateBearing } from "../src/lib/rf-coverage";

const device = await db.networkDevice.findFirstOrThrow({ where: { id: "cmviqvlfd00049497cg5qs0qx" } });
const membership = await db.tenantMembership.findFirstOrThrow({ where: { tenantId: device.tenantId, active: true }, orderBy: { createdAt: "asc" } });
const well9 = { latitude: 4.42076, longitude: 7.20810 };
const well8 = { latitude: 4.42169, longitude: 7.20559 };
const bearingDeg = calculateBearing(well9, well8);
const existing = await db.rfInstallation.findFirst({ where: { tenantId: device.tenantId, deviceId: device.id, name: "Well 9 mANTBox sector" } });

const installation = existing ?? await db.$transaction(async (transaction) => {
  const created = await transaction.rfInstallation.create({
    data: {
      tenantId: device.tenantId,
      siteId: device.siteId,
      deviceId: device.id,
      name: "Well 9 mANTBox sector",
      antennaType: "SECTOR",
      latitude: well9.latitude,
      longitude: well9.longitude,
      bearingDeg,
      downtiltDeg: 0,
      locationSource: "MANUAL",
      positionConfirmed: false,
      modelConfidence: "LOW",
      createdById: membership.adminId,
      bands: {
        create: [
          { tenantId: device.tenantId, band: "2.4_GHZ", interfaceName: "wifiJay2.4", ssid: "WaterWell Wifi", antennaGainDbi: 12, beamwidthDeg: 120, strongRangeM: 350, marginalRangeM: 650, clientTransmitDbm: 15, pathLossExponent: 2.7, systemLossDb: 3 },
          { tenantId: device.tenantId, band: "5_GHZ", interfaceName: "wifi2", ssid: "Waterwell Wifi 5ghz", antennaGainDbi: 15, beamwidthDeg: 120, strongRangeM: 250, marginalRangeM: 450, clientTransmitDbm: 15, pathLossExponent: 2.9, systemLossDb: 3 },
        ],
      },
    },
  });
  await transaction.rfInstallationHistory.create({
    data: {
      tenantId: device.tenantId,
      installationId: created.id,
      revision: 1,
      snapshot: { latitude: well9.latitude, longitude: well9.longitude, bearingDeg, downtiltDeg: 0, heightM: null, locationSource: "MANUAL", locationAccuracyM: null, positionConfirmed: false },
      changeReason: "Initial Well 9 planning reference facing Well 8",
      createdById: membership.adminId,
    },
  });
  return created;
});

for (const landmark of [{ name: "Well 8", ...well8 }, { name: "Well 9", ...well9 }]) {
  await db.rfLandmark.upsert({
    where: { tenantId_siteId_name: { tenantId: device.tenantId, siteId: device.siteId, name: landmark.name } },
    update: {},
    create: { tenantId: device.tenantId, siteId: device.siteId, name: landmark.name, category: "WELL_SITE", latitude: landmark.latitude, longitude: landmark.longitude, verified: false, notes: "Initial map reference supplied for planning; field verification required.", createdById: membership.adminId },
  });
}

console.info(JSON.stringify({ installationId: installation.id, bearingDeg, positionConfirmed: installation.positionConfirmed, seeded: !existing }, null, 2));
await db.$disconnect();
