import snmp, { type Session, type Varbind } from "net-snmp";
import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { decryptSecret, encryptSecret } from "@/lib/crypto";
import { db } from "@/lib/db";
import { coreEnv } from "@/lib/env";
import { sanitizeRouterOsJson } from "@/lib/routeros-normalize";

// ---- Standard SNMPv2-MIB, IF-MIB & GRANDSTREAM-GWN-MIB OIDs ----

export const SNMP_OIDS = {
  sysDescr: "1.3.6.1.2.1.1.1.0",
  sysUpTime: "1.3.6.1.2.1.1.3.0",
  sysName: "1.3.6.1.2.1.1.5.0",

  ifDescr: "1.3.6.1.2.1.2.2.1.2",
  ifOperStatus: "1.3.6.1.2.1.2.2.1.8",
  ifInOctets: "1.3.6.1.2.1.2.2.1.10",
  ifOutOctets: "1.3.6.1.2.1.2.2.1.16",
  ifHCInOctets: "1.3.6.1.2.1.31.1.1.1.6",
  ifHCOutOctets: "1.3.6.1.2.1.31.1.1.1.10",

  // GRANDSTREAM-GWN-MIB (1.3.6.1.4.1.42397.1.1)
  gwnRoot: "1.3.6.1.4.1.42397.1.1",
  gwnDeviceModel: "1.3.6.1.4.1.42397.1.1.1.1.0",
  gwnFirmwareVersion: "1.3.6.1.4.1.42397.1.1.1.2.0",
  gwnMacAddress: "1.3.6.1.4.1.42397.1.1.1.3.0",
  gwnConnectedClients: "1.3.6.1.4.1.42397.1.1.2.1.0",
  gwnRadioTable: "1.3.6.1.4.1.42397.1.1.3",
  gwnSsidTable: "1.3.6.1.4.1.42397.1.1.4",
} as const;

export const snmpV2cAuthSchema = z.object({
  version: z.literal("2c"),
  community: z.string().min(1).max(128),
  port: z.number().int().min(1).max(65535).optional().default(161),
  timeoutMs: z.number().int().min(500).max(5000).optional().default(2500),
});

export const snmpV3AuthSchema = z.object({
  version: z.literal("3"),
  username: z.string().min(1).max(128),
  securityLevel: z.enum(["noAuthNoPriv", "authNoPriv", "authPriv"]).default("authPriv"),
  authProtocol: z.enum(["md5", "sha", "sha256", "sha512"]).optional().default("sha"),
  authKey: z.string().max(128).optional(),
  privProtocol: z.enum(["des", "aes"]).optional().default("aes"),
  privKey: z.string().max(128).optional(),
  port: z.number().int().min(1).max(65535).optional().default(161),
  timeoutMs: z.number().int().min(500).max(5000).optional().default(2500),
});

export const snmpAuthConfigSchema = z.discriminatedUnion("version", [snmpV2cAuthSchema, snmpV3AuthSchema]);

export type SnmpAuthConfig = z.infer<typeof snmpAuthConfigSchema>;

export type SnmpInterfaceMetric = {
  index: number;
  name: string;
  operStatus: "up" | "down" | "testing" | "unknown" | "dormant" | "notPresent" | "lowerLayerDown";
  rxBytes: string;
  txBytes: string;
};

export type GrandstreamGwnTelemetry = {
  model: string | null;
  firmwareVersion: string | null;
  macAddress: string | null;
  connectedClients: number | null;
  radios: Array<{ index: string; values: Record<string, string | number | null> }>;
};

export type SnmpPollResult = {
  reachable: boolean;
  latencyMs: number;
  sysName: string | null;
  sysDescr: string | null;
  uptimeSeconds: number | null;
  interfaces: SnmpInterfaceMetric[];
  grandstreamGwn: GrandstreamGwnTelemetry | null;
  error: string | null;
};

export type SnmpSessionLike = {
  get(oids: string[]): Promise<Varbind[]>;
  subtree(oid: string): Promise<Varbind[]>;
  close(): void;
};

const OPER_STATUS_LABELS: Record<number, SnmpInterfaceMetric["operStatus"]> = {
  1: "up",
  2: "down",
  3: "testing",
  4: "unknown",
  5: "dormant",
  6: "notPresent",
  7: "lowerLayerDown",
};

