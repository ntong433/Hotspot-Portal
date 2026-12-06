import { describe, expect, it } from "vitest";
import { reconcileRouterOsCapabilities } from "./device-capabilities";

const baseSnapshot = {
  wifi: [
    { name: "wifi1", "configuration.mode": "ap", "configuration.ssid": "JaySoln", "datapath.bridge": "brMgmt", running: "true", disabled: "false" },
    { name: "wifi2", "configuration.mode": "ap", "configuration.ssid": "JayyTech", "datapath.bridge": "bridgeLocal", running: "false", disabled: "false" },
  ],
  bridges: [{ name: "brMgmt" }, { name: "bridgeLocal" }],
  bridgePorts: [],
  routes: [{ "dst-address": "0.0.0.0/0", active: "true" }],
  dhcpClients: [{ interface: "ether1", status: "bound" }],
  hotspotServers: [],
  hotspotProfiles: [{ name: "default", "html-directory": "hotspot" }],
  hotspotUserProfiles: [{ name: "default" }],
  hotspotActive: [],
  pppoeServers: [],
  queues: [],
  queueTrees: [],
  radius: [],
};

describe("RouterOS multi-role capability reconciliation", () => {
  it("keeps one device while detecting router, gateway, AP, sector and monitoring roles", () => {
    const result = reconcileRouterOsCapabilities({ snapshot: baseSnapshot, model: "L22UGS-5HaxD2HaxD-15S", routerOnline: true, monitoringAvailable: true });
    expect(result.roles.map((item) => item.role)).toEqual(expect.arrayContaining(["ROUTER", "INTERNET_GATEWAY", "ACCESS_POINT", "SECTOR_ACCESS_POINT", "MONITORING_TARGET"]));
    expect(result.context).toMatchObject({ managementRadio: "wifi1", managementSsid: "JaySoln", managementBridge: "brMgmt", customerRadio: "wifi2", customerSsid: "JayyTech", customerBridge: "bridgeLocal" });
    expect(result.roles.find((item) => item.role === "HOTSPOT_GATEWAY")?.status).toBe("REQUIRES_SETUP");
    expect(result.roles.find((item) => item.role === "PPPOE_GATEWAY")?.status).toBe("REQUIRES_SETUP");
  });

  it("marks an enabled discovered HotSpot as operational without changing the physical identity", () => {
    const result = reconcileRouterOsCapabilities({ snapshot: { ...baseSnapshot, hotspotServers: [{ name: "hotspot-main", profile: "jaytech-hotspot", disabled: "false", invalid: "false" }], hotspotProfiles: [{ name: "jaytech-hotspot", "html-directory": "flash/jaytech-hotspot" }] }, model: "mANTBox ax 15s", routerOnline: true, monitoringAvailable: true });
    expect(result.roles.find((item) => item.role === "HOTSPOT_GATEWAY")?.status).toBe("OPERATIONAL");
    expect(result.capabilities.find((item) => item.capability === "HOTSPOT_PORTAL")?.configured).toBe(true);
  });
});
