"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { Prisma } from "@/generated/prisma/client";
import { requireTenantPermission } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import { normalizeBearing } from "@/lib/rf-coverage";
import { syncMonitoring } from "@/worker/processors";

const PLANNER_PATH = "/admin/network/rf-coverage";

export async function createRfInstallation(formData: FormData) {
  const admin = await requireTenantPermission("network.manage");
  const deviceId = text(formData.get("deviceId"), 100);
  const device = await db.networkDevice.findFirst({ where: { id: deviceId, tenantId: admin.tenantId }, include: { site: true, router: { include: { interfaces: true } } } });
  if (!device) fail("Select an authorized network device");
  const latitude = coordinate(formData.get("latitude"), -90, 90, "latitude");
  const longitude = coordinate(formData.get("longitude"), -180, 180, "longitude");
  const name = text(formData.get("name"), 120);
  if (!name) fail("Enter an antenna installation name");
  const publicInterfaces = (device.router?.interfaces ?? []).filter((item) => item.ssid && item.ssid !== "JaySoln" && item.name !== "wifi1");

  const installation = await db.$transaction(async (transaction) => {
    const created = await transaction.rfInstallation.create({ data: {
      tenantId: admin.tenantId,
      siteId: device.siteId,
      deviceId: device.id,
      name,
      antennaType: allowedAntennaType(formData.get("antennaType")),
      latitude,
      longitude,
      bearingDeg: normalizeBearing(number(formData.get("bearingDeg"), 0)),
      downtiltDeg: bounded(formData.get("downtiltDeg"), -30, 30, 0),
      heightM: optionalBounded(formData.get("heightM"), 0, 500),
      locationSource: "MANUAL",
      positionConfirmed: false,
      modelConfidence: "LOW",
      createdById: admin.id,
    } });
    const candidates = publicInterfaces.length ? publicInterfaces : [
      { name: "wifiJay2.4", ssid: "WaterWell Wifi", band: "2.4 GHz" },
      { name: "wifi2", ssid: "Waterwell Wifi 5ghz", band: "5 GHz" },
    ];
    for (const radio of candidates) {
      const band = radioBand(String(radio.band ?? ""), String(radio.name));
      await transaction.rfBandProfile.create({ data: {
        tenantId: admin.tenantId,
        installationId: created.id,
        band,
        interfaceName: String(radio.name),
        ssid: String(radio.ssid),
        antennaGainDbi: band === "2.4_GHZ" ? 12 : 15,
        beamwidthDeg: 120,
        strongRangeM: band === "2.4_GHZ" ? 350 : 250,
        marginalRangeM: band === "2.4_GHZ" ? 650 : 450,
      } });
    }
    await transaction.rfInstallationHistory.create({ data: { tenantId: admin.tenantId, installationId: created.id, revision: 1, snapshot: geometrySnapshot(created) as Prisma.InputJsonValue, changeReason: "Installation created", createdById: admin.id } });
    return created;
  });
  await audit({ tenantId: admin.tenantId, adminId: admin.id, actorType: "ADMIN", action: "RF_INSTALLATION_CREATED", resourceType: "RfInstallation", resourceId: installation.id, metadata: { deviceId, readOnlyAgainstRouter: true } });
  redirect(`${PLANNER_PATH}?installationId=${installation.id}&notice=${encodeURIComponent("Antenna installation created. Position remains unverified until an installer confirms it.")}`);
}

