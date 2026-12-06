import { describe, expect, it } from "vitest";
import { hasNetworkDeviceRole, networkDeviceRoles } from "./device-roles";

describe("network device operational roles", () => {
  it("classifies an integrated MikroTik router with Wi-Fi as both router and access point", () => {
    const device = { type: "ROUTER", capabilities: ["DEVICE_DISCOVERY", "MONITORING", "WIFI_CONFIGURATION"] };
    expect(networkDeviceRoles(device)).toEqual(["ROUTER", "ACCESS_POINT"]);
    expect(hasNetworkDeviceRole(device, "ACCESS_POINT")).toBe(true);
  });

  it("keeps a wired router out of the access-point inventory", () => {
    expect(networkDeviceRoles({ type: "ROUTER", capabilities: ["DEVICE_DISCOVERY", "MONITORING"] })).toEqual(["ROUTER"]);
  });
});
