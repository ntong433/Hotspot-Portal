import { describe, expect, it } from "vitest";
import { buildHotspotExpirySchedule } from "./routeros-expiry";

describe("RouterOS HotSpot expiry schedule", () => {
  it("disconnects only the expired user before disabling the account", () => {
    const schedule = buildHotspotExpirySchedule("rita-ogbodu");

    expect(schedule.schedulerName).toBe("expire-rita-ogbodu");
    expect(schedule.onEvent).toBe(
      '/ip hotspot active remove [find where user="rita-ogbodu"]; /ip hotspot user disable [find where name="rita-ogbodu"]; /system scheduler remove [find where name="expire-rita-ogbodu"]',
    );
    expect(schedule.onEvent.indexOf("active remove")).toBeLessThan(schedule.onEvent.indexOf("user disable"));
  });

  it("rejects values that could inject RouterOS commands", () => {
    expect(() => buildHotspotExpirySchedule('rita\"]; /system reboot')).toThrow("Unsafe HotSpot username");
  });
});
