import type { CpeDiscoverySource, Prisma } from "@/generated/prisma/client";
import { encryptSecret } from "@/lib/crypto";
import { db } from "@/lib/db";
import { coreEnv } from "@/lib/env";
import { shouldPollWirelessMetrics, type DeviceCapabilitySubject } from "@/lib/network/capabilities";
import { inferVendorFromDiscovery, normalizeMacUppercase } from "@/lib/network/oui";
import type {
  RouterOsArpEntry,
  RouterOsBridgeHost,
  RouterOsClient,
  RouterOsIpNeighbor,
  RouterOsPppActive,
  RouterOsPppSecret,
  RouterOsWirelessRegistration,
} from "@/lib/routeros";
import { sanitizeRouterOsJson } from "@/lib/routeros-normalize";

export type AggregatedDiscoveryCandidate = {
  macAddress: string;
  discoverySource: CpeDiscoverySource;
  ipAddress: string | null;
  detectedVendor: string | null;
  hostname: string | null;
  ingressInterface: string | null;
  pppoeUsername: string | null;
  signalDbm: number | null;
  rawMetadata: Record<string, unknown>;
};

const SOURCE_PRIORITY: Record<CpeDiscoverySource, number> = {
  LLDP_NEIGHBOR: 5,
  PPPOE_ACTIVE: 4,
  WIRELESS_REG: 3,
  BRIDGE_HOST: 2,
  ARP: 1,
};

function isUnicastClientMac(mac: string | null): mac is string {
  if (!mac) return false;
  if (mac === "00:00:00:00:00:00" || mac === "FF:FF:FF:FF:FF:FF") return false;
  const firstOctet = Number.parseInt(mac.slice(0, 2), 16);
  // Reject IEEE multicast/broadcast MAC addresses (LSB of first octet = 1)
  if (!Number.isFinite(firstOctet) || (firstOctet & 0x01) === 1) return false;
  return true;
}

