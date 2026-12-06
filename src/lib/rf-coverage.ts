import type { Feature, Polygon } from "geojson";

const EARTH_RADIUS_M = 6371008.8;
const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;

export type Coordinate = { latitude: number; longitude: number };

export type CoverageModelInput = Coordinate & {
  bearingDeg: number;
  beamwidthDeg: number;
  rangeM: number;
  angularSteps?: number;
  manufacturerPattern?: unknown;
};

export function normalizeBearing(value: number) {
  if (!Number.isFinite(value)) return 0;
  return ((value % 360) + 360) % 360;
}

export function calculateBearing(from: Coordinate, to: Coordinate) {
  const lat1 = from.latitude * DEG_TO_RAD;
  const lat2 = to.latitude * DEG_TO_RAD;
  const dLon = (to.longitude - from.longitude) * DEG_TO_RAD;
  const y = Math.sin(dLon) * Math.cos(lat2);
  const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLon);
  return normalizeBearing(Math.atan2(y, x) * RAD_TO_DEG);
}

export function calculateDistanceMeters(from: Coordinate, to: Coordinate) {
  const dLat = (to.latitude - from.latitude) * DEG_TO_RAD;
  const dLon = (to.longitude - from.longitude) * DEG_TO_RAD;
  const lat1 = from.latitude * DEG_TO_RAD;
  const lat2 = to.latitude * DEG_TO_RAD;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.sin(dLon / 2) ** 2 * Math.cos(lat1) * Math.cos(lat2);
  return 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)) * EARTH_RADIUS_M;
}

function destinationLonLat(from: Coordinate, distanceM: number, bearingDeg: number): [number, number] {
  const lat1 = from.latitude * DEG_TO_RAD;
  const lon1 = from.longitude * DEG_TO_RAD;
  const angularDist = distanceM / EARTH_RADIUS_M;
  const brng = bearingDeg * DEG_TO_RAD;

  const sinLat2 = Math.sin(lat1) * Math.cos(angularDist) + Math.cos(lat1) * Math.sin(angularDist) * Math.cos(brng);
  const lat2 = Math.asin(Math.max(-1, Math.min(1, sinLat2)));
  const lon2 =
    lon1 +
    Math.atan2(
      Math.sin(brng) * Math.sin(angularDist) * Math.cos(lat1),
      Math.cos(angularDist) - Math.sin(lat1) * Math.sin(lat2),
    );

  return [lon2 * RAD_TO_DEG, lat2 * RAD_TO_DEG];
}

/**
 * Produces a full 360° planning envelope with a directional front lobe and a
 * small back/side lobe. This avoids presenting beamwidth or range as a hard RF
 * cutoff while retaining the familiar nominal-sector visualization.
 */
export function generateCoveragePolygon(input: CoverageModelInput): Feature<Polygon> {
  const steps = Math.max(36, Math.min(360, input.angularSteps ?? 120));
  const coordinates: number[][] = [];
  for (let index = 0; index <= steps; index += 1) {
    const azimuth = (index / steps) * 360;
    const offset = angularDifference(azimuth, normalizeBearing(input.bearingDeg));
    const halfPowerOffset = Math.max(1, input.beamwidthDeg / 2);
    const attenuation =
      patternAttenuation(input.manufacturerPattern, offset) ??
      Math.pow(0.5, Math.pow(offset / halfPowerOffset, 2));
    const rangeFactor = Math.max(0.08, attenuation);
    coordinates.push(destinationLonLat(input, Math.max(1, input.rangeM) * rangeFactor, azimuth));
  }
  coordinates.push(coordinates[0]);
  return {
    type: "Feature",
    properties: {},
    geometry: {
      type: "Polygon",
      coordinates: [coordinates],
    },
  };
}

export function estimatedClientLimitedRssi(input: {
  distanceM: number;
  frequencyMhz: number;
  accessPointTxDbm?: number | null;
  antennaGainDbi: number;
  clientTransmitDbm: number;
  systemLossDb: number;
  pathLossExponent: number;
}) {
  const distanceM = Math.max(1, input.distanceM);
  const frequencyMhz = Math.max(1, input.frequencyMhz);
  const apTx = input.accessPointTxDbm ?? 20;
  // The viable service radius is constrained by the weaker direction. A phone
  // normally transmits less effectively than the sector AP.
  const effectiveTx =
    Math.min(apTx + input.antennaGainDbi, input.clientTransmitDbm + input.antennaGainDbi) - input.systemLossDb;
  const freeSpaceLossAtOneMeter = 32.44 + 20 * Math.log10(frequencyMhz) + 20 * Math.log10(0.001);
  const pathLoss = freeSpaceLossAtOneMeter + 10 * Math.max(1.5, input.pathLossExponent) * Math.log10(distanceM);
  return effectiveTx - pathLoss;
}

export function signalClass(rssiDbm: number | null | undefined) {
  if (rssiDbm == null) return "UNKNOWN" as const;
  if (rssiDbm >= -67) return "STRONG" as const;
  if (rssiDbm >= -78) return "MARGINAL" as const;
  return "WEAK" as const;
}

export function isRadioBroadcasting(
  radio: { running?: boolean; bound?: boolean; disabled?: boolean } | null | undefined,
) {
  if (!radio || radio.disabled === true) return false;
  // RouterOS sometimes omits `running` for a bound virtual interface. An
  // explicit false remains authoritative and must never be promoted by bound.
  return radio.running === true || (radio.running === undefined && radio.bound === true);
}

function angularDifference(left: number, right: number) {
  return Math.abs(((left - right + 540) % 360) - 180);
}

function patternAttenuation(value: unknown, offsetDeg: number) {
  if (!Array.isArray(value)) return null;
  const points = value
    .map((item) => {
      if (!item || typeof item !== "object") return null;
      const record = item as Record<string, unknown>;
      const offset = Number(record.offsetDeg ?? record.angleDeg);
      const gain = Number(record.gainDb ?? record.relativeGainDb);
      return Number.isFinite(offset) && Number.isFinite(gain) ? { offset: Math.abs(offset), gain } : null;
    })
    .filter((item): item is { offset: number; gain: number } => Boolean(item))
    .sort((left, right) => left.offset - right.offset);
  if (!points.length) return null;
  const target = Math.abs(offsetDeg);
  const upperIndex = points.findIndex((item) => item.offset >= target);
  const lower = upperIndex <= 0 ? points[0] : points[upperIndex - 1];
  const upper = upperIndex < 0 ? points.at(-1)! : points[upperIndex];
  const ratio = upper.offset === lower.offset ? 0 : (target - lower.offset) / (upper.offset - lower.offset);
  const gainDb = lower.gain + (upper.gain - lower.gain) * Math.max(0, Math.min(1, ratio));
  const maximumGain = Math.max(...points.map((item) => item.gain));
  return Math.max(0.02, Math.min(1, Math.pow(10, (gainDb - maximumGain) / 20)));
}
