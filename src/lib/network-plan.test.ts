import { describe, expect, it } from "vitest";
import { buildNetworkChangePlan } from "./network-plan";

describe("router change planning", () => {
  it("blocks an unconfigured router instead of guessing a bridge or radio", () => {
    const plan = buildNetworkChangePlan({ bridges: [], bridgePorts: [], addresses: [], dhcpServers: [], hotspotServers: [], hotspotProfiles: [], hotspotUserProfiles: [], nat: [] });
    expect(plan.some((item) => item.resource === "hotspot-wifi-selection" && item.command.method === "MANUAL_BLOCKER")).toBe(true);
    expect(plan.some((item) => item.resource === "interface/bridge")).toBe(false);
    expect(plan.some((item) => item.desiredData.interface === "wifi2")).toBe(false);
    expect(plan.some((item) => item.resource === "ip/hotspot/user/profile" && item.desiredData.name === "home-connect-100gb")).toBe(true);
    expect(plan.some((item) => item.destructive)).toBe(true);
    expect(plan.some((item) => item.command.method === "MANUAL_APPROVAL")).toBe(true);
  });

  it("does not recreate resources already matching the desired architecture", () => {
    const plan = buildNetworkChangePlan({
      bridges: [{ name: "bridge-hotspot" }],
      bridgePorts: [{ bridge: "bridge-hotspot", interface: "wifi1" }, { bridge: "bridge-hotspot", interface: "wifi2" }],
      wifiDatapaths: [],
      wifi: [{ name: "wifi1", "configuration.ssid": "Customer WiFi", "configuration.mode": "ap", "datapath.bridge": "bridge-hotspot", running: "true" }],
      addresses: [{ address: "10.50.0.1/24", interface: "bridge-hotspot" }],
      dhcpServers: [{ interface: "bridge-hotspot" }],
      hotspotServers: [{ ".id": "*1", interface: "bridge-hotspot", profile: "jaytech-hotspot" }],
      hotspotProfiles: [{ name: "jaytech-hotspot", "login-by": "https,cookie,trial", "trial-uptime-limit": "20m", "trial-uptime-reset": "30d", "ssl-certificate": "hotspot-cert" }],
      hotspotUserProfiles: [{ name: "home-connect-100gb" }, { name: "trial-20m" }],
      certificates: [{ name: "hotspot-cert", trusted: "true", "private-key": "true", invalid: "false", "key-usage": "tls-server" }],
      nat: [{ chain: "srcnat", action: "masquerade" }],
      firewall: [{ chain: "forward", action: "drop", "src-address": "10.50.0.0/24", "dst-address": "192.168.99.0/24" }],
      walledGarden: [{ "dst-host": "portal.example.com", action: "allow" }, { "dst-host": "checkout.paystack.com", action: "allow" }, { "dst-host": "js.paystack.co", action: "allow" }, { "dst-host": "api.paystack.co", action: "allow" }, { "dst-host": "paystack.com", action: "allow" }],
      deviceMode: { hotspot: "true", proxy: "true" },
    });
    expect(plan.filter((item) => item.action === "create")).toHaveLength(0);
    expect(plan).toHaveLength(1);
  });

  it("preserves JaySoln management and targets only JayyTech customer WiFi", () => {
    const plan = buildNetworkChangePlan({
      bridges: [{ name: "brMgmt" }, { name: "bridgeLocal" }],
      bridgePorts: [{ interface: "wifi1", bridge: "brMgmt" }, { interface: "wifi2", bridge: "bridgeLocal" }],
      wifiDatapaths: [],
      wifi: [
        { name: "wifi1", "configuration.ssid": "JaySoln", "configuration.mode": "ap", "datapath.bridge": "brMgmt" },
        { name: "wifi2", "configuration.ssid": "JayyTech", "configuration.mode": "ap", "datapath.bridge": "bridgeLocal" },
      ],
      addresses: [{ ".id": "*1", interface: "brMgmt", address: "192.168.99.1/24" }, { ".id": "*2", interface: "bridgeLocal", address: "192.168.88.1/24" }],
      dhcpServers: [], hotspotServers: [], hotspotProfiles: [], hotspotUserProfiles: [], nat: [], firewall: [],
      deviceMode: { hotspot: "true" },
    });
    expect(plan.some((item) => item.currentData?.interface === "brMgmt" || item.desiredData.interface === "brMgmt")).toBe(false);
    expect(plan.find((item) => item.resource === "ip/address")?.desiredData).toMatchObject({ interface: "bridgeLocal", address: "10.50.0.1/24" });
    expect(plan.find((item) => item.resource === "management-access")?.desiredData).toMatchObject({ preservedManagementSsid: "JaySoln", selectedCustomerRadios: "wifi2", customerBridge: "bridgeLocal" });
  });

  it("blocks approval when the dedicated provisioning group cannot create the mandatory backup", () => {
    const plan = buildNetworkChangePlan({
      bridges: [], bridgePorts: [], wifiDatapaths: [], wifi: [], addresses: [], dhcpServers: [], hotspotServers: [], hotspotProfiles: [], hotspotUserProfiles: [], nat: [],
      userGroups: [{ name: "jaytech-provision-test", policy: "read,write,test,api,rest-api,!sensitive,!ftp" }],
    });
    expect(plan.find((item) => item.resource === "routeros-provisioning-permissions")).toMatchObject({
      command: { method: "MANUAL_BLOCKER" },
      desiredData: { missingPolicies: ["policy", "sensitive"] },
    });
  });

  it("previews switching an existing customer HotSpot server to the reviewed profile", () => {
    const plan = buildNetworkChangePlan({
      bridges: [{ name: "bridgeLocal" }], bridgePorts: [{ interface: "wifi2", bridge: "bridgeLocal" }], wifiDatapaths: [],
      wifi: [{ name: "wifi2", "configuration.ssid": "Customer WiFi", "configuration.mode": "ap", "datapath.bridge": "bridgeLocal", running: "true" }],
      addresses: [{ address: "10.50.0.1/24", interface: "bridgeLocal" }], dhcpServers: [{ name: "customer-dhcp", interface: "bridgeLocal" }],
      hotspotServers: [{ ".id": "*8", name: "existing", interface: "bridgeLocal", profile: "existing-profile" }], hotspotProfiles: [], hotspotUserProfiles: [], nat: [],
      certificates: [{ name: "hotspot-cert", "private-key": "true", invalid: "false", "key-usage": "tls-server" }], deviceMode: { hotspot: "true" },
    });
    expect(plan.find((item) => item.resource === "ip/hotspot" && item.action === "update")).toMatchObject({
      desiredData: { profile: "jaytech-hotspot" },
      command: { method: "PATCH", path: "ip/hotspot", id: "*8" },
      destructive: true,
    });
  });
});