export function buildDiscoveryCandidates(input: {
  pppActive: readonly RouterOsPppActive[];
  wirelessRegs: readonly RouterOsWirelessRegistration[];
  bridgeHosts: readonly RouterOsBridgeHost[];
  ipNeighbors: readonly RouterOsIpNeighbor[];
  arpEntries: readonly RouterOsArpEntry[];
  excludeMacs?: ReadonlySet<string>;
}): AggregatedDiscoveryCandidate[] {
  const excluded = input.excludeMacs ?? new Set<string>();
  const map = new Map<
    string,
    {
      macAddress: string;
      discoverySource: CpeDiscoverySource;
      sources: Set<CpeDiscoverySource>;
      ipAddress: string | null;
      hostname: string | null;
      ingressInterface: string | null;
      pppoeUsername: string | null;
      signalDbm: number | null;
      platform: string | null;
      board: string | null;
      version: string | null;
      systemDescription: string | null;
      ssid: string | null;
      bridge: string | null;
      vid: number | null;
      discoveredBy: string | null;
      uptimeRaw: string | null;
      sessionId: string | null;
    }
  >();

  const ensureEntry = (rawMac: string | null, source: CpeDiscoverySource) => {
    const mac = normalizeMacUppercase(rawMac);
    if (!isUnicastClientMac(mac) || excluded.has(mac)) return null;
    let entry = map.get(mac);
    if (!entry) {
      entry = {
        macAddress: mac,
        discoverySource: source,
        sources: new Set([source]),
        ipAddress: null,
        hostname: null,
        ingressInterface: null,
        pppoeUsername: null,
        signalDbm: null,
        platform: null,
        board: null,
        version: null,
        systemDescription: null,
        ssid: null,
        bridge: null,
        vid: null,
        discoveredBy: null,
        uptimeRaw: null,
        sessionId: null,
      };
      map.set(mac, entry);
    } else {
      entry.sources.add(source);
      if (SOURCE_PRIORITY[source] > SOURCE_PRIORITY[entry.discoverySource]) {
        entry.discoverySource = source;
      }
    }
    return entry;
  };

  for (const neighbor of input.ipNeighbors) {
    const entry = ensureEntry(neighbor.macAddress, "LLDP_NEIGHBOR");
    if (!entry) continue;
    entry.ipAddress ??= neighbor.address;
    entry.hostname = neighbor.identity ?? entry.hostname;
    entry.ingressInterface = neighbor.interface ?? entry.ingressInterface;
    entry.platform = neighbor.platform ?? entry.platform;
    entry.board = neighbor.board ?? entry.board;
    entry.version = neighbor.version ?? entry.version;
    entry.systemDescription = neighbor.systemDescription ?? entry.systemDescription;
    entry.discoveredBy = neighbor.discoveredBy ?? entry.discoveredBy;
  }

  for (const session of input.pppActive) {
    const entry = ensureEntry(session.callerId, "PPPOE_ACTIVE");
    if (!entry) continue;
    entry.ipAddress = session.address ?? entry.ipAddress;
    entry.pppoeUsername = session.name || entry.pppoeUsername;
    entry.hostname ??= session.name || null;
    entry.uptimeRaw = session.uptimeRaw ?? entry.uptimeRaw;
    entry.sessionId = session.sessionId ?? entry.sessionId;
  }

  for (const reg of input.wirelessRegs) {
    const entry = ensureEntry(reg.macAddress, "WIRELESS_REG");
    if (!entry) continue;
    entry.ingressInterface = reg.interface ?? entry.ingressInterface;
    entry.signalDbm = reg.signalDbm ?? entry.signalDbm;
    entry.ssid = reg.ssid ?? entry.ssid;
    entry.hostname ??= reg.comment;
  }

  for (const host of input.bridgeHosts) {
    if (host.local || host.invalid) continue;
    const entry = ensureEntry(host.macAddress, "BRIDGE_HOST");
    if (!entry) continue;
    entry.ingressInterface ??= host.onInterface;
    entry.bridge = host.bridge ?? entry.bridge;
    entry.vid = host.vid ?? entry.vid;
  }

  for (const arp of input.arpEntries) {
    if (arp.invalid || arp.disabled || !arp.complete) continue;
    const entry = ensureEntry(arp.macAddress, "ARP");
    if (!entry) continue;
    entry.ipAddress ??= arp.address;
    entry.ingressInterface ??= arp.interface;
    entry.hostname ??= arp.comment;
  }

  return [...map.values()].map((entry) => {
    const vendor = inferVendorFromDiscovery({
      macAddress: entry.macAddress,
      platform: entry.platform,
      identity: entry.hostname,
      systemDescription: entry.systemDescription,
    });
    return {
      macAddress: entry.macAddress,
      discoverySource: entry.discoverySource,
      ipAddress: entry.ipAddress,
      detectedVendor: vendor?.vendorName ?? null,
      hostname: entry.hostname,
      ingressInterface: entry.ingressInterface,
      pppoeUsername: entry.pppoeUsername,
      signalDbm: entry.signalDbm,
      rawMetadata: {
        sources: [...entry.sources],
        ...(entry.platform ? { platform: entry.platform } : {}),
        ...(entry.board ? { board: entry.board } : {}),
        ...(entry.version ? { version: entry.version } : {}),
        ...(entry.systemDescription ? { systemDescription: entry.systemDescription } : {}),
        ...(entry.ssid ? { ssid: entry.ssid } : {}),
        ...(entry.bridge ? { bridge: entry.bridge } : {}),
        ...(entry.vid !== null ? { vid: entry.vid } : {}),
        ...(entry.discoveredBy ? { discoveredBy: entry.discoveredBy } : {}),
        ...(entry.uptimeRaw ? { uptime: entry.uptimeRaw } : {}),
        ...(entry.sessionId ? { sessionId: entry.sessionId } : {}),
        ...(vendor ? { deviceVendor: vendor.deviceVendor } : {}),
      },
    };
  });
}

export type DiscoveryRouterTarget = DeviceCapabilitySubject & {
  id: string;
  tenantId: string;
  siteId: string;
  macAddress?: string | null;
};