const VARBIND_ERROR_TYPES = new Set<number>([
  snmp.ObjectType?.NoSuchObject ?? 128,
  snmp.ObjectType?.NoSuchInstance ?? 129,
  snmp.ObjectType?.EndOfMibView ?? 130,
]);

export function isSnmpVarbindMissing(varbind: Varbind | null | undefined): boolean {
  if (!varbind) return true;
  if (typeof varbind.type === "number" && VARBIND_ERROR_TYPES.has(varbind.type)) return true;
  try {
    return Boolean(snmp.isVarbindError?.(varbind));
  } catch {
    return false;
  }
}

export function varbindToString(varbind: Varbind | null | undefined): string | null {
  if (!varbind || isSnmpVarbindMissing(varbind)) return null;
  const val = varbind.value;
  if (val === null || val === undefined) return null;
  if (Buffer.isBuffer(val)) {
    const text = val.toString("utf8").replaceAll("\u0000", "").trim();
    return text === "" ? null : text;
  }
  const text = String(val).replaceAll("\u0000", "").trim();
  return text === "" ? null : text;
}

export function varbindToNumber(varbind: Varbind | null | undefined): number | null {
  if (!varbind || isSnmpVarbindMissing(varbind)) return null;
  const val = varbind.value;
  if (typeof val === "number" && Number.isFinite(val)) return val;
  if (Buffer.isBuffer(val)) {
    const asBig = bufferToUnsignedBigInt(val);
    return asBig <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(asBig) : null;
  }
  const parsed = Number(val);
  return Number.isFinite(parsed) ? parsed : null;
}

export function varbindToBigInt(varbind: Varbind | null | undefined): bigint | null {
  if (!varbind || isSnmpVarbindMissing(varbind)) return null;
  const val = varbind.value;
  if (typeof val === "bigint") return val;
  if (typeof val === "number" && Number.isFinite(val)) return BigInt(Math.max(0, Math.trunc(val)));
  if (Buffer.isBuffer(val)) return bufferToUnsignedBigInt(val);
  try {
    return BigInt(String(val));
  } catch {
    return null;
  }
}

function bufferToUnsignedBigInt(buffer: Buffer): bigint {
  if (buffer.length === 0) return 0n;
  return BigInt(`0x${buffer.toString("hex")}`);
}

export function parseSnmpSystemVarbinds(varbinds: readonly Varbind[]) {
  const byOid = new Map(varbinds.map((vb) => [vb.oid, vb]));
  const sysDescr = varbindToString(byOid.get(SNMP_OIDS.sysDescr));
  const sysName = varbindToString(byOid.get(SNMP_OIDS.sysName));
  const uptimeTicks = varbindToNumber(byOid.get(SNMP_OIDS.sysUpTime));
  const uptimeSeconds = uptimeTicks !== null ? Math.floor(uptimeTicks / 100) : null;
  return { sysName, sysDescr, uptimeSeconds };
}

