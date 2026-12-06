import type { DeviceCapability, DeviceRole } from "@/generated/prisma/client";
import { RouterOsClient, type RouterOsRecord } from "@/lib/routeros";
import { shouldPollWirelessMetrics } from "@/lib/network/capabilities";
import type {
  ActiveHotspotSessionRecord,
  DiscoveredCapabilitiesResult,
  HotspotUsageSyncResult,
  NetworkConnectionResult,
  NetworkEnforcementAdapter,
  ProvisionedHotspotUser,
  ProvisionHotspotUserInput,
  RenewHotspotUserInput,
  RevokeHotspotUserInput,
  RouterConnectionTarget,
  SuspendHotspotUserInput,
  UnsuspendHotspotUserInput,
} from "./types";

function optionalString(value: unknown): string | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  return String(value);
}

function toBigInt(value: unknown): bigint {
  try {
    return BigInt(String(value ?? 0));
  } catch {
    return 0n;
  }
}

function recordArray(value: unknown): RouterOsRecord[] {
  return Array.isArray(value)
    ? value.filter((item): item is RouterOsRecord => Boolean(item) && typeof item === "object")
    : [];
}

function mapSessionRecord(item: RouterOsRecord): ActiveHotspotSessionRecord {
  return {
    externalSessionId: String(item[".id"] ?? ""),
    username: String(item.user ?? ""),
    macAddress: optionalString(item["mac-address"]),
    ipAddress: optionalString(item.address),
    uptime: optionalString(item.uptime),
    sessionTimeLeft: optionalString(item["session-time-left"]),
    loginBy: optionalString(item["login-by"]),
    serverName: optionalString(item.server),
    bytesIn: toBigInt(item["bytes-in"]),
    bytesOut: toBigInt(item["bytes-out"]),
    raw: item,
  };
}

export class MikroTikNetworkAdapter implements NetworkEnforcementAdapter {
  readonly vendor = "MIKROTIK" as const;
  readonly displayName = "MikroTik RouterOS HTTPS REST";

  private clientFor(router: RouterConnectionTarget) {
    return new RouterOsClient(router);
  }

  async testConnection(router: RouterConnectionTarget): Promise<NetworkConnectionResult> {
    const client = this.clientFor(router);
    const result = await client.testConnection();
    return {
      reachable: true,
      identity: String(result.identity.name ?? "MikroTik"),
      model: optionalString(result.resource["board-name"]),
      serialNumber: optionalString(result.routerboard["serial-number"] ?? result.resource["serial-number"]),
      firmwareVersion: optionalString(result.resource.version),
      raw: result,
    };
  }

  async provisionHotspotUser(
    router: RouterConnectionTarget,
    input: ProvisionHotspotUserInput,
  ): Promise<ProvisionedHotspotUser> {
    const record = await this.clientFor(router).provisionHotspotUser(input);
    return {
      externalId: String(record[".id"] ?? ""),
      username: String(record.name ?? input.username),
      raw: record,
    };
  }

  async renewHotspotUser(
    router: RouterConnectionTarget,
    input: RenewHotspotUserInput,
  ): Promise<ProvisionedHotspotUser> {
    const record = await this.clientFor(router).renewHotspotUser(input);
    return {
      externalId: String(record[".id"] ?? ""),
      username: String(record.name ?? input.username),
      raw: record,
    };
  }

  async suspendHotspotUser(router: RouterConnectionTarget, input: SuspendHotspotUserInput): Promise<void> {
    const client = this.clientFor(router);
    const routerUserId =
      input.routerUserId || String((await client.getManagedHotspotUser(input.username, input.voucherId))[".id"] ?? "");
    if (routerUserId) {
      await client.updateHotspotUserDisabled(routerUserId, true, input.reason ?? "Suspended");
    }
    await client.disconnectUserActiveSessions(input.username);
  }

  async unsuspendHotspotUser(router: RouterConnectionTarget, input: UnsuspendHotspotUserInput): Promise<void> {
    const client = this.clientFor(router);
    const routerUserId =
      input.routerUserId || String((await client.getManagedHotspotUser(input.username, input.voucherId))[".id"] ?? "");
    if (routerUserId) {
      await client.updateHotspotUserDisabled(routerUserId, false);
    }
  }

