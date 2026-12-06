import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import snmp from "net-snmp";
import {
  parseGrandstreamGwnVarbinds,
  parseIfMibVarbinds,
  pollSnmpDevice,
  SNMP_OIDS,
  type SnmpSessionLike,
} from "./adapters/monitoring/snmp";
import {
  clearGrandstreamTokenCache,
  clearOmadaTokenCache,
  getControllerAdapter,
  GrandstreamGwnControllerAdapter,
  OmadaControllerAdapter,
} from "./adapters/controllers/registry";

beforeEach(() => {
  vi.clearAllMocks();
  clearOmadaTokenCache();
  clearGrandstreamTokenCache();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("Stage 3 — SNMP telemetry & Vendor Controller adapters", () => {
  describe("SNMPv2c/v3 adapter (IF-MIB + GRANDSTREAM-GWN-MIB + timeouts)", () => {
    it("parses SNMPv2-MIB, 64-bit Counter64 IF-MIB, and GRANDSTREAM-GWN-MIB with graceful N/A on NoSuchObject", async () => {
      const closeSpy = vi.fn();
      const mockSession: SnmpSessionLike = {
        get: vi.fn(async (oids: string[]) => {
          if (oids.includes(SNMP_OIDS.sysDescr)) {
            return [
              { oid: SNMP_OIDS.sysDescr, value: Buffer.from("Grandstream GWN7664LR 1.0.25.20") },
              { oid: SNMP_OIDS.sysUpTime, value: 8640000 }, // 86400s = 1 day
              { oid: SNMP_OIDS.sysName, value: Buffer.from("Bonny-AP-North") },
            ];
          }
          return [
            { oid: SNMP_OIDS.gwnDeviceModel, value: Buffer.from("GWN7664LR") },
            { oid: SNMP_OIDS.gwnFirmwareVersion, value: Buffer.from("1.0.25.20") },
            // Simulate missing OID (NoSuchObject) -> must cleanly yield null ("N/A" in UI)
            { oid: SNMP_OIDS.gwnMacAddress, type: snmp.ObjectType.NoSuchObject, value: null },
            { oid: SNMP_OIDS.gwnConnectedClients, value: 27 },
          ];
        }),
        subtree: vi.fn(async (oid: string) => {
          if (oid === SNMP_OIDS.ifDescr) {
            return [
              { oid: `${SNMP_OIDS.ifDescr}.1`, value: Buffer.from("eth0") },
              { oid: `${SNMP_OIDS.ifDescr}.2`, value: Buffer.from("wifi0") },
            ];
          }
          if (oid === SNMP_OIDS.ifOperStatus) {
            return [
              { oid: `${SNMP_OIDS.ifOperStatus}.1`, value: 1 }, // up
              { oid: `${SNMP_OIDS.ifOperStatus}.2`, value: 2 }, // down
            ];
          }
          if (oid === SNMP_OIDS.ifHCInOctets) {
            return [
              // 64-bit Counter64 Buffer: 0x0000000100000000 = 4294967296 bytes (4 GiB)
              { oid: `${SNMP_OIDS.ifHCInOctets}.1`, type: snmp.ObjectType.Counter64, value: Buffer.from("0000000100000000", "hex") },
            ];
          }
          if (oid === SNMP_OIDS.ifHCOutOctets) {
            return [
              { oid: `${SNMP_OIDS.ifHCOutOctets}.1`, type: snmp.ObjectType.Counter64, value: Buffer.from("0000000040000000", "hex") },
            ];
          }
          return [];
        }),
        close: closeSpy,
      };

      const result = await pollSnmpDevice(
        "10.90.0.21",
        { version: "2c", community: "ro-secret", port: 161, timeoutMs: 2500 },
        { includeGrandstreamGwn: true, sessionFactory: () => mockSession },
      );

      expect(result.reachable).toBe(true);
      expect(result.sysName).toBe("Bonny-AP-North");
      expect(result.uptimeSeconds).toBe(86400);
      expect(result.interfaces).toEqual([
        { index: 1, name: "eth0", operStatus: "up", rxBytes: "4294967296", txBytes: "1073741824" },
        { index: 2, name: "wifi0", operStatus: "down", rxBytes: "0", txBytes: "0" },
      ]);
      expect(result.grandstreamGwn).toEqual({
        model: "GWN7664LR",
        firmwareVersion: "1.0.25.20",
        macAddress: null,
        connectedClients: 27,
        radios: [],
      });
      expect(closeSpy).toHaveBeenCalledTimes(1);
    });

    it("handles SNMP timeout errors cleanly and closes the session", async () => {
      const closeSpy = vi.fn();
      const timeoutSession: SnmpSessionLike = {
        get: vi.fn().mockRejectedValue(new Error("Request timed out")),
        subtree: vi.fn().mockResolvedValue([]),
        close: closeSpy,
      };

      const result = await pollSnmpDevice(
        "10.90.0.250",
        { version: "2c", community: "ro", port: 161, timeoutMs: 2000 },
        { sessionFactory: () => timeoutSession },
      );

      expect(result.reachable).toBe(false);
      expect(result.error).toContain("Request timed out");
      expect(result.interfaces).toEqual([]);
      expect(result.grandstreamGwn).toBeNull();
      expect(closeSpy).toHaveBeenCalledTimes(1);
    });

    it("falls back gracefully in pure IF-MIB and GWN parsers when OIDs are missing", () => {
      const ports = parseIfMibVarbinds({
        ifDescr: [{ oid: `${SNMP_OIDS.ifDescr}.3`, value: Buffer.from("gi0/3") }],
        ifOperStatus: [{ oid: `${SNMP_OIDS.ifOperStatus}.3`, type: snmp.ObjectType.NoSuchInstance, value: null }],
      });
      expect(ports).toEqual([{ index: 3, name: "gi0/3", operStatus: "unknown", rxBytes: "0", txBytes: "0" }]);

      const gwn = parseGrandstreamGwnVarbinds([
        { oid: SNMP_OIDS.gwnConnectedClients, type: snmp.ObjectType.NoSuchObject, value: null },
      ]);
      expect(gwn.connectedClients).toBeNull();
      expect(gwn.model).toBeNull();
    });
  });

  describe("TP-Link Omada Open API adapter (API Key + OAuth2 client-credentials refresh)", () => {
    it("authenticates with API_KEY and syncs sites and outdoor APs", async () => {
      const fetchMock = vi
        .fn()
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ errorCode: 0, result: { data: [{ siteId: "site-1", name: "Bonny Main" }] } }), {
            status: 200,
          }),
        )
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              errorCode: 0,
              result: {
                data: [
                  {
                    mac: "ac-84-c6-11-22-33",
                    name: "EAP225-Outdoor-North",
                    type: "ap",
                    model: "EAP225-Outdoor(EU) v3.0",
                    ip: "10.90.0.41",
                    firmwareVersion: "5.1.6",
                    status: 1,
                    clientNum: 19,
                    uptimeLong: 172800,
                    wp2g: { channel: 6 },
                    wp5g: { channel: 149 },
                    ssids: ["JayTech-Bonny", "JayTech-Staff"],
                  },
                ],
              },
            }),
            { status: 200 },
          ),
        );
      vi.stubGlobal("fetch", fetchMock);

      const adapter = getControllerAdapter("OMADA_OPENAPI");
      expect(adapter).toBeInstanceOf(OmadaControllerAdapter);

      const devices = await adapter.syncDevices({
        id: "ctrl-omada-1",
        baseUrl: "https://omada.example.local:8043",
        externalOrgId: "omadac-1234",
        authMode: "API_KEY",
        credentials: { apiKey: "AK-test-secret-key-9999" },
      });

      expect(devices).toHaveLength(1);
      expect(devices[0]).toMatchObject({
        name: "EAP225-Outdoor-North",
        macAddress: "AC:84:C6:11:22:33",
        model: "EAP225-Outdoor(EU) v3.0",
        ipAddress: "10.90.0.41",
        online: true,
        deviceRole: "ACCESS_POINT",
        vendorType: "TPLINK_OMADA",
        connectedClients: 19,
        channel: "2.4G:ch6 / 5G:ch149",
        ssids: ["JayTech-Bonny", "JayTech-Staff"],
      });
      expect(fetchMock).toHaveBeenNthCalledWith(
        1,
        "https://omada.example.local:8043/openapi/v1/omadac-1234/sites?page=1&pageSize=100",
        expect.objectContaining({
          headers: expect.objectContaining({ authorization: "Bearer AK-test-secret-key-9999" }),
        }),
      );
    });

    it("exchanges OAuth2 client credentials and automatically refreshes on 401", async () => {
      const fetchMock = vi
        .fn()
        // 1. Initial OAuth token
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ errorCode: 0, result: { accessToken: "tok-old", expiresIn: 7200 } }), { status: 200 }),
        )
        // 2. Sites call returns 401 -> triggers automatic refresh
        .mockResolvedValueOnce(new Response(JSON.stringify({ errorCode: -44112, msg: "Token expired" }), { status: 401 }))
        // 3. Refreshed OAuth token
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ errorCode: 0, result: { accessToken: "tok-fresh", expiresIn: 7200 } }), { status: 200 }),
        )
        // 4. Retried Sites call succeeds
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ errorCode: 0, result: { data: [{ siteId: "s1", name: "POP 1" }] } }), { status: 200 }),
        );
      vi.stubGlobal("fetch", fetchMock);

      const adapter = new OmadaControllerAdapter();
      const result = await adapter.testConnection({
        id: "ctrl-omada-oauth",
        baseUrl: "https://eu1-omada.tplinkcloud.com",
        externalOrgId: "omadac-999",
        authMode: "OAUTH_CLIENT_CREDENTIALS",
        credentials: { clientId: "cid-12345", clientSecret: "csec-67890" },
      });

      expect(result.reachable).toBe(true);
      expect(result.siteCount).toBe(1);
      expect(fetchMock).toHaveBeenCalledTimes(4);
      expect(fetchMock.mock.calls[3]?.[1]).toMatchObject({
        headers: expect.objectContaining({ authorization: "Bearer tok-fresh" }),
      });
    });
  });

  describe("Grandstream GWN.Cloud / GWN Manager adapter", () => {
    it("authenticates with App ID + Secret Key, syncs APs, and sends remote reboot", async () => {
      const fetchMock = vi
        .fn()
        // 1. OAuth token exchange
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ access_token: "gwn-bearer-123", expires_in: 3600 }), { status: 200 }),
        )
        // 2. AP list
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              retCode: 0,
              data: {
                total: 1,
                result: [
                  {
                    mac: "c0:74:ad:55:66:77",
                    name: "GWN7664LR-Jetty",
                    model: "GWN7664LR",
                    ip: "10.90.0.60",
                    version: "1.0.25.20",
                    status: 1,
                    clients: 34,
                    uptime: 43200,
                    channel2g: 1,
                    channel5g: 36,
                    ssids: ["JayTech-Jetty"],
                  },
                ],
              },
            }),
            { status: 200 },
          ),
        )
        // 3. Reboot AP (reuses cached token!)
        .mockResolvedValueOnce(new Response(JSON.stringify({ retCode: 0, data: { ok: true } }), { status: 200 }));
      vi.stubGlobal("fetch", fetchMock);

      const adapter = getControllerAdapter("GWN_CLOUD");
      expect(adapter).toBeInstanceOf(GrandstreamGwnControllerAdapter);

      const cfg = {
        id: "ctrl-gwn-1",
        baseUrl: "https://www.gwn.cloud",
        externalOrgId: "net-42",
        authMode: "APP_ID_SECRET" as const,
        credentials: { appId: "gwn-app-01", secretKey: "gwn-secret-99" },
      };

      const devices = await adapter.syncDevices(cfg);
      expect(devices).toHaveLength(1);
      expect(devices[0]).toMatchObject({
        name: "GWN7664LR-Jetty",
        macAddress: "C0:74:AD:55:66:77",
        vendorType: "GRANDSTREAM_GWN",
        deviceRole: "ACCESS_POINT",
        online: true,
        connectedClients: 34,
        channel: "2.4G:ch1 / 5G:ch36",
        ssids: ["JayTech-Jetty"],
      });

      const reboot = await adapter.rebootDevice!(cfg, "C0:74:AD:55:66:77");
      expect(reboot.ok).toBe(true);
      expect(fetchMock).toHaveBeenCalledTimes(3); // token cached across sync + reboot
      expect(fetchMock).toHaveBeenNthCalledWith(
        3,
        "https://www.gwn.cloud/oapi/v1.0.0/ap/reboot",
        expect.objectContaining({
          method: "POST",
          headers: expect.objectContaining({ authorization: "Bearer gwn-bearer-123" }),
        }),
      );
    });
  });
});