export function parseIfMibVarbinds(input: {
  ifDescr: readonly Varbind[];
  ifOperStatus: readonly Varbind[];
  ifInOctets?: readonly Varbind[];
  ifOutOctets?: readonly Varbind[];
  ifHCInOctets?: readonly Varbind[];
  ifHCOutOctets?: readonly Varbind[];
}): SnmpInterfaceMetric[] {
  const table = new Map<
    number,
    { name?: string; operStatus?: SnmpInterfaceMetric["operStatus"]; rx?: bigint; tx?: bigint; rxHc?: bigint; txHc?: bigint }
  >();

  const extractIndex = (oid: string, prefix: string): number | null => {
    if (!oid.startsWith(`${prefix}.`)) return null;
    const suffix = oid.slice(prefix.length + 1);
    const idx = Number.parseInt(suffix, 10);
    return Number.isInteger(idx) && idx > 0 ? idx : null;
  };

  const ensureRow = (index: number) => {
    let row = table.get(index);
    if (!row) {
      row = {};
      table.set(index, row);
    }
    return row;
  };

  for (const vb of input.ifDescr) {
    const idx = extractIndex(vb.oid, SNMP_OIDS.ifDescr);
    const name = varbindToString(vb);
    if (idx !== null && name) ensureRow(idx).name = name;
  }

  for (const vb of input.ifOperStatus) {
    const idx = extractIndex(vb.oid, SNMP_OIDS.ifOperStatus);
    const code = varbindToNumber(vb);
    if (idx !== null && code !== null) {
      ensureRow(idx).operStatus = OPER_STATUS_LABELS[code] ?? "unknown";
    }
  }

  for (const vb of input.ifInOctets ?? []) {
    const idx = extractIndex(vb.oid, SNMP_OIDS.ifInOctets);
    const val = varbindToBigInt(vb);
    if (idx !== null && val !== null) ensureRow(idx).rx = val;
  }

  for (const vb of input.ifOutOctets ?? []) {
    const idx = extractIndex(vb.oid, SNMP_OIDS.ifOutOctets);
    const val = varbindToBigInt(vb);
    if (idx !== null && val !== null) ensureRow(idx).tx = val;
  }

  for (const vb of input.ifHCInOctets ?? []) {
    const idx = extractIndex(vb.oid, SNMP_OIDS.ifHCInOctets);
    const val = varbindToBigInt(vb);
    if (idx !== null && val !== null) ensureRow(idx).rxHc = val;
  }

  for (const vb of input.ifHCOutOctets ?? []) {
    const idx = extractIndex(vb.oid, SNMP_OIDS.ifHCOutOctets);
    const val = varbindToBigInt(vb);
    if (idx !== null && val !== null) ensureRow(idx).txHc = val;
  }

  return [...table.entries()]
    .sort(([a], [b]) => a - b)
    .slice(0, 64)
    .map(([index, row]) => ({
      index,
      name: row.name ?? `if${index}`,
      operStatus: row.operStatus ?? "unknown",
      rxBytes: (row.rxHc ?? row.rx ?? 0n).toString(),
      txBytes: (row.txHc ?? row.tx ?? 0n).toString(),
    }));
}

export function parseGrandstreamGwnVarbinds(
  scalars: readonly Varbind[],
  radioSubtree: readonly Varbind[] = [],
): GrandstreamGwnTelemetry {
  const byOid = new Map(scalars.map((vb) => [vb.oid, vb]));
  const model = varbindToString(byOid.get(SNMP_OIDS.gwnDeviceModel));
  const firmwareVersion = varbindToString(byOid.get(SNMP_OIDS.gwnFirmwareVersion));
  const macAddress = varbindToString(byOid.get(SNMP_OIDS.gwnMacAddress));
  const connectedClients = varbindToNumber(byOid.get(SNMP_OIDS.gwnConnectedClients));

  const radioRows = new Map<string, Record<string, string | number | null>>();
  for (const vb of radioSubtree) {
    if (isSnmpVarbindMissing(vb) || !vb.oid.startsWith(`${SNMP_OIDS.gwnRadioTable}.`)) continue;
    const parts = vb.oid.slice(SNMP_OIDS.gwnRadioTable.length + 1).split(".");
    const rowIdx = parts[parts.length - 1] ?? "0";
    const colKey = parts.slice(0, -1).join(".") || "value";
    let row = radioRows.get(rowIdx);
    if (!row) {
      row = {};
      radioRows.set(rowIdx, row);
    }
    row[colKey] = typeof vb.value === "number" ? vb.value : varbindToString(vb);
  }

  return {
    model,
    firmwareVersion,
    macAddress,
    connectedClients,
    radios: [...radioRows.entries()].slice(0, 16).map(([index, values]) => ({ index, values })),
  };
}