export async function syncRouterPppoeAccounts(
  router: DiscoveryRouterTarget,
  input: {
    secrets: readonly RouterOsPppSecret[];
    active: readonly RouterOsPppActive[];
    observedAt?: Date;
  },
) {
  const observedAt = input.observedAt ?? new Date();
  const activeByName = new Map(input.active.map((session) => [session.name, session]));
  const seenUsernames = new Set<string>();
  let syncedCount = 0;

  for (const secret of input.secrets) {
    if (!secret.name) continue;
    seenUsernames.add(secret.name);
    const active = activeByName.get(secret.name);
    const callerIdMac = secret.callerId ? (normalizeMacUppercase(secret.callerId) ?? secret.callerId) : null;
    const status = secret.disabled ? "SUSPENDED" : "ACTIVE";

    const existing = await db.pppoeAccount.findFirst({
      where: { tenantId: router.tenantId, username: secret.name },
    });

    if (existing) {
      await db.pppoeAccount.update({
        where: { id: existing.id },
        data: {
          routerId: router.id,
          siteId: existing.siteId ?? router.siteId,
          profile: secret.profile ?? existing.profile,
          callerIdMac: callerIdMac ?? existing.callerIdMac,
          staticIp: secret.remoteAddress ?? existing.staticIp,
          status,
          ...(active
            ? {
                framedIpAddress: active.address ?? existing.framedIpAddress,
                lastSeenAt: observedAt,
                lastRxBytes: active.rxBytes > 0n ? active.rxBytes : existing.lastRxBytes,
                lastTxBytes: active.txBytes > 0n ? active.txBytes : existing.lastTxBytes,
                lastAccountingAt: observedAt,
              }
            : {}),
        },
      });
    } else {
      const rawPassword = typeof secret.raw.password === "string" ? secret.raw.password : "";
      const encryptedPassword = encryptSecret(rawPassword || "mikrotik-synced-secret", coreEnv().CREDENTIAL_ENCRYPTION_KEY);
      await db.pppoeAccount.create({
        data: {
          tenantId: router.tenantId,
          siteId: router.siteId,
          routerId: router.id,
          username: secret.name,
          encryptedPassword,
          profile: secret.profile,
          callerIdMac,
          staticIp: secret.remoteAddress,
          framedIpAddress: active?.address ?? null,
          status,
          lastSeenAt: active ? observedAt : null,
          lastRxBytes: active?.rxBytes ?? 0n,
          lastTxBytes: active?.txBytes ?? 0n,
          lastAccountingAt: active ? observedAt : null,
        },
      });
    }
    syncedCount += 1;
  }

  // Update active-only sessions (e.g. RADIUS-backed or synced from active poll only)
  for (const active of input.active) {
    if (!active.name || seenUsernames.has(active.name)) continue;
    const existing = await db.pppoeAccount.findFirst({
      where: { tenantId: router.tenantId, username: active.name },
    });
    if (existing) {
      await db.pppoeAccount.update({
        where: { id: existing.id },
        data: {
          routerId: router.id,
          framedIpAddress: active.address ?? existing.framedIpAddress,
          lastSeenAt: observedAt,
          lastRxBytes: active.rxBytes > 0n ? active.rxBytes : existing.lastRxBytes,
          lastTxBytes: active.txBytes > 0n ? active.txBytes : existing.lastTxBytes,
          lastAccountingAt: observedAt,
        },
      });
      syncedCount += 1;
    }
  }

  return syncedCount;
}