  async revokeHotspotUser(router: RouterConnectionTarget, input: RevokeHotspotUserInput): Promise<void> {
    await this.clientFor(router).revokeManagedHotspotUser(input);
  }

  async listActiveSessions(router: RouterConnectionTarget): Promise<ActiveHotspotSessionRecord[]> {
    const active = await this.clientFor(router).request<RouterOsRecord[]>("ip/hotspot/active");
    return recordArray(active).map(mapSessionRecord);
  }

  async syncUsage(router: RouterConnectionTarget): Promise<HotspotUsageSyncResult> {
    const client = this.clientFor(router);
    const [active, users] = await Promise.all([
      client.request<RouterOsRecord[]>("ip/hotspot/active"),
      client.request<RouterOsRecord[]>("ip/hotspot/user"),
    ]);
    return {
      activeSessions: recordArray(active).map(mapSessionRecord),
      users: recordArray(users),
    };
  }

  async discoverCapabilities(router: RouterConnectionTarget): Promise<DiscoveredCapabilitiesResult> {
    const includeWireless =
      router.deviceRole || router.capabilities?.length ? shouldPollWirelessMetrics(router) : true;
    const snapshot = (await this.clientFor(router).discover({ includeWireless })) as Record<string, unknown>;
    const wifi = recordArray(snapshot.wifi);
    const hotspotServers = recordArray(snapshot.hotspotServers);
    const pppoeServers = recordArray(snapshot.pppoeServers);

    const hasWirelessRadios = wifi.length > 0;
    const hasHotspotServer = hotspotServers.length > 0;
    const hasPppoeServer = pppoeServers.length > 0;

    const capabilities: DeviceCapability[] = ["HOTSPOT_GATEWAY", "DHCP_ARP", "CHANGE_PLANS"];
    if (hasWirelessRadios) {
      capabilities.push("WIRELESS_RADIO", "SECTOR_MONITOR");
    }
    if (hasPppoeServer || !hasWirelessRadios) {
      capabilities.push("PPPOE_SERVER");
    }

    const deviceRole: DeviceRole = hasWirelessRadios ? "GATEWAY_COMPOSITE" : "GATEWAY_STANDALONE";
    return {
      deviceRole,
      capabilities: [...new Set(capabilities)],
      hasWirelessRadios,
      hasHotspotServer,
      hasPppoeServer,
      snapshot,
    };
  }

  // ---- PPPoE Management ----

  async listPppSecrets(router: RouterConnectionTarget) {
    return this.clientFor(router).listPppSecrets();
  }

  async listPppActive(router: RouterConnectionTarget) {
    return this.clientFor(router).listPppActive();
  }

  async createPppSecret(
    router: RouterConnectionTarget,
    input: Parameters<RouterOsClient["createPppSecret"]>[0],
  ) {
    return this.clientFor(router).createPppSecret(input);
  }

  async updatePppSecret(
    router: RouterConnectionTarget,
    secretId: string,
    input: Parameters<RouterOsClient["updatePppSecret"]>[1],
  ) {
    return this.clientFor(router).updatePppSecret(secretId, input);
  }

  async setPppSecretCallerId(router: RouterConnectionTarget, secretId: string, macAddress: string | null) {
    return this.clientFor(router).setPppSecretCallerId(secretId, macAddress);
  }

  async setPppSecretDisabled(router: RouterConnectionTarget, secretId: string, disabled: boolean) {
    return this.clientFor(router).setPppSecretDisabled(secretId, disabled);
  }

  async disconnectPppActive(
    router: RouterConnectionTarget,
    target: Parameters<RouterOsClient["disconnectPppActive"]>[0],
  ) {
    return this.clientFor(router).disconnectPppActive(target);
  }

  // ---- Layer-2 & Neighbor Discovery ----

  async listIpNeighbors(router: RouterConnectionTarget) {
    return this.clientFor(router).listIpNeighbors();
  }

  async listWirelessRegistrations(router: RouterConnectionTarget) {
    return this.clientFor(router).listWirelessRegistrations({
      includeWireless: shouldPollWirelessMetrics(router),
    });
  }

  async listBridgeHosts(router: RouterConnectionTarget) {
    return this.clientFor(router).listBridgeHosts();
  }

  async listArpEntries(router: RouterConnectionTarget) {
    return this.clientFor(router).listArpEntries();
  }
}

export const mikrotikNetworkAdapter = new MikroTikNetworkAdapter();