export async function saveRfInstallationGeometry(formData: FormData) {
  const admin = await requireTenantPermission("network.manage");
  const installationId = text(formData.get("installationId"), 100);
  const current = await db.rfInstallation.findFirst({ where: { id: installationId, tenantId: admin.tenantId } });
  if (!current) fail("Antenna installation not found");
  const latitude = coordinate(formData.get("latitude"), -90, 90, "latitude");
  const longitude = coordinate(formData.get("longitude"), -180, 180, "longitude");
  const bearingDeg = normalizeBearing(number(formData.get("bearingDeg"), current.bearingDeg));
  const downtiltDeg = bounded(formData.get("downtiltDeg"), -30, 30, current.downtiltDeg);
  const heightM = optionalBounded(formData.get("heightM"), 0, 500);
  const locationSource = allowedLocationSource(formData.get("locationSource"));
  const accuracy = optionalBounded(formData.get("locationAccuracyM"), 0, 10_000);
  const reason = text(formData.get("changeReason"), 500) || "Coverage geometry updated";

  await db.$transaction(async (transaction) => {
    const latest = await transaction.rfInstallationHistory.aggregate({ where: { installationId }, _max: { revision: true } });
    const updated = await transaction.rfInstallation.update({ where: { id: installationId }, data: {
      latitude,
      longitude,
      bearingDeg,
      downtiltDeg,
      heightM,
      locationSource,
      locationAccuracyM: accuracy,
      positionConfirmed: formData.get("positionConfirmed") === "on",
    } });
    await transaction.rfInstallationHistory.create({ data: { tenantId: admin.tenantId, installationId, revision: (latest._max.revision ?? 0) + 1, snapshot: geometrySnapshot(updated) as Prisma.InputJsonValue, changeReason: reason, createdById: admin.id } });
  });
  await audit({ tenantId: admin.tenantId, adminId: admin.id, actorType: "ADMIN", action: "RF_INSTALLATION_GEOMETRY_UPDATED", resourceType: "RfInstallation", resourceId: installationId, metadata: { latitude, longitude, bearingDeg, downtiltDeg, heightM, locationSource, routerConfigurationChanged: false } });
  revalidatePlanner(installationId);
  redirect(`${PLANNER_PATH}?installationId=${installationId}&notice=${encodeURIComponent("Planning geometry saved. No RouterOS radio settings were changed.")}`);
}

export async function saveRfBandProfile(formData: FormData) {
  const admin = await requireTenantPermission("network.manage");
  const bandProfileId = text(formData.get("bandProfileId"), 100);
  const profile = await db.rfBandProfile.findFirst({ where: { id: bandProfileId, tenantId: admin.tenantId }, include: { installation: true } });
  if (!profile) fail("RF band profile not found");
  const manufacturerPattern = jsonObject(formData.get("manufacturerPattern"), profile.manufacturerPattern);
  await db.rfBandProfile.update({ where: { id: profile.id }, data: {
    antennaGainDbi: bounded(formData.get("antennaGainDbi"), -10, 50, profile.antennaGainDbi),
    beamwidthDeg: bounded(formData.get("beamwidthDeg"), 1, 360, profile.beamwidthDeg),
    strongRangeM: bounded(formData.get("strongRangeM"), 10, 100_000, profile.strongRangeM),
    marginalRangeM: bounded(formData.get("marginalRangeM"), 10, 100_000, profile.marginalRangeM),
    clientTransmitDbm: bounded(formData.get("clientTransmitDbm"), 0, 40, profile.clientTransmitDbm),
    pathLossExponent: bounded(formData.get("pathLossExponent"), 1.5, 6, profile.pathLossExponent),
    systemLossDb: bounded(formData.get("systemLossDb"), 0, 50, profile.systemLossDb),
    manufacturerPattern,
    activeForPlanning: formData.get("activeForPlanning") === "on",
  } });
  await audit({ tenantId: admin.tenantId, adminId: admin.id, actorType: "ADMIN", action: "RF_BAND_MODEL_UPDATED", resourceType: "RfBandProfile", resourceId: profile.id, metadata: { installationId: profile.installationId, routerConfigurationChanged: false } });
  revalidatePlanner(profile.installationId);
  redirect(`${PLANNER_PATH}?installationId=${profile.installationId}&notice=${encodeURIComponent(`${profile.ssid} prediction settings saved.`)}`);
}

export async function addRfLandmark(formData: FormData) {
  const admin = await requireTenantPermission("network.manage");
  const siteId = text(formData.get("siteId"), 100);
  const site = await db.site.findFirst({ where: { id: siteId, tenantId: admin.tenantId } });
  if (!site) fail("Site not found");
  const landmark = await db.rfLandmark.create({ data: {
    tenantId: admin.tenantId,
    siteId,
    name: text(formData.get("name"), 120) || "Landmark",
    category: text(formData.get("category"), 50) || "LANDMARK",
    latitude: coordinate(formData.get("latitude"), -90, 90, "latitude"),
    longitude: coordinate(formData.get("longitude"), -180, 180, "longitude"),
    verified: formData.get("verified") === "on",
    notes: nullableText(formData.get("notes"), 1000),
    createdById: admin.id,
  } });
  await audit({ tenantId: admin.tenantId, adminId: admin.id, actorType: "ADMIN", action: "RF_LANDMARK_CREATED", resourceType: "RfLandmark", resourceId: landmark.id });
  revalidatePath(PLANNER_PATH);
  redirect(`${PLANNER_PATH}?notice=${encodeURIComponent("Landmark saved. Use Aim at Selected Landmark to calculate the antenna bearing.")}`);
}

