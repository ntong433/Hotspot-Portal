import { describe, expect, it } from "vitest";
import { defersUntilFirstLogin, firstLoginActivationWindow, hasObservedFirstLoginUsage, requiresCalendarActivation } from "./subscription-activation";

describe("first-login subscription activation", () => {
  it("derives the activation time from the longest trusted RouterOS session", () => {
    const result = firstLoginActivationWindow({
      observedAt: new Date("2026-10-24T11:00:00.000Z"),
      sessionUptimeSeconds: [60, 1_500, 300],
      validitySeconds: 3_600,
    });
    expect(result.startsAt.toISOString()).toBe("2026-10-24T10:35:00.000Z");
    expect(result.expiresAt.toISOString()).toBe("2026-10-24T11:35:00.000Z");
    expect(result.longestObservedSession).toBe(1_500);
  });

  it("starts at the observation time when RouterOS reports a new zero-second session", () => {
    const result = firstLoginActivationWindow({ observedAt: new Date("2026-10-24T11:00:00.000Z"), sessionUptimeSeconds: [0], validitySeconds: 60 });
    expect(result.startsAt.toISOString()).toBe("2026-10-24T11:00:00.000Z");
    expect(result.expiresAt.toISOString()).toBe("2026-10-24T11:01:00.000Z");
  });

  it("distinguishes deferred activation from calendar scheduler activation", () => {
    expect(defersUntilFirstLogin({ activationPolicy: "FIRST_LOGIN", timeLimitType: "ACCUMULATED_ONLINE_TIME" })).toBe(true);
    expect(requiresCalendarActivation({ activationPolicy: "FIRST_LOGIN", timeLimitType: "ACCUMULATED_ONLINE_TIME" })).toBe(false);
    expect(requiresCalendarActivation({ activationPolicy: "FIRST_LOGIN", timeLimitType: "ELAPSED_VALIDITY" })).toBe(true);
    expect(defersUntilFirstLogin({ activationPolicy: "UPON_PURCHASE", timeLimitType: "ELAPSED_VALIDITY" })).toBe(false);
  });

  it("activates FIRST_LOGIN vouchers on short sessions closed between polls via non-zero bytes or uptime (H-8)", () => {
    expect(hasObservedFirstLoginUsage({ activeSessionCount: 0, bytesIn: 0n, bytesOut: 0n, uptimeSeconds: 0n })).toBe(false);
    expect(hasObservedFirstLoginUsage({ activeSessionCount: 0, bytesIn: 2048n, bytesOut: 0n, uptimeSeconds: 0n })).toBe(true);
    expect(hasObservedFirstLoginUsage({ activeSessionCount: 0, bytesIn: 0n, bytesOut: 1024n, uptimeSeconds: 0n })).toBe(true);
    expect(hasObservedFirstLoginUsage({ activeSessionCount: 0, bytesIn: 0n, bytesOut: 0n, uptimeSeconds: 35n })).toBe(true);

    const window = firstLoginActivationWindow({
      observedAt: new Date("2026-12-06T08:00:00.000Z"),
      sessionUptimeSeconds: [35],
      validitySeconds: 3_600,
    });
    expect(window.startsAt.toISOString()).toBe("2026-12-06T07:59:25.000Z");
    expect(window.expiresAt.toISOString()).toBe("2026-12-06T08:59:25.000Z");
  });
});
