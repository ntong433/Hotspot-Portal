import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const hoisted = vi.hoisted(() => {
  const dbMock = {
    pppoeAccount: {
      findFirst: vi.fn(),
      update: vi.fn(),
      create: vi.fn(),
    },
    networkDevice: {
      findMany: vi.fn(),
      update: vi.fn(),
    },
    router: {
      findMany: vi.fn(),
    },
    routerInterface: {
      findMany: vi.fn(),
    },
    cpeAdoptionCandidate: {
      findMany: vi.fn(),
      upsert: vi.fn(),
    },
    cpeDevice: {
      update: vi.fn(),
    },
  };
  return { dbMock };
});

vi.mock("@/lib/db", () => ({ db: hoisted.dbMock }));

import {
  formatPppCallerIdMac,
  parseArpEntryRecord,
  parseBridgeHostRecord,
  parseIpNeighborRecord,
  parsePppActiveRecord,
  parsePppSecretRecord,
  parseWirelessRegistrationRecord,
  RouterOsError,
} from "./routeros";
import { inferVendorFromDiscovery, lookupOuiVendor, normalizeMacUppercase } from "./network/oui";
import { buildDiscoveryCandidates, syncRouterDiscoveryAndPppoe } from "./network/discovery";

beforeAll(() => {
  process.env.DATABASE_URL = "postgresql://test:test@127.0.0.1:5432/test";
  process.env.APP_URL = "https://portal.example.com";
  process.env.SESSION_SECRET = "unit-test-session-secret-that-is-at-least-32-characters";
  process.env.CREDENTIAL_ENCRYPTION_KEY = "unit-test-encryption-key-that-is-at-least-32-characters";
  Object.assign(process.env, { NODE_ENV: "test" });
});

beforeEach(() => {
  vi.clearAllMocks();
});

