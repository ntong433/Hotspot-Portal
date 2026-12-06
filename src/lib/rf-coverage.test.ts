import { describe, expect, it } from "vitest";
import { calculateBearing, calculateDistanceMeters, estimatedClientLimitedRssi, generateCoveragePolygon, isRadioBroadcasting, normalizeBearing } from "./rf-coverage";

const well9 = { latitude: 4.42076, longitude: 7.20810 };
const well8 = { latitude: 4.42169, longitude: 7.20559 };

describe("RF geographic planning", () => {
  it("calculates the Well 9 to Well 8 bearing and distance", () => {
    expect(calculateBearing(well9, well8)).toBeCloseTo(290.4, 0);
    expect(calculateDistanceMeters(well9, well8)).toBeGreaterThan(280);
    expect(calculateDistanceMeters(well9, well8)).toBeLessThan(320);
  });

  it("normalizes rotation into 0 through 359 degrees", () => {
    expect(normalizeBearing(-70)).toBe(290);
    expect(normalizeBearing(650)).toBe(290);
  });

  it("creates a closed full directional envelope for a nominal 120 degree sector", () => {
    const feature = generateCoveragePolygon({ ...well9, bearingDeg: 290, beamwidthDeg: 120, rangeM: 500 });
    const ring = feature.geometry.coordinates[0];
    expect(ring.length).toBe(122);
    expect(ring[0]).toEqual(ring.at(-1));
    expect(feature.geometry.type).toBe("Polygon");
  });

  it("models phone uplink as a link-budget constraint", () => {
    const strongerPhone = estimatedClientLimitedRssi({ distanceM: 100, frequencyMhz: 5180, accessPointTxDbm: 25, antennaGainDbi: 15, clientTransmitDbm: 20, systemLossDb: 3, pathLossExponent: 2.7 });
    const weakerPhone = estimatedClientLimitedRssi({ distanceM: 100, frequencyMhz: 5180, accessPointTxDbm: 25, antennaGainDbi: 15, clientTransmitDbm: 10, systemLossDb: 3, pathLossExponent: 2.7 });
    expect(weakerPhone).toBeLessThan(strongerPhone);
  });

  it("accepts an independent manufacturer radiation pattern", () => {
    const feature = generateCoveragePolygon({ ...well9, bearingDeg: 290, beamwidthDeg: 120, rangeM: 500, manufacturerPattern: [{ offsetDeg: 0, gainDb: 15 }, { offsetDeg: 60, gainDb: 12 }, { offsetDeg: 180, gainDb: -5 }] });
    expect(feature.geometry.coordinates[0].length).toBe(122);
  });

  it("never presents disabled or explicitly non-running radios as broadcasting", () => {
    expect(isRadioBroadcasting({ running: true, disabled: true })).toBe(false);
    expect(isRadioBroadcasting({ running: false, bound: true, disabled: false })).toBe(false);
    expect(isRadioBroadcasting({ bound: true, disabled: false })).toBe(true);
  });
});