export function createNetSnmpSession(targetIp: string, auth: SnmpAuthConfig): SnmpSessionLike {
  const timeout = Math.min(5000, Math.max(500, auth.timeoutMs ?? 2500));
  const options = {
    port: auth.port ?? 161,
    retries: 1,
    timeout,
    idBitsSize: 32 as const,
  };

  let rawSession: Session;
  if (auth.version === "2c") {
    rawSession = snmp.createSession(targetIp, auth.community, {
      ...options,
      version: snmp.Version2c,
    });
  } else {
    const levelMap = {
      noAuthNoPriv: snmp.SecurityLevel.noAuthNoPriv,
      authNoPriv: snmp.SecurityLevel.authNoPriv,
      authPriv: snmp.SecurityLevel.authPriv,
    };
    const authMap = {
      md5: snmp.AuthProtocols.md5,
      sha: snmp.AuthProtocols.sha,
      sha256: snmp.AuthProtocols.sha256,
      sha512: snmp.AuthProtocols.sha512,
    };
    const privMap = {
      des: snmp.PrivProtocols.des,
      aes: snmp.PrivProtocols.aes,
    };
    rawSession = snmp.createV3Session(
      targetIp,
      {
        name: auth.username,
        level: levelMap[auth.securityLevel],
        ...(auth.securityLevel !== "noAuthNoPriv" && auth.authKey
          ? { authProtocol: authMap[auth.authProtocol], authKey: auth.authKey }
          : {}),
        ...(auth.securityLevel === "authPriv" && auth.privKey
          ? { privProtocol: privMap[auth.privProtocol], privKey: auth.privKey }
          : {}),
      },
      { ...options, version: snmp.Version3 },
    );
  }

  return {
    get(oids: string[]) {
      return new Promise<Varbind[]>((resolve, reject) => {
        rawSession.get(oids, (error, varbinds) => {
          if (error) reject(error);
          else resolve(varbinds ?? []);
        });
      });
    },
    subtree(oid: string) {
      return new Promise<Varbind[]>((resolve, reject) => {
        const collected: Varbind[] = [];
        rawSession.subtree(
          oid,
          20,
          (varbinds) => {
            for (const vb of varbinds) {
              if (collected.length < 256) collected.push(vb);
            }
          },
          (error) => {
            if (error) reject(error);
            else resolve(collected);
          },
        );
      });
    },
    close() {
      try {
        rawSession.close();
      } catch {
        // ignore double-close
      }
    },
  };
}

export async function pollSnmpDevice(
  targetIp: string,
  auth: SnmpAuthConfig,
  options: {
    includeGrandstreamGwn?: boolean;
    sessionFactory?: (ip: string, cfg: SnmpAuthConfig) => SnmpSessionLike;
  } = {},
): Promise<SnmpPollResult> {
  const startedAt = Date.now();
  const factory = options.sessionFactory ?? createNetSnmpSession;
  let session: SnmpSessionLike | null = null;

  try {
    session = factory(targetIp, auth);
    const systemVarbinds = await session.get([SNMP_OIDS.sysDescr, SNMP_OIDS.sysUpTime, SNMP_OIDS.sysName]);
    const system = parseSnmpSystemVarbinds(systemVarbinds);

    const safeSubtree = async (oid: string) => {
      try {
        return await session!.subtree(oid);
      } catch {
        return [] as Varbind[];
      }
    };

    const [ifDescr, ifOperStatus, ifHCInOctets, ifHCOutOctets] = await Promise.all([
      safeSubtree(SNMP_OIDS.ifDescr),
      safeSubtree(SNMP_OIDS.ifOperStatus),
      safeSubtree(SNMP_OIDS.ifHCInOctets),
      safeSubtree(SNMP_OIDS.ifHCOutOctets),
    ]);

    let ifInOctets: Varbind[] = [];
    let ifOutOctets: Varbind[] = [];
    if (ifHCInOctets.length === 0 && ifHCOutOctets.length === 0) {
      [ifInOctets, ifOutOctets] = await Promise.all([
        safeSubtree(SNMP_OIDS.ifInOctets),
        safeSubtree(SNMP_OIDS.ifOutOctets),
      ]);
    }

    const interfaces = parseIfMibVarbinds({
      ifDescr,
      ifOperStatus,
      ifInOctets,
      ifOutOctets,
      ifHCInOctets,
      ifHCOutOctets,
    });

    const isGrandstream =
      options.includeGrandstreamGwn ||
      (system.sysDescr?.toLowerCase().includes("grandstream") ?? false) ||
      (system.sysDescr?.toLowerCase().includes("gwn") ?? false);

    let grandstreamGwn: GrandstreamGwnTelemetry | null = null;
    if (isGrandstream) {
      try {
        const [gwnScalars, gwnRadios] = await Promise.all([
          session
            .get([
              SNMP_OIDS.gwnDeviceModel,
              SNMP_OIDS.gwnFirmwareVersion,
              SNMP_OIDS.gwnMacAddress,
              SNMP_OIDS.gwnConnectedClients,
            ])
            .catch(() => [] as Varbind[]),
          safeSubtree(SNMP_OIDS.gwnRadioTable),
        ]);
        grandstreamGwn = parseGrandstreamGwnVarbinds(gwnScalars, gwnRadios);
      } catch {
        grandstreamGwn = {
          model: null,
          firmwareVersion: null,
          macAddress: null,
          connectedClients: null,
          radios: [],
        };
      }
    }

    return {
      reachable: true,
      latencyMs: Date.now() - startedAt,
      sysName: system.sysName,
      sysDescr: system.sysDescr,
      uptimeSeconds: system.uptimeSeconds,
      interfaces,
      grandstreamGwn,
      error: null,
    };
  } catch (error) {
    return {
      reachable: false,
      latencyMs: Date.now() - startedAt,
      sysName: null,
      sysDescr: null,
      uptimeSeconds: null,
      interfaces: [],
      grandstreamGwn: null,
      error: error instanceof Error ? error.message.slice(0, 500) : String(error),
    };
  } finally {
    session?.close();
  }
}