describe("Stage 3 — MikroTik PPPoE, Layer-2 discovery parsers & OUI lookup", () => {
  describe("RouterOS v7 REST defensive string parsers & uppercase caller-id", () => {
    it("parses string-typed /rest/ppp/secret and enforces UPPERCASE caller-id MAC", () => {
      const secret = parsePppSecretRecord({
        ".id": "*A1",
        name: "bonny-home-14",
        service: "pppoe",
        profile: "home-20mbps",
        "caller-id": "50-c7-bf-11-22-33",
        "remote-address": "10.200.0.14",
        disabled: "false",
        comment: "Subscriber house 14",
      });

      expect(secret.id).toBe("*A1");
      expect(secret.name).toBe("bonny-home-14");
      expect(secret.callerId).toBe("50:C7:BF:11:22:33");
      expect(secret.disabled).toBe(false);
      expect(secret.remoteAddress).toBe("10.200.0.14");

      expect(formatPppCallerIdMac("aa-bb-cc-dd-ee-ff")).toBe("AA:BB:CC:DD:EE:FF");
      expect(formatPppCallerIdMac("aabb.ccdd.eeff")).toBe("AA:BB:CC:DD:EE:FF");
      expect(() => formatPppCallerIdMac("invalid-mac")).toThrow(RouterOsError);
    });

    it("parses string-typed /rest/ppp/active, /rest/ip/neighbor, wireless reg, bridge host, and ARP", () => {
      const active = parsePppActiveRecord({
        ".id": "*800001",
        name: "bonny-home-14",
        service: "pppoe",
        "caller-id": "50:c7:bf:11:22:33",
        address: "10.200.0.14",
        uptime: "1d2h30m10s",
        "rx-byte": "104857600",
        "tx-byte": "20971520",
      });
      expect(active.callerId).toBe("50:C7:BF:11:22:33");
      expect(active.uptimeSeconds).toBe(86400 + 7200 + 1800 + 10);
      expect(active.rxBytes).toBe(104857600n);
      expect(active.txBytes).toBe(20971520n);

      const neighbor = parseIpNeighborRecord({
        ".id": "*1",
        interface: "ether3",
        address4: "10.90.0.20",
        "mac-address": "c0:74:ad:aa:bb:cc",
        identity: "GWN7664LR-North",
        platform: "Grandstream",
        version: "1.0.25.20",
        "discovered-by": "lldp",
      });
      expect(neighbor.macAddress).toBe("C0:74:AD:AA:BB:CC");
      expect(neighbor.identity).toBe("GWN7664LR-North");
      expect(neighbor.address).toBe("10.90.0.20");

      const reg = parseWirelessRegistrationRecord({
        ".id": "*2",
        interface: "wifi1",
        "mac-address": "e8-94-f6-10-20-30",
        ssid: "JayTech-Backhaul",
        "signal-strength": "-61@54Mbps",
        uptime: "4h12m",
        bytes: "500000,1200000",
      });
      expect(reg.macAddress).toBe("E8:94:F6:10:20:30");
      expect(reg.signalDbm).toBe(-61);
      expect(reg.txBytes).toBe(500000n);
      expect(reg.rxBytes).toBe(1200000n);

      const bridgeHost = parseBridgeHostRecord({
        ".id": "*3",
        "mac-address": "50:c7:bf:44:55:66",
        "on-interface": "ether4",
        bridge: "bridge-lan",
        vid: "10",
        dynamic: "true",
        local: "false",
        invalid: "false",
      });
      expect(bridgeHost.macAddress).toBe("50:C7:BF:44:55:66");
      expect(bridgeHost.vid).toBe(10);
      expect(bridgeHost.local).toBe(false);

      const arp = parseArpEntryRecord({
        ".id": "*4",
        address: "10.90.0.55",
        "mac-address": "74:83:c2:01:02:03",
        interface: "bridge-lan",
        dynamic: "true",
        complete: "true",
        disabled: "false",
        invalid: "false",
      });
      expect(arp.macAddress).toBe("74:83:C2:01:02:03");
      expect(arp.complete).toBe(true);
    });
  });

  describe("OUI vendor lookup", () => {
    it("identifies TP-Link, Grandstream, MikroTik, Ubiquiti, Ruijie, Cambium, and Mimosa prefixes", () => {
      expect(lookupOuiVendor("50:c7:bf:aa:bb:cc")?.vendorName).toBe("TP-Link");
      expect(lookupOuiVendor("c0-74-ad-11-22-33")?.vendorName).toBe("Grandstream");
      expect(lookupOuiVendor("48:a9:8a:01:02:03")?.vendorName).toBe("MikroTik");
      expect(lookupOuiVendor("78:8a:20:99:88:77")?.vendorName).toBe("Ubiquiti");
      expect(lookupOuiVendor("58:69:6c:00:00:01")?.vendorName).toBe("Ruijie");
      expect(lookupOuiVendor("00:04:56:00:00:01")?.vendorName).toBe("Cambium");
      expect(lookupOuiVendor("20:b5:c6:00:00:01")?.vendorName).toBe("Mimosa");
      expect(normalizeMacUppercase("e8-94-f6-ab-cd-ef")).toBe("E8:94:F6:AB:CD:EF");

      expect(
        inferVendorFromDiscovery({ macAddress: "02:00:00:00:00:01", identity: "CPE210-Roof" })?.vendorName,
      ).toBe("TP-Link");
    });
  });

  describe("End-to-end 5-source discovery queueing (PPPoE CPE & bridged Client-mode TP-Link CPE210)", () => {
    it("discovers both a PPPoE-dialing CPE and a bridged Layer-2 TP-Link CPE210 (no IP/PPPoE) while skipping adopted/ignored MACs", async () => {
      const router = {
        id: "router-mantbox",
        tenantId: "tenant-1",
        siteId: "site-bonny",
        deviceRole: "GATEWAY_COMPOSITE" as const,
        capabilities: ["HOTSPOT_GATEWAY", "WIRELESS_RADIO", "SECTOR_MONITOR", "DHCP_ARP"] as const,
      };

      const fakeClient = {
        listPppSecrets: vi.fn().mockResolvedValue([
          parsePppSecretRecord({
            ".id": "*1",
            name: "pppoe-user-1",
            profile: "home-20mbps",
            "caller-id": "48:a9:8a:11:22:33",
            disabled: "false",
          }),
        ]),
        listPppActive: vi.fn().mockResolvedValue([
          parsePppActiveRecord({
            ".id": "*10",
            name: "pppoe-user-1",
            "caller-id": "48:a9:8a:11:22:33",
            address: "10.200.0.10",
            uptime: "2h",
            "rx-byte": "5000",
            "tx-byte": "2500",
          }),
        ]),
        // Bridged Client-mode TP-Link CPE210 — NO IP, NO PPPoE, seen in WIRELESS_REG & BRIDGE_HOST!
        listWirelessRegistrations: vi.fn().mockResolvedValue([
          parseWirelessRegistrationRecord({
            ".id": "*20",
            interface: "wifi1",
            "mac-address": "50:c7:bf:21:00:01",
            ssid: "JayTech-Sector-1",
            signal: "-64",
          }),
        ]),
        listBridgeHosts: vi.fn().mockResolvedValue([
          parseBridgeHostRecord({
            ".id": "*30",
            "mac-address": "50:c7:bf:21:00:01",
            "on-interface": "wifi1",
            bridge: "bridge-hs",
            local: "false",
          }),
          // Another bridged CPE210 behind a switch port (BRIDGE_HOST only, no IP, no wireless reg)
          parseBridgeHostRecord({
            ".id": "*31",
            "mac-address": "e8:94:f6:21:00:02",
            "on-interface": "ether3",
            bridge: "bridge-hs",
            local: "false",
          }),
          // Router's own local bridge MAC must be skipped
          parseBridgeHostRecord({
            ".id": "*32",
            "mac-address": "48:a9:8a:ff:ff:ff",
            "on-interface": "bridge-hs",
            local: "true",
          }),
        ]),
        listIpNeighbors: vi.fn().mockResolvedValue([
          parseIpNeighborRecord({
            ".id": "*40",
            interface: "ether2",
            address4: "10.90.0.30",
            "mac-address": "c0:74:ad:30:30:30",
            identity: "GWN7664LR-East",
            platform: "Grandstream",
          }),
        ]),
        listArpEntries: vi.fn().mockResolvedValue([
          // Already ignored MAC — must NOT be re-upserted
          parseArpEntryRecord({
            ".id": "*50",
            address: "10.90.0.99",
            "mac-address": "78:8a:20:99:99:99",
            interface: "bridge-hs",
            complete: "true",
          }),
        ]),
      };

      hoisted.dbMock.pppoeAccount.findFirst.mockResolvedValue(null);
      hoisted.dbMock.pppoeAccount.create.mockResolvedValue({ id: "pppoe-1" });
      hoisted.dbMock.networkDevice.findMany.mockResolvedValue([]);
      hoisted.dbMock.router.findMany.mockResolvedValue([]);
      hoisted.dbMock.routerInterface.findMany.mockResolvedValue([]);
      hoisted.dbMock.cpeAdoptionCandidate.findMany.mockResolvedValue([
        { macAddress: "78:8A:20:99:99:99" }, // IGNORED
      ]);
      hoisted.dbMock.cpeAdoptionCandidate.upsert.mockResolvedValue({});

      const summary = await syncRouterDiscoveryAndPppoe(router, fakeClient);

      expect(summary.pppoeSynced).toBe(1);
      expect(summary.candidatesDiscovered).toBe(4);

      const upsertedByMac = new Map<string, Record<string, unknown>>(
        hoisted.dbMock.cpeAdoptionCandidate.upsert.mock.calls.map((call) => {
          const arg = call[0] as { create: Record<string, unknown> };
          return [String(arg.create.macAddress), arg.create];
        }),
      );

      // 1. PPPoE-dialing CPE
      expect(upsertedByMac.get("48:A9:8A:11:22:33")).toMatchObject({
        discoverySource: "PPPOE_ACTIVE",
        pppoeUsername: "pppoe-user-1",
        ipAddress: "10.200.0.10",
        detectedVendor: "MikroTik",
      });

      // 2. Bridged Client-mode TP-Link CPE210 via WIRELESS_REG + BRIDGE_HOST (no IP, no PPPoE)
      expect(upsertedByMac.get("50:C7:BF:21:00:01")).toMatchObject({
        discoverySource: "WIRELESS_REG",
        ipAddress: null,
        pppoeUsername: null,
        detectedVendor: "TP-Link",
        signalDbm: -64,
        ingressInterface: "wifi1",
      });

      // 3. Bridged TP-Link CPE210 behind wired switch port via BRIDGE_HOST only (no IP)
      expect(upsertedByMac.get("E8:94:F6:21:00:02")).toMatchObject({
        discoverySource: "BRIDGE_HOST",
        ipAddress: null,
        detectedVendor: "TP-Link",
        ingressInterface: "ether3",
      });

      // 4. Grandstream AP via LLDP_NEIGHBOR
      expect(upsertedByMac.get("C0:74:AD:30:30:30")).toMatchObject({
        discoverySource: "LLDP_NEIGHBOR",
        hostname: "GWN7664LR-East",
        detectedVendor: "Grandstream",
        ipAddress: "10.90.0.30",
      });

      // Ignored & local MACs must NOT be queued
      expect(upsertedByMac.has("78:8A:20:99:99:99")).toBe(false);
      expect(upsertedByMac.has("48:A9:8A:FF:FF:FF")).toBe(false);
    });

    it("rejects multicast and broadcast MAC addresses in buildDiscoveryCandidates", () => {
      const candidates = buildDiscoveryCandidates({
        pppActive: [],
        wirelessRegs: [],
        bridgeHosts: [
          parseBridgeHostRecord({ "mac-address": "01:00:5E:00:00:01", "on-interface": "ether1", local: "false" }),
          parseBridgeHostRecord({ "mac-address": "FF:FF:FF:FF:FF:FF", "on-interface": "ether1", local: "false" }),
        ],
        ipNeighbors: [],
        arpEntries: [],
      });
      expect(candidates).toHaveLength(0);
    });
  });
});
