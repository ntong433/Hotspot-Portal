import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const hoisted = vi.hoisted(() => {
  const txMock = {
    router: {
      update: vi.fn(),
    },
    networkDevice: {
      update: vi.fn(),
    },
    routerMetricSample: {
      create: vi.fn(),
    },
    routerInterface: {
      upsert: vi.fn(),
    },
  };

  const dbMock = {
    $transaction: vi.fn(async (arg: unknown) => {
      if (typeof arg === "function") return (arg as (tx: typeof txMock) => Promise<unknown>)(txMock);
      if (Array.isArray(arg)) return Promise.all(arg);
      return null;
    }),
    router: {
      findFirst: vi.fn(),
      findFirstOrThrow: vi.fn(),
      findUnique: vi.fn(),
      update: vi.fn(),
    },
    routerCredential: {
      findUnique: vi.fn(),
    },
    networkDevice: {
      update: vi.fn(),
    },
    job: {
      updateMany: vi.fn(),
    },
    order: {
      findFirst: vi.fn(),
    },
  };

  const routerRequestMock = vi.fn();

  return { txMock, dbMock, routerRequestMock };
});

vi.mock("@/lib/db", () => ({ db: hoisted.dbMock }));

vi.mock("@/lib/outage-monitoring", () => ({
  recordOutageMonitoringObservation: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@/lib/routeros", async () => {
  const actual = await vi.importActual<typeof import("@/lib/routeros")>("@/lib/routeros");
  class MockRouterOsClient {
    request = hoisted.routerRequestMock;
  }
  return { ...actual, RouterOsClient: MockRouterOsClient };
});

import { encryptSecret } from "./crypto";
import {
  DEFAULT_CAPABILITIES_BY_ROLE,
  getAllowedDeviceTabs,
  hasCapability,
  resolveDeviceCapabilities,
  shouldPollWirelessMetrics,
} from "./network/capabilities";
import {
  getNetworkAdapter,
  MikroTikNetworkAdapter,
  NetworkAdapterError,
  RadiusNetworkAdapter,
} from "./adapters/network/registry";
import {
  normalizeIpv4Address,
  normalizeMacAddress,
  parseCaptivePortalParams,
} from "./adapters/captive-portal";
import { provisionOrder, selectProvisioningRouter } from "./fulfillment";
import { syncMonitoring } from "@/worker/processors";

const TEST_ENC_KEY = "unit-test-encryption-key-that-is-at-least-32-characters";

beforeAll(() => {
  process.env.DATABASE_URL = "postgresql://test:test@127.0.0.1:5432/test";
  process.env.APP_URL = "https://portal.example.com";
  process.env.SESSION_SECRET = "unit-test-session-secret-that-is-at-least-32-characters";
  process.env.CREDENTIAL_ENCRYPTION_KEY = TEST_ENC_KEY;
  Object.assign(process.env, { NODE_ENV: "test" });
});

beforeEach(() => {
  vi.clearAllMocks();
});

describe("Stage 2 — Capability-based device model & core adapters", () => {
  describe("Capability resolution and tab gating", () => {
    it("hides wireless/sector/RF/connected-clients tabs for GATEWAY_STANDALONE (RB5009/hEX/CCR)", () => {
      const standaloneGateway = {
        deviceRole: "GATEWAY_STANDALONE" as const,
        capabilities: [...DEFAULT_CAPABILITIES_BY_ROLE.GATEWAY_STANDALONE],
        routerId: "router-rb5009",
      };

      expect(hasCapability(standaloneGateway, "HOTSPOT_GATEWAY")).toBe(true);
      expect(hasCapability(standaloneGateway, "PPPOE_SERVER")).toBe(true);
      expect(hasCapability(standaloneGateway, "WIRELESS_RADIO")).toBe(false);
      expect(hasCapability(standaloneGateway, "SECTOR_MONITOR")).toBe(false);
      expect(shouldPollWirelessMetrics(standaloneGateway)).toBe(false);

      const tabs = getAllowedDeviceTabs(standaloneGateway);
      expect(tabs).toContain("overview");
      expect(tabs).toContain("router_wan");
      expect(tabs).toContain("interfaces");
      expect(tabs).toContain("hotspot");
      expect(tabs).toContain("active_sessions");
      expect(tabs).toContain("captive_portal");
      expect(tabs).toContain("pppoe");
      expect(tabs).toContain("bandwidth");
      expect(tabs).not.toContain("wireless_ap");
      expect(tabs).not.toContain("sector_monitor");
      expect(tabs).not.toContain("rf_coverage");
      expect(tabs).not.toContain("connected_clients");
    });

    it("retains wireless, sector, RF, connected-clients, and HotSpot tabs for GATEWAY_COMPOSITE (mANTBox)", () => {
      const mantbox = {
        deviceRole: "GATEWAY_COMPOSITE" as const,
        capabilities: [...DEFAULT_CAPABILITIES_BY_ROLE.GATEWAY_COMPOSITE],
        routerId: "router-mantbox",
      };

      expect(shouldPollWirelessMetrics(mantbox)).toBe(true);
      const tabs = getAllowedDeviceTabs(mantbox);
      expect(tabs).toContain("hotspot");
      expect(tabs).toContain("captive_portal");
      expect(tabs).toContain("wireless_ap");
      expect(tabs).toContain("sector_monitor");
      expect(tabs).toContain("rf_coverage");
      expect(tabs).toContain("connected_clients");
      expect(tabs).not.toContain("pppoe");
    });

    it("derives correct capabilities for SWITCH, ACCESS_POINT, CPE_BRIDGE, and CPE_PPPOE roles", () => {
      expect(resolveDeviceCapabilities({ deviceRole: "SWITCH" })).toEqual([
        "L2_SWITCH",
        "POE_PORTS",
        "SNMP_POLL",
      ]);
      expect(resolveDeviceCapabilities({ deviceRole: "ACCESS_POINT" })).toEqual([
        "WIRELESS_AP",
        "WIRELESS_RADIO",
        "CONTROLLER_SYNC",
        "SNMP_POLL",
      ]);
      expect(resolveDeviceCapabilities({ deviceRole: "CPE_BRIDGE" })).toEqual([
        "BRIDGE_CPE",
        "WIRELESS_RADIO",
        "SNMP_POLL",
      ]);
      expect(resolveDeviceCapabilities({ deviceRole: "CPE_PPPOE" })).toEqual([
        "PPPOE_CPE",
        "WIRELESS_RADIO",
        "SNMP_POLL",
      ]);

      const switchTabs = getAllowedDeviceTabs({ deviceRole: "SWITCH" });
      expect(switchTabs).toEqual(["overview", "diagnostics", "activation"]);

      const cpePppoeTabs = getAllowedDeviceTabs({ deviceRole: "CPE_PPPOE" });
      expect(cpePppoeTabs).toContain("pppoe");
      expect(cpePppoeTabs).toContain("wireless_ap");
      expect(cpePppoeTabs).not.toContain("hotspot");
    });

    it("falls back to legacy roleAssignments when explicit capabilities and deviceRole are absent", () => {
      const legacyCapabilities = resolveDeviceCapabilities({
        roleAssignments: [
          { role: "HOTSPOT_GATEWAY", status: "OPERATIONAL" },
          { role: "SECTOR_ACCESS_POINT", status: "OPERATIONAL" },
          { role: "PPPOE_GATEWAY", status: "UNSUPPORTED" },
        ],
      });
      expect(legacyCapabilities).toContain("HOTSPOT_GATEWAY");
      expect(legacyCapabilities).toContain("WIRELESS_RADIO");
      expect(legacyCapabilities).toContain("SECTOR_MONITOR");
      expect(legacyCapabilities).not.toContain("PPPOE_SERVER");
    });
  });

  describe("Standalone MikroTik monitoring skips wireless queries cleanly", () => {
    it("does not query interface/wifi endpoints for GATEWAY_STANDALONE and stays ONLINE", async () => {
      const router = {
        id: "router-rb5009",
        tenantId: "tenant-1",
        deviceId: "dev-rb5009",
        name: "Bonny Core RB5009",
        deviceRole: "GATEWAY_STANDALONE",
        vendorType: "MIKROTIK",
        capabilities: ["HOTSPOT_GATEWAY", "PPPOE_SERVER", "DHCP_ARP", "CHANGE_PLANS"],
        baseUrl: "https://10.90.0.1/rest",
        apiUsername: "api-user",
        encryptedPassword: encryptSecret("secret-pass", TEST_ENC_KEY),
        encryptedCaPem: null,
        tlsFingerprint: null,
        allowSelfSigned: true,
      };

      hoisted.dbMock.router.findFirstOrThrow.mockResolvedValue(router);
      hoisted.dbMock.routerCredential.findUnique.mockResolvedValue(null);
      hoisted.dbMock.job.updateMany.mockResolvedValue({ count: 0 });
      hoisted.routerRequestMock.mockImplementation(async (path: string) => {
        if (path === "system/resource") {
          return [{ version: "7.16.2", "board-name": "RB5009UG+S+", "serial-number": "RB5009-SN", uptime: "2d3h", "cpu-load": "4", "free-memory": "800000000" }];
        }
        if (path === "system/health") {
          return [{ name: "temperature", value: "38" }];
        }
        if (path === "interface") {
          return [{ ".id": "*1", name: "ether1", type: "ether", running: "true", disabled: "false", "rx-byte": "1000", "tx-byte": "2000" }];
        }
        if (path === "ip/hotspot") {
          return [{ ".id": "*1", name: "hs-bonny", disabled: "false", invalid: "false" }];
        }
        throw new Error(`Unexpected RouterOS path queried: ${path}`);
      });

      const result = await syncMonitoring("router-rb5009", "tenant-1");

      const requestedPaths = hoisted.routerRequestMock.mock.calls.map((call) => call[0]);
      expect(requestedPaths).toContain("system/resource");
      expect(requestedPaths).toContain("interface");
      expect(requestedPaths).toContain("ip/hotspot");
      expect(requestedPaths).not.toContain("interface/wifi");
      expect(requestedPaths).not.toContain("interface/wifi/registration-table");

      expect(result.wirelessClientCount).toBe(0);
      expect(hoisted.txMock.router.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: "router-rb5009" },
          data: expect.objectContaining({ status: "ONLINE", model: "RB5009UG+S+", lastError: null }),
        }),
      );
    });

    it("queries interface/wifi endpoints for GATEWAY_COMPOSITE (mANTBox)", async () => {
      const router = {
        id: "router-mantbox",
        tenantId: "tenant-1",
        deviceId: null,
        name: "Bonny Sector mANTBox",
        deviceRole: "GATEWAY_COMPOSITE",
        vendorType: "MIKROTIK",
        capabilities: ["HOTSPOT_GATEWAY", "WIRELESS_RADIO", "SECTOR_MONITOR", "DHCP_ARP", "CHANGE_PLANS"],
        baseUrl: "https://10.90.0.2/rest",
        apiUsername: "api-user",
        encryptedPassword: encryptSecret("secret-pass", TEST_ENC_KEY),
        encryptedCaPem: null,
        tlsFingerprint: null,
        allowSelfSigned: true,
      };

      hoisted.dbMock.router.findFirstOrThrow.mockResolvedValue(router);
      hoisted.dbMock.routerCredential.findUnique.mockResolvedValue(null);
      hoisted.dbMock.job.updateMany.mockResolvedValue({ count: 0 });
      hoisted.routerRequestMock.mockImplementation(async (path: string) => {
        if (path === "system/resource") return [{ version: "7.16.2", "board-name": "mANTBox ax 15s", uptime: "1h" }];
        if (path === "system/health") return [];
        if (path === "interface") return [];
        if (path === "interface/wifi") return [{ name: "wifi1", running: "true" }];
        if (path === "interface/wifi/registration-table") return [{ "mac-address": "AA:BB:CC:DD:EE:01", signal: "-58" }];
        if (path === "ip/hotspot") return [{ disabled: "false", invalid: "false" }];
        return [];
      });

      const result = await syncMonitoring("router-mantbox", "tenant-1");

      const requestedPaths = hoisted.routerRequestMock.mock.calls.map((call) => call[0]);
      expect(requestedPaths).toContain("interface/wifi");
      expect(requestedPaths).toContain("interface/wifi/registration-table");
      expect(result.wirelessClientCount).toBe(1);
    });
  });

  describe("Capability-gated and site-scoped provisioning selection", () => {
    it("filters selectProvisioningRouter by HOTSPOT_GATEWAY capability and siteId", async () => {
      hoisted.dbMock.router.findFirst.mockResolvedValue({ id: "router-site-a" });

      const selected = await selectProvisioningRouter("tenant-1", "site-bonny-2");

      expect(selected).toEqual({ id: "router-site-a" });
      expect(hoisted.dbMock.router.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            tenantId: "tenant-1",
            status: { in: ["ONLINE", "DEGRADED"] },
            capabilities: { has: "HOTSPOT_GATEWAY" },
            siteId: "site-bonny-2",
          },
          orderBy: { lastSeenAt: "desc" },
        }),
      );
    });

    it("rejects provisioning against a router that lacks HOTSPOT_GATEWAY capability", async () => {
      hoisted.dbMock.order.findFirst.mockResolvedValue({
        id: "order-1",
        tenantId: "tenant-1",
        status: "PAID_PENDING_PROVISIONING",
        renewalOfId: null,
        payments: [{ status: "SUCCESS" }],
        plan: { siteId: "site-1" },
        customer: { siteId: "site-1" },
        voucher: { id: "v-1", status: "PENDING", routerId: "router-ap-only", subscription: null },
      });
      hoisted.dbMock.router.findUnique.mockResolvedValue({
        id: "router-ap-only",
        name: "Grandstream Sector AP",
        deviceRole: "ACCESS_POINT",
        capabilities: ["WIRELESS_AP", "WIRELESS_RADIO", "SNMP_POLL"],
      });

      await expect(provisionOrder("order-1", "tenant-1")).rejects.toThrow(
        "Router 'Grandstream Sector AP' does not have HOTSPOT_GATEWAY capability",
      );
    });
  });

  describe("Network Enforcement Adapter registry", () => {
    it("resolves MikroTikNetworkAdapter for MIKROTIK and RadiusNetworkAdapter for GENERIC_RADIUS", async () => {
      const mikrotik = getNetworkAdapter("MIKROTIK");
      expect(mikrotik).toBeInstanceOf(MikroTikNetworkAdapter);
      expect(mikrotik.vendor).toBe("MIKROTIK");

      const radius = getNetworkAdapter("GENERIC_RADIUS");
      expect(radius).toBeInstanceOf(RadiusNetworkAdapter);
      expect(radius.vendor).toBe("GENERIC_RADIUS");

      const dummyTarget = {
        baseUrl: "https://radius.internal",
        apiUsername: "rad",
        encryptedPassword: "enc",
        encryptedCaPem: null,
        tlsFingerprint: null,
        allowSelfSigned: false,
      };

      await expect(radius.testConnection(dummyTarget)).rejects.toMatchObject({
        name: "NetworkAdapterError",
        code: "NOT_CONFIGURED",
      });
      await expect(radius.listActiveSessions(dummyTarget)).rejects.toMatchObject({
        name: "NetworkAdapterError",
        code: "NOT_CONFIGURED",
      });
      await expect(radius.discoverCapabilities(dummyTarget)).rejects.toMatchObject({
        name: "NetworkAdapterError",
        code: "NOT_CONFIGURED",
      });
    });

    it("throws UNSUPPORTED_VENDOR for unimplemented vendor enforcement targets", () => {
      expect(() => getNetworkAdapter("TPLINK_OMADA")).toThrow(NetworkAdapterError);
      try {
        getNetworkAdapter("TPLINK_OMADA");
      } catch (err) {
        expect(err).toBeInstanceOf(NetworkAdapterError);
        expect((err as NetworkAdapterError).code).toBe("UNSUPPORTED_VENDOR");
      }
    });
  });

  describe("Vendor-neutral captive portal adapter", () => {
    const allowedHosts = new Set(["10.5.50.1", "gw.bonny.jaytech.ng"]);

    it("normalizes MikroTik redirect parameters and validates gateway host allowlist", () => {
      const params = new URLSearchParams({
        "link-login-only": "http://10.5.50.1/login",
        mac: "aa-bb-cc-dd-ee-ff",
        ip: "10.5.50.42",
        "link-orig": "https://example.com/welcome",
        routerId: "router-1",
      });

      const ctx = parseCaptivePortalParams(params, { allowedGatewayHosts: allowedHosts });
      expect(ctx).toEqual({
        vendor: "mikrotik",
        gatewayLoginUrl: "http://10.5.50.1/login",
        clientMac: "AA:BB:CC:DD:EE:FF",
        clientIp: "10.5.50.42",
        apMac: null,
        ssid: null,
        origUrl: "https://example.com/welcome",
        routerId: "router-1",
        error: null,
      });
    });

    it("normalizes TP-Link Omada redirect parameters", () => {
      const ctx = parseCaptivePortalParams(
        {
          clientMac: "112233445566",
          clientIp: "192.168.10.25",
          apMac: "aa-11-bb-22-cc-33",
          ssidName: "JayTech-Bonny",
          redirectUrl: "https://news.ycombinator.com/",
          loginUrl: "https://gw.bonny.jaytech.ng/portal/auth",
        },
        { allowedGatewayHosts: allowedHosts },
      );

      expect(ctx.vendor).toBe("omada");
      expect(ctx.clientMac).toBe("11:22:33:44:55:66");
      expect(ctx.clientIp).toBe("192.168.10.25");
      expect(ctx.apMac).toBe("AA:11:BB:22:CC:33");
      expect(ctx.ssid).toBe("JayTech-Bonny");
      expect(ctx.gatewayLoginUrl).toBe("https://gw.bonny.jaytech.ng/portal/auth");
      expect(ctx.origUrl).toBe("https://news.ycombinator.com/");
    });

    it("normalizes Grandstream GWN redirect parameters", () => {
      const ctx = parseCaptivePortalParams(
        {
          client_mac: "de:ad:be:ef:00:01",
          client_ip: "172.16.4.9",
          ap_mac: "00:0b:82:aa:bb:cc",
          ssid: "Bonny-Sector-North",
          login_url: "https://gw.bonny.jaytech.ng/gwn/login",
          orig_url: "https://portal.example.com/after",
        },
        { allowedGatewayHosts: allowedHosts },
      );

      expect(ctx.vendor).toBe("grandstream");
      expect(ctx.clientMac).toBe("DE:AD:BE:EF:00:01");
      expect(ctx.apMac).toBe("00:0B:82:AA:BB:CC");
      expect(ctx.ssid).toBe("Bonny-Sector-North");
      expect(ctx.gatewayLoginUrl).toBe("https://gw.bonny.jaytech.ng/gwn/login");
      expect(ctx.origUrl).toBe("https://portal.example.com/after");
    });

    it("normalizes Ubiquiti UniFi redirect parameters", () => {
      const ctx = parseCaptivePortalParams(
        {
          id: "ab:cd:ef:12:34:56",
          ap: "78:8a:20:01:02:03",
          ssid: "UniFi-Bonny-HotSpot",
          url: "http://neverssl.com/",
          login_url: "http://10.5.50.1/guest/s/default/",
        },
        { allowedGatewayHosts: allowedHosts },
      );

      expect(ctx.vendor).toBe("unifi");
      expect(ctx.clientMac).toBe("AB:CD:EF:12:34:56");
      expect(ctx.apMac).toBe("78:8A:20:01:02:03");
      expect(ctx.ssid).toBe("UniFi-Bonny-HotSpot");
      expect(ctx.gatewayLoginUrl).toBe("http://10.5.50.1/guest/s/default/");
      expect(ctx.origUrl).toBe("http://neverssl.com/");
    });

    it("rejects untrusted gatewayLoginUrl hosts and unsafe javascript: origUrl", () => {
      const ctx = parseCaptivePortalParams(
        {
          "link-login-only": "https://evil-phishing.example.net/steal",
          mac: "aa:bb:cc:dd:ee:ff",
          "link-orig": "javascript:alert(1)",
        },
        { allowedGatewayHosts: allowedHosts },
      );

      expect(ctx.gatewayLoginUrl).toBeNull();
      expect(ctx.origUrl).toBeNull();
      expect(normalizeMacAddress("not-a-mac")).toBeNull();
      expect(normalizeIpv4Address("999.1.2.3")).toBeNull();
    });
  });
});