export function decryptSnmpAuthConfig(encryptedSnmpAuth: string): SnmpAuthConfig {
  const plaintext = decryptSecret(encryptedSnmpAuth, coreEnv().CREDENTIAL_ENCRYPTION_KEY);
  const parsed = snmpAuthConfigSchema.safeParse(JSON.parse(plaintext));
  if (!parsed.success) {
    throw new Error("Stored SNMP credential configuration is invalid");
  }
  return parsed.data;
}

export function buildEncryptedSnmpPayload(input: {
  snmpVersion: "none" | "2c" | "3";
  snmpCommunity?: string;
  snmpPort?: number;
  snmpV3Username?: string;
  snmpV3SecurityLevel?: "noAuthNoPriv" | "authNoPriv" | "authPriv";
  snmpV3AuthProtocol?: "md5" | "sha" | "sha256" | "sha512";
  snmpV3AuthKey?: string;
  snmpV3PrivProtocol?: "des" | "aes";
  snmpV3PrivKey?: string;
}): { snmpVersion: string | null; encryptedSnmpAuth: string | null } {
  if (input.snmpVersion === "none") {
    return { snmpVersion: null, encryptedSnmpAuth: null };
  }
  const config =
    input.snmpVersion === "2c"
      ? snmpAuthConfigSchema.parse({
          version: "2c",
          community: input.snmpCommunity,
          port: input.snmpPort ?? 161,
        })
      : snmpAuthConfigSchema.parse({
          version: "3",
          username: input.snmpV3Username,
          securityLevel: input.snmpV3SecurityLevel ?? "authPriv",
          authProtocol: input.snmpV3AuthProtocol ?? "sha",
          authKey: input.snmpV3AuthKey || undefined,
          privProtocol: input.snmpV3PrivProtocol ?? "aes",
          privKey: input.snmpV3PrivKey || undefined,
          port: input.snmpPort ?? 161,
        });
  return {
    snmpVersion: config.version,
    encryptedSnmpAuth: encryptSecret(JSON.stringify(config), coreEnv().CREDENTIAL_ENCRYPTION_KEY),
  };
}

/**
 * Poll all SNMP-enabled adopted NetworkDevices for a tenant using bounded
 * concurrency so unreachable devices never stall the Ubuntu worker.
 */
