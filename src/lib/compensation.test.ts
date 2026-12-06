import { describe, expect, it } from "vitest";
import { calculateCalendarCompensation, calculateRecommendedCompensation, mergeOutageWindows } from "./compensation";

const date = (value: string) => new Date(value);
const outage = (start: string, end: string, extra: Record<string, string> = {}) => ({ startedAt: date(start), restoredAt: date(end), ...extra });

describe("outage compensation calculations", () => {
  it("adds a four-hour outage to a 30-day calendar subscription", () => {
    const result = calculateCalendarCompensation(
      { startsAt: date("2026-10-01T00:00:00Z"), expiresAt: date("2026-10-31T00:00:00Z") },
      [outage("2026-10-10T18:00:00Z", "2026-10-10T22:00:00Z")],
    );
    expect(result.creditSeconds).toBe(14_400);
    expect(result.proposedExpiresAt.toISOString()).toBe("2026-10-31T04:00:00.000Z");
  });

  it("resumes the unused 30 minutes of a one-hour voucher after a four-hour outage", () => {
    const result = calculateCalendarCompensation(
      { startsAt: date("2026-10-23T17:30:00Z"), expiresAt: date("2026-10-23T18:30:00Z") },
      [outage("2026-10-23T18:00:00Z", "2026-10-23T22:00:00Z")],
    );
    expect(result.creditSeconds).toBe(14_400);
    expect(result.proposedExpiresAt.toISOString()).toBe("2026-10-23T22:30:00.000Z");
  });

  it("does not compensate a voucher that expired before the outage", () => {
    const result = calculateRecommendedCompensation({ entitlement: { startsAt: date("2026-10-23T15:00:00Z"), expiresAt: date("2026-10-23T17:00:00Z"), timeLimitType: "ELAPSED_VALIDITY", activated: true }, windows: [outage("2026-10-23T18:00:00Z", "2026-10-23T22:00:00Z")] });
    expect(result.eligible).toBe(false);
  });

  it("excludes a purchased but never activated voucher by default", () => {
    const result = calculateRecommendedCompensation({ entitlement: { startsAt: date("2026-10-23T17:00:00Z"), expiresAt: date("2026-10-24T17:00:00Z"), timeLimitType: "ELAPSED_VALIDITY", activated: false }, windows: [outage("2026-10-23T18:00:00Z", "2026-10-23T22:00:00Z")] });
    expect(result.eligible).toBe(false);
  });

  it("does not credit accumulated online time during a router power outage", () => {
    const result = calculateRecommendedCompensation({ entitlement: { startsAt: date("2026-10-23T17:00:00Z"), expiresAt: date("2026-10-24T17:00:00Z"), timeLimitType: "ACCUMULATED_ONLINE_TIME", activated: true, uptimeLimitSeconds: 3600, uptimeUsedSeconds: 1800 }, windows: [outage("2026-10-23T18:00:00Z", "2026-10-23T22:00:00Z", { category: "POWER_FAILURE", classification: "ROUTER_UNAVAILABLE" })] });
    expect(result.creditSeconds).toBe(0);
  });

  it("credits accumulated time consumed during a WAN outage", () => {
    const result = calculateRecommendedCompensation({ entitlement: { startsAt: date("2026-10-23T17:00:00Z"), expiresAt: date("2026-10-24T17:00:00Z"), timeLimitType: "ACCUMULATED_ONLINE_TIME", activated: true, uptimeLimitSeconds: 3600, uptimeUsedSeconds: 1800 }, windows: [outage("2026-10-23T18:00:00Z", "2026-10-23T22:00:00Z", { classification: "UPSTREAM_INTERNET_UNAVAILABLE" })] });
    expect(result.proposedUptimeLimitSeconds).toBe(18_000);
  });

  it("handles an outage spanning midnight", () => {
    const result = calculateCalendarCompensation({ startsAt: date("2026-10-23T20:00:00Z"), expiresAt: date("2026-10-25T20:00:00Z") }, [outage("2026-10-23T22:00:00Z", "2026-10-24T02:00:00Z")]);
    expect(result.creditSeconds).toBe(14_400);
  });

  it("merges overlapping outage windows to prevent duplicate credit", () => {
    const merged = mergeOutageWindows([outage("2026-10-23T18:00:00Z", "2026-10-23T22:00:00Z"), outage("2026-10-23T20:00:00Z", "2026-10-23T23:00:00Z")]);
    expect(merged).toHaveLength(1);
    expect(merged[0].restoredAt.toISOString()).toBe("2026-10-23T23:00:00.000Z");
  });

  it("excludes planned maintenance by default", () => {
    const result = calculateRecommendedCompensation({ entitlement: { startsAt: date("2026-10-23T17:00:00Z"), expiresAt: date("2026-10-24T17:00:00Z"), timeLimitType: "ELAPSED_VALIDITY", activated: true }, windows: [outage("2026-10-23T18:00:00Z", "2026-10-23T22:00:00Z", { category: "PLANNED_MAINTENANCE" })] });
    expect(result.eligible).toBe(false);
  });

  it("preserves a data-only package without inventing time credit", () => {
    const result = calculateRecommendedCompensation({ entitlement: { startsAt: date("2026-10-23T17:00:00Z"), expiresAt: date("2026-11-23T17:00:00Z"), timeLimitType: "ELAPSED_VALIDITY", category: "DATA_ONLY", activated: true }, windows: [outage("2026-10-23T18:00:00Z", "2026-10-23T22:00:00Z")] });
    expect(result.creditSeconds).toBe(0);
  });

  it("adds configured goodwill only to an otherwise eligible credit", () => {
    const result = calculateRecommendedCompensation({ entitlement: { startsAt: date("2026-10-23T17:00:00Z"), expiresAt: date("2026-10-24T17:00:00Z"), timeLimitType: "ELAPSED_VALIDITY", activated: true }, windows: [outage("2026-10-23T18:00:00Z", "2026-10-23T19:00:00Z")], policy: { goodwillMinutes: 30 } });
    expect(result.creditSeconds).toBe(5_400);
  });

  it("does not mark an outage of exactly 30 minutes as refundable", () => {
    const result = calculateRecommendedCompensation({ entitlement: { startsAt: date("2026-10-23T17:00:00Z"), expiresAt: date("2026-10-24T17:00:00Z"), timeLimitType: "ELAPSED_VALIDITY", activated: true }, windows: [outage("2026-10-23T18:00:00Z", "2026-10-23T18:30:00Z")] });
    expect(result.eligible).toBe(false);
  });

  it("marks an outage longer than 30 minutes as refundable", () => {
    const result = calculateRecommendedCompensation({ entitlement: { startsAt: date("2026-10-23T17:00:00Z"), expiresAt: date("2026-10-24T17:00:00Z"), timeLimitType: "ELAPSED_VALIDITY", activated: true }, windows: [outage("2026-10-23T18:00:00Z", "2026-10-23T18:31:00Z")] });
    expect(result.eligible).toBe(true);
    expect(result.creditSeconds).toBe(1_860);
  });

  it("honours a policy that excludes vouchers expiring during the outage", () => {
    const result = calculateRecommendedCompensation({ entitlement: { startsAt: date("2026-10-23T17:30:00Z"), expiresAt: date("2026-10-23T18:30:00Z"), timeLimitType: "ELAPSED_VALIDITY", activated: true }, windows: [outage("2026-10-23T18:00:00Z", "2026-10-23T22:00:00Z")], policy: { compensateExpiredDuringOutage: false } });
    expect(result.eligible).toBe(false);
  });
});