export async function syncRouterDiscoveryAndPppoe(
  router: DiscoveryRouterTarget,
  client: Pick<
    RouterOsClient,
    "listPppSecrets" | "listPppActive" | "listWirelessRegistrations" | "listBridgeHosts" | "listIpNeighbors" | "listArpEntries"
  >,
  options: { includeSecrets?: boolean } = {},
) {
  const observedAt = new Date();
  const pollWireless = shouldPollWirelessMetrics(router);

  const [pppSecrets, pppActive, wirelessRegs, bridgeHosts, ipNeighbors, arpEntries] = await Promise.all([
    options.includeSecrets !== false ? client.listPppSecrets() : Promise.resolve([] as RouterOsPppSecret[]),
    client.listPppActive(),
    client.listWirelessRegistrations({ includeWireless: pollWireless }),
    client.listBridgeHosts(),
    client.listIpNeighbors(),
    client.listArpEntries(),
  ]);

  const pppoeSynced = await syncRouterPppoeAccounts(router, {
    secrets: pppSecrets,
    active: pppActive,
    observedAt,
  });

  // Collect already-adopted device MACs, router interface MACs, and IGNORED/ADOPTED candidate MACs
  const [adoptedDevices, tenantRouters, routerInterfaces, suppressedCandidates] = await Promise.all([
    db.networkDevice.findMany({
      where: { tenantId: router.tenantId, macAddress: { not: null } },
      select: { id: true, macAddress: true, cpe: { select: { id: true } } },
    }),
    db.router.findMany({
      where: { tenantId: router.tenantId, macAddress: { not: null } },
      select: { macAddress: true },
    }),
    db.routerInterface.findMany({
      where: { routerId: router.id, macAddress: { not: null } },
      select: { macAddress: true },
    }),
    db.cpeAdoptionCandidate.findMany({
      where: {
        tenantId: router.tenantId,
        siteId: router.siteId,
        status: { in: ["IGNORED", "ADOPTED"] },
      },
      select: { macAddress: true },
    }),
  ]);

  // Update online / signal / IP telemetry for already-adopted CPEs seen on this router
  const adoptedByMac = new Map<string, { deviceId: string; cpeId: string | null }>();
  const excludeMacs = new Set<string>();

  for (const dev of adoptedDevices) {
    const mac = normalizeMacUppercase(dev.macAddress);
    if (mac) {
      excludeMacs.add(mac);
      adoptedByMac.set(mac, { deviceId: dev.id, cpeId: dev.cpe?.id ?? null });
    }
  }
  for (const r of tenantRouters) {
    const mac = normalizeMacUppercase(r.macAddress);
    if (mac) excludeMacs.add(mac);
  }
  if (router.macAddress) {
    const mac = normalizeMacUppercase(router.macAddress);
    if (mac) excludeMacs.add(mac);
  }
  for (const iface of routerInterfaces) {
    const mac = normalizeMacUppercase(iface.macAddress);
    if (mac) excludeMacs.add(mac);
  }
  for (const candidate of suppressedCandidates) {
    const mac = normalizeMacUppercase(candidate.macAddress);
    if (mac) excludeMacs.add(mac);
  }

  // Refresh live presence & signal for already-adopted devices observed via wireless/PPPoE/bridge/ARP
  const allObserved = buildDiscoveryCandidates({
    pppActive,
    wirelessRegs,
    bridgeHosts,
    ipNeighbors,
    arpEntries,
    excludeMacs: new Set(),
  });
  for (const obs of allObserved) {
    const match = adoptedByMac.get(obs.macAddress);
    if (!match) continue;
    await db.networkDevice.update({
      where: { id: match.deviceId },
      data: {
        operatingState: "ONLINE",
        lastSeenAt: observedAt,
        ...(obs.ipAddress ? { managementIp: obs.ipAddress } : {}),
      },
    });
    if (match.cpeId) {
      await db.cpeDevice.update({
        where: { id: match.cpeId },
        data: {
          online: true,
          lastContactAt: observedAt,
          ...(obs.ipAddress ? { wanIp: obs.ipAddress } : {}),
          ...(obs.signalDbm !== null || obs.ingressInterface
            ? {
                signalMetrics: sanitizeRouterOsJson({
                  signalDbm: obs.signalDbm,
                  ingressInterface: obs.ingressInterface,
                  discoverySource: obs.discoverySource,
                  observedAt: observedAt.toISOString(),
                }) as Prisma.InputJsonValue,
              }
            : {}),
        },
      });
    }
  }

  // Upsert unrecognized devices into CpeAdoptionCandidate
  const candidates = allObserved.filter((obs) => !excludeMacs.has(obs.macAddress));
  for (const candidate of candidates) {
    await db.cpeAdoptionCandidate.upsert({
      where: {
        tenantId_siteId_macAddress: {
          tenantId: router.tenantId,
          siteId: router.siteId,
          macAddress: candidate.macAddress,
        },
      },
      update: {
        sourceRouterId: router.id,
        discoverySource: candidate.discoverySource,
        ipAddress: candidate.ipAddress,
        detectedVendor: candidate.detectedVendor,
        hostname: candidate.hostname,
        ingressInterface: candidate.ingressInterface,
        pppoeUsername: candidate.pppoeUsername,
        signalDbm: candidate.signalDbm,
        rawMetadata: sanitizeRouterOsJson(candidate.rawMetadata) as Prisma.InputJsonValue,
        lastSeenAt: observedAt,
      },
      create: {
        tenantId: router.tenantId,
        siteId: router.siteId,
        sourceRouterId: router.id,
        discoverySource: candidate.discoverySource,
        macAddress: candidate.macAddress,
        ipAddress: candidate.ipAddress,
        detectedVendor: candidate.detectedVendor,
        hostname: candidate.hostname,
        ingressInterface: candidate.ingressInterface,
        pppoeUsername: candidate.pppoeUsername,
        signalDbm: candidate.signalDbm,
        rawMetadata: sanitizeRouterOsJson(candidate.rawMetadata) as Prisma.InputJsonValue,
        status: "DISCOVERED",
        firstSeenAt: observedAt,
        lastSeenAt: observedAt,
      },
    });
  }

  return {
    pppoeSynced,
    candidatesDiscovered: candidates.length,
    observedAt,
  };
}