export async function addRfObstruction(formData: FormData) {
  const admin = await requireTenantPermission("network.manage");
  const installationId = text(formData.get("installationId"), 100);
  const installation = await db.rfInstallation.findFirst({ where: { id: installationId, tenantId: admin.tenantId } });
  if (!installation) fail("Antenna installation not found");
  const latitude = coordinate(formData.get("latitude"), -90, 90, "latitude");
  const longitude = coordinate(formData.get("longitude"), -180, 180, "longitude");
  const obstruction = await db.rfObstruction.create({ data: {
    tenantId: admin.tenantId,
    siteId: installation.siteId,
    installationId,
    name: text(formData.get("name"), 120) || "Obstruction",
    obstructionType: text(formData.get("obstructionType"), 50) || "UNKNOWN",
    geometry: { type: "Point", coordinates: [longitude, latitude] },
    heightM: optionalBounded(formData.get("heightM"), 0, 1000),
    verified: formData.get("verified") === "on",
    notes: nullableText(formData.get("notes"), 1000),
    createdById: admin.id,
  } });
  await audit({ tenantId: admin.tenantId, adminId: admin.id, actorType: "ADMIN", action: "RF_OBSTRUCTION_CREATED", resourceType: "RfObstruction", resourceId: obstruction.id });
  revalidatePlanner(installationId);
  redirect(`${PLANNER_PATH}?installationId=${installationId}&notice=${encodeURIComponent("Obstruction recorded. It is shown separately from verified weak-signal measurements.")}`);
}

export async function recordRfSurveyMeasurement(formData: FormData) {
  const admin = await requireTenantPermission("network.manage");
  if (formData.get("locationConsent") !== "on") fail("Explicit location-sharing consent is required for a survey measurement");
  const installationId = text(formData.get("installationId"), 100);
  const installation = await db.rfInstallation.findFirst({ where: { id: installationId, tenantId: admin.tenantId }, include: { bands: true } });
  if (!installation) fail("Antenna installation not found");
  const band = text(formData.get("band"), 30);
  const profile = installation.bands.find((item) => item.band === band);
  if (!profile) fail("Select a configured RF band");
  const survey = await db.rfSurveyMeasurement.create({ data: {
    tenantId: admin.tenantId,
    siteId: installation.siteId,
    installationId,
    band,
    interfaceName: profile.interfaceName,
    ssid: profile.ssid,
    latitude: coordinate(formData.get("latitude"), -90, 90, "latitude"),
    longitude: coordinate(formData.get("longitude"), -180, 180, "longitude"),
    locationAccuracyM: optionalBounded(formData.get("locationAccuracyM"), 0, 10_000),
    rssiDbm: optionalInteger(formData.get("rssiDbm"), -150, 0),
    downloadMbps: optionalBounded(formData.get("downloadMbps"), 0, 100_000),
    uploadMbps: optionalBounded(formData.get("uploadMbps"), 0, 100_000),
    latencyMs: optionalBounded(formData.get("latencyMs"), 0, 1_000_000),
    packetLossPercent: optionalBounded(formData.get("packetLossPercent"), 0, 100),
    captivePortalUsable: nullableBoolean(formData.get("captivePortalUsable")),
    obstacleNotes: nullableText(formData.get("obstacleNotes"), 1000),
    notes: nullableText(formData.get("notes"), 2000),
    source: text(formData.get("source"), 50) || "ANDROID_BROWSER",
    locationConsentAt: new Date(),
    createdById: admin.id,
  } });
  await audit({ tenantId: admin.tenantId, adminId: admin.id, actorType: "ADMIN", action: "RF_SURVEY_MEASUREMENT_RECORDED", resourceType: "RfSurveyMeasurement", resourceId: survey.id, metadata: { installationId, band, locationConsent: true } });
  revalidatePlanner(installationId);
  redirect(`${PLANNER_PATH}?installationId=${installationId}&notice=${encodeURIComponent("Field-survey measurement stored and added to the verified survey layer.")}`);
}

