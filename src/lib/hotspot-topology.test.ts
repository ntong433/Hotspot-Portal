import { describe, expect, it } from "vitest";
import { analyzeHotspotCoverage, discoverHotspotTopology } from "./hotspot-topology";

const pilotSnapshot = {
  wifi: [
    { ".id": "*4", name: "wifi1", "default-name": "wifi1", master: "true", bound: "true", running: "true", disabled: "false", "configuration.mode": "ap", "configuration.ssid": "JaySoln", datapath: "dpMgmt", "datapath.bridge": "brMgmt" },
    { ".id": "*5", name: "wifi2", "default-name": "wifi2", master: "true", bound: "true", running: "true", disabled: "false", "configuration.mode": "ap", "configuration.ssid": "Waterwell Wifi 5ghz", datapath: "dpJayyCustomer", "channel.band": "5ghz-ax" },
    { ".id": "*9", name: "wifiJay2.4", master: "false", bound: "true", running: "false", disabled: "false", "master-interface": "wifi1", "configuration.mode": "ap", "configuration.ssid": "WaterWell Wifi", datapath: "dpJayyCustomer" },
  ],
  wifiDatapaths: [{ name: "dpMgmt", bridge: "brMgmt" }, { name: "dpJayyCustomer", bridge: "bridgeLocal" }],
  bridges: [{ name: "brMgmt" }, { name: "bridgeLocal" }],
  bridgePorts: [{ interface: "wifi1", bridge: "brMgmt" }, { interface: "wifi2", bridge: "bridgeLocal" }, { interface: "wifiJay2.4", bridge: "bridgeLocal" }],
  wifiRegistrations: [],
  addresses: [{ interface: "brMgmt", address: "192.168.99.1/24" }, { interface: "bridgeLocal", address: "10.50.0.1/24" }],
  dhcpServers: [{ name: "DhcpWaterWell", interface: "bridgeLocal", disabled: "false" }],
  dhcpNetworks: [{ address: "10.50.0.0/24", gateway: "10.50.0.1", "dns-server": "1.1.1.1" }],
  dhcpLeases: [{ "active-server": "DhcpWaterWell", "active-address": "10.50.0.250", status: "bound" }],
  nat: [{ chain: "srcnat", action: "masquerade", "src-address": "10.50.0.0/24", disabled: "false" }],
  firewall: [{ chain: "forward", action: "drop", "in-interface": "bridgeLocal", "dst-address": "192.168.99.0/24", disabled: "false" }],
  hotspotServers: [],
  dns: { "allow-remote-requests": "false" },
  deviceMode: { hotspot: "false" },
};

describe("HotSpot WiFi topology discovery", () => {
  it("discovers physical and virtual customer APs without exposing management WiFi", () => {
    const topology = discoverHotspotTopology(pilotSnapshot);
    expect(topology.customerWifi.map((item) => item.name)).toEqual(["wifi2", "wifiJay2.4"]);
    expect(topology.wifi.find((item) => item.name === "wifiJay2.4")).toMatchObject({ ssid: "WaterWell Wifi", kind: "VIRTUAL", parentRadio: "wifi1", bridge: "bridgeLocal", customerSelectable: true });
    expect(topology.wifi.find((item) => item.name === "wifi2")).toMatchObject({ ssid: "Waterwell Wifi 5ghz", kind: "PHYSICAL", bridge: "bridgeLocal" });
    expect(topology.wifi.find((item) => item.name === "wifi1")).toMatchObject({ protectedManagement: true, customerSelectable: false });
  });

  it("targets the shared bridge when both customer SSIDs are selected and reuses DHCP evidence", () => {
    const analysis = analyzeHotspotCoverage(discoverHotspotTopology(pilotSnapshot), ["wifiJay2.4", "wifi2"]);
    expect(analysis).toMatchObject({ valid: true, targetBridge: "bridgeLocal", requiresSeparation: false, natConfigured: true, managementIsolationConfigured: true, hotspotDeviceModeAllowed: false });
    expect(analysis.boundLeases.some((item) => item["active-address"] === "10.50.0.250")).toBe(true);
  });

  it("requires separation for one SSID on a shared bridge", () => {
    const analysis = analyzeHotspotCoverage(discoverHotspotTopology(pilotSnapshot), ["wifiJay2.4"]);
    expect(analysis.valid).toBe(true);
    expect(analysis.requiresSeparation).toBe(true);
    expect(analysis.warnings[0]).toContain("dedicated bridge or VLAN");
  });

  it("rejects protected JaySoln even if a forged form submits it", () => {
    const analysis = analyzeHotspotCoverage(discoverHotspotTopology(pilotSnapshot), ["wifi1"]);
    expect(analysis.valid).toBe(false);
    expect(analysis.errors.join(" ")).toContain("Protected management WiFi");
  });

  it("reports endpoint-specific discovery failures", () => {
    const topology = discoverHotspotTopology({ ...pilotSnapshot, wifiDatapaths: { unavailable: true, error: "RouterOS HTTP 403: not enough permissions" } });
    expect(topology.errors).toContainEqual({ resource: "/interface/wifi/datapath", error: "RouterOS HTTP 403: not enough permissions" });
  });
});