export async function syncTenantSnmpDevices(
  tenantId: string,
  options: {
    deviceId?: string;
    concurrency?: number;
    sessionFactory?: (ip: string, cfg: SnmpAuthConfig) => SnmpSessionLike;
  } = {},
) {
  const devices = await db.networkDevice.findMany({
    where: {
      tenantId,
      ...(options.deviceId ? { id: options.deviceId } : {}),
      adoptionStatus: "ADOPTED",
      managementIp: { not: null },
      encryptedSnmpAuth: { not: null },
      deviceCapabilities: { has: "SNMP_POLL" },
    },
    select: {
      id: true,
      tenantId: true,
      name: true,
      vendorType: true,
      managementIp: true,
      encryptedSnmpAuth: true,
      lastSeenAt: true,
    },
  });

  if (devices.length === 0) {
    return { polled: 0, online: 0, offline: 0 };
  }

  const concurrency = Math.max(1, Math.min(8, options.concurrency ?? 4));
  let cursor = 0;
  let online = 0;
  let offline = 0;

  const runWorker = async () => {
    while (cursor < devices.length) {
      const device = devices[cursor++];
      if (!device || !device.managementIp || !device.encryptedSnmpAuth) continue;

      const observedAt = new Date();
      let result: SnmpPollResult;
      try {
        const auth = decryptSnmpAuthConfig(device.encryptedSnmpAuth);
        result = await pollSnmpDevice(device.managementIp, auth, {
          includeGrandstreamGwn: device.vendorType === "GRANDSTREAM_GWN",
          sessionFactory: options.sessionFactory,
        });
      } catch (error) {
        result = {
          reachable: false,
          latencyMs: 0,
          sysName: null,
          sysDescr: null,
          uptimeSeconds: null,
          interfaces: [],
          grandstreamGwn: null,
          error: error instanceof Error ? error.message.slice(0, 500) : String(error),
        };
      }

      if (result.reachable) {
        online += 1;
      } else {
        offline += 1;
      }

      const nextState = result.reachable ? "ONLINE" : "OFFLINE";
      await db.$transaction([
        db.networkDevice.update({
          where: { id: device.id },
          data: {
            operatingState: nextState,
            ...(result.reachable ? { lastSeenAt: observedAt } : {}),
            ...(result.grandstreamGwn?.firmwareVersion
              ? { firmwareVersion: result.grandstreamGwn.firmwareVersion }
              : {}),
            ...(result.grandstreamGwn?.model ? { model: result.grandstreamGwn.model } : {}),
          },
        }),
        db.deviceCapabilityState.upsert({
          where: { deviceId_capability: { deviceId: device.id, capability: "SNMP_POLL" } },
          update: {
            status: result.reachable ? "OPERATIONAL" : "TEMPORARILY_UNREACHABLE",
            supported: true,
            configured: true,
            operational: result.reachable,
            source: "SNMP_WORKER",
            checkedAt: observedAt,
            lastError: result.error,
            evidence: sanitizeRouterOsJson({
              sysName: result.sysName,
              uptimeSeconds: result.uptimeSeconds,
              interfaceCount: result.interfaces.length,
              latencyMs: result.latencyMs,
            }) as Prisma.InputJsonValue,
          },
          create: {
            tenantId: device.tenantId,
            deviceId: device.id,
            capability: "SNMP_POLL",
            status: result.reachable ? "OPERATIONAL" : "TEMPORARILY_UNREACHABLE",
            supported: true,
            configured: true,
            operational: result.reachable,
            source: "SNMP_WORKER",
            checkedAt: observedAt,
            lastError: result.error,
            evidence: sanitizeRouterOsJson({
              sysName: result.sysName,
              uptimeSeconds: result.uptimeSeconds,
              interfaceCount: result.interfaces.length,
              latencyMs: result.latencyMs,
            }) as Prisma.InputJsonValue,
          },
        }),
        db.deviceTelemetrySample.create({
          data: {
            tenantId: device.tenantId,
            deviceId: device.id,
            source: "SNMP",
            reachable: result.reachable,
            latencyMs: result.latencyMs,
            sysName: result.sysName,
            sysDescr: result.sysDescr,
            uptimeSeconds: result.uptimeSeconds !== null ? BigInt(result.uptimeSeconds) : null,
            connectedClients: result.grandstreamGwn?.connectedClients ?? null,
            interfaceMetrics: sanitizeRouterOsJson(result.interfaces) as Prisma.InputJsonValue,
            wirelessMetrics: sanitizeRouterOsJson(result.grandstreamGwn ?? {}) as Prisma.InputJsonValue,
            rawMetrics: sanitizeRouterOsJson({
              sysName: result.sysName,
              sysDescr: result.sysDescr,
              uptimeSeconds: result.uptimeSeconds,
            }) as Prisma.InputJsonValue,
            lastError: result.error,
            capturedAt: observedAt,
          },
        }),
      ]);
    }
  };

  await Promise.all(Array.from({ length: Math.min(concurrency, devices.length) }, () => runWorker()));
  return { polled: devices.length, online, offline };
}