export async function refreshRfTelemetry(formData: FormData) {
  const admin = await requireTenantPermission("network.read");
  const deviceId = text(formData.get("deviceId"), 100);
  const installationId = text(formData.get("installationId"), 100);
  const device = await db.networkDevice.findFirst({ where: { id: deviceId, tenantId: admin.tenantId }, include: { router: true } });
  if (!device?.router) fail("The selected device has no read-only RouterOS adapter");
  try {
    await syncMonitoring(device.router.id, admin.tenantId);
    await audit({ tenantId: admin.tenantId, adminId: admin.id, actorType: "ADMIN", action: "RF_LIVE_TELEMETRY_REFRESHED", resourceType: "NetworkDevice", resourceId: device.id, metadata: { readOnlyAgainstRouter: true } });
  } catch (error) {
    redirect(`${PLANNER_PATH}?installationId=${installationId}&error=${encodeURIComponent(error instanceof Error ? error.message : String(error))}`);
  }
  revalidatePlanner(installationId);
  redirect(`${PLANNER_PATH}?installationId=${installationId}&notice=${encodeURIComponent("Live radio telemetry refreshed through read-only RouterOS REST access.")}`);
}

function geometrySnapshot(value: { latitude: Prisma.Decimal | number; longitude: Prisma.Decimal | number; bearingDeg: number; downtiltDeg: number; heightM: number | null; locationSource: string; locationAccuracyM: number | null; positionConfirmed: boolean }) {
  return { latitude: Number(value.latitude), longitude: Number(value.longitude), bearingDeg: value.bearingDeg, downtiltDeg: value.downtiltDeg, heightM: value.heightM, locationSource: value.locationSource, locationAccuracyM: value.locationAccuracyM, positionConfirmed: value.positionConfirmed };
}
function revalidatePlanner(installationId: string) { revalidatePath(PLANNER_PATH); revalidatePath(`${PLANNER_PATH}?installationId=${installationId}`); }
function fail(message: string): never { redirect(`${PLANNER_PATH}?error=${encodeURIComponent(message)}`); }
function text(value: FormDataEntryValue | null, max: number) { return String(value ?? "").trim().slice(0, max); }
function nullableText(value: FormDataEntryValue | null, max: number) { return text(value, max) || null; }
function number(value: FormDataEntryValue | null, fallback: number) { const parsed = Number(value); return Number.isFinite(parsed) ? parsed : fallback; }
function bounded(value: FormDataEntryValue | null, minimum: number, maximum: number, fallback: number) { return Math.min(maximum, Math.max(minimum, number(value, fallback))); }
function optionalBounded(value: FormDataEntryValue | null, minimum: number, maximum: number) { if (value == null || String(value).trim() === "") return null; const parsed = Number(value); return Number.isFinite(parsed) ? Math.min(maximum, Math.max(minimum, parsed)) : null; }
function optionalInteger(value: FormDataEntryValue | null, minimum: number, maximum: number) { const parsed = optionalBounded(value, minimum, maximum); return parsed == null ? null : Math.round(parsed); }
function coordinate(value: FormDataEntryValue | null, minimum: number, maximum: number, label: string) { const parsed = Number(value); if (!Number.isFinite(parsed) || parsed < minimum || parsed > maximum) fail(`Enter a valid ${label}`); return parsed; }
function nullableBoolean(value: FormDataEntryValue | null) { return value === "yes" ? true : value === "no" ? false : null; }
function allowedAntennaType(value: FormDataEntryValue | null) { const candidate = String(value ?? "SECTOR"); return ["OMNIDIRECTIONAL", "SECTOR", "DIRECTIONAL"].includes(candidate) ? candidate : "SECTOR"; }
function allowedLocationSource(value: FormDataEntryValue | null) { const candidate = String(value ?? "MANUAL"); return ["MANUAL", "INSTALLER_GPS", "EXTERNAL_SENSOR"].includes(candidate) ? candidate : "MANUAL"; }
function radioBand(rawBand: string, interfaceName: string) { const text = `${rawBand} ${interfaceName}`.toLowerCase(); return text.includes("2.4") || text.includes("2ghz") || interfaceName.toLowerCase().includes("2.4") ? "2.4_GHZ" : "5_GHZ"; }
function jsonObject(value: FormDataEntryValue | null, fallback: Prisma.JsonValue) {
  const raw = text(value, 20_000);
  if (!raw) return fallback as Prisma.InputJsonValue;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object") fail("Manufacturer pattern must be a JSON object or array");
    return parsed as Prisma.InputJsonValue;
  } catch {
    fail("Manufacturer pattern contains invalid JSON");
  }
}
