"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import type { DeviceCapability, DeviceRole, DeviceType, DeviceVendor } from "@/generated/prisma/client";
import { buildEncryptedSnmpPayload } from "@/lib/adapters/monitoring/snmp";
import { mikrotikNetworkAdapter } from "@/lib/adapters/network/mikrotik";
import { audit } from "@/lib/audit";
import { requireTenantPermission } from "@/lib/auth";
import { db } from "@/lib/db";
import { enqueueJob, JobType } from "@/lib/jobs";
import { DEFAULT_CAPABILITIES_BY_ROLE } from "@/lib/network/capabilities";
import { normalizeMacUppercase } from "@/lib/network/oui";
import { routerWithCredential } from "@/lib/router-credentials";

const adoptCandidateSchema = z.object({
  candidateId: z.string().min(1),
  name: z.string().trim().min(2).max(120),
  deviceRole: z.enum(["ACCESS_POINT", "SWITCH", "CPE_BRIDGE", "CPE_PPPOE"]),
  vendorType: z.enum([
    "MIKROTIK",
    "TPLINK_OMADA",
    "TPLINK_PHAROS",
    "GRANDSTREAM_GWN",
    "UBIQUITI",
    "GENERIC_SNMP",
  ]),
  siteId: z.string().min(1),
  parentDeviceId: z.string().trim().optional().or(z.literal("")),
  uplinkPort: z.string().trim().max(64).optional().or(z.literal("")),
  model: z.string().trim().max(120).optional().or(z.literal("")),
  customerId: z.string().trim().optional().or(z.literal("")),
  pppoeAccountId: z.string().trim().optional().or(z.literal("")),
  lockCallerIdOnRouter: z.boolean().default(false),
  snmpVersion: z.enum(["none", "2c", "3"]).default("none"),
  snmpCommunity: z.string().trim().max(128).optional().or(z.literal("")),
  snmpPort: z.coerce.number().int().min(1).max(65535).default(161),
  snmpV3Username: z.string().trim().max(128).optional().or(z.literal("")),
  snmpV3SecurityLevel: z.enum(["noAuthNoPriv", "authNoPriv", "authPriv"]).default("authPriv"),
  snmpV3AuthProtocol: z.enum(["md5", "sha", "sha256", "sha512"]).default("sha"),
  snmpV3AuthKey: z.string().max(128).optional().or(z.literal("")),
  snmpV3PrivProtocol: z.enum(["des", "aes"]).default("aes"),
  snmpV3PrivKey: z.string().max(128).optional().or(z.literal("")),
});

function roleToDeviceType(role: DeviceRole): DeviceType {
  switch (role) {
    case "SWITCH":
      return "SWITCH";
    case "ACCESS_POINT":
      return "ACCESS_POINT";
    default:
      return "CPE";
  }
}

export async function adoptCandidateDevice(formData: FormData) {
  const admin = await requireTenantPermission("network.manage");
  const parsed = adoptCandidateSchema.safeParse({
    candidateId: formData.get("candidateId"),
    name: formData.get("name"),
    deviceRole: formData.get("deviceRole"),
    vendorType: formData.get("vendorType") || "GENERIC_SNMP",
    siteId: formData.get("siteId"),
    parentDeviceId: formData.get("parentDeviceId") ?? "",
    uplinkPort: formData.get("uplinkPort") ?? "",
    model: formData.get("model") ?? "",
    customerId: formData.get("customerId") ?? "",
    pppoeAccountId: formData.get("pppoeAccountId") ?? "",
    lockCallerIdOnRouter: formData.get("lockCallerIdOnRouter") === "on",
    snmpVersion: formData.get("snmpVersion") || "none",
    snmpCommunity: formData.get("snmpCommunity") ?? "",
    snmpPort: formData.get("snmpPort") || 161,
    snmpV3Username: formData.get("snmpV3Username") ?? "",
    snmpV3SecurityLevel: formData.get("snmpV3SecurityLevel") || "authPriv",
    snmpV3AuthProtocol: formData.get("snmpV3AuthProtocol") || "sha",
    snmpV3AuthKey: formData.get("snmpV3AuthKey") ?? "",
    snmpV3PrivProtocol: formData.get("snmpV3PrivProtocol") || "aes",
    snmpV3PrivKey: formData.get("snmpV3PrivKey") ?? "",
  });

  if (!parsed.success) {
    redirect(`/admin/modules/cpe-adoption-queue?error=${encodeURIComponent(parsed.error.issues[0]?.message ?? "Invalid adoption input")}`);
  }
  const input = parsed.data;

  const [candidate, site] = await Promise.all([
    db.cpeAdoptionCandidate.findFirst({
      where: { id: input.candidateId, tenantId: admin.tenantId },
      include: { sourceRouter: { select: { id: true, deviceId: true } } },
    }),
    db.site.findFirst({ where: { id: input.siteId, tenantId: admin.tenantId, active: true } }),
  ]);

  if (!candidate) redirect("/admin/modules/cpe-adoption-queue?error=Candidate+not+found+in+this+tenant");
  if (!site) redirect("/admin/modules/cpe-adoption-queue?error=Selected+site+is+not+available");

  const resolvedParentId = input.parentDeviceId || candidate.sourceRouter?.deviceId || null;
  if (resolvedParentId) {
    const parent = await db.networkDevice.findFirst({ where: { id: resolvedParentId, tenantId: admin.tenantId }, select: { id: true } });
    if (!parent) redirect("/admin/modules/cpe-adoption-queue?error=Selected+parent+device+is+not+authorized");
  }
  if (input.customerId) {
    const customer = await db.customer.findFirst({ where: { id: input.customerId, tenantId: admin.tenantId }, select: { id: true } });
    if (!customer) redirect("/admin/modules/cpe-adoption-queue?error=Selected+customer+is+not+authorized");
  }

  let snmpPayload: { snmpVersion: string | null; encryptedSnmpAuth: string | null };
  try {
    snmpPayload = buildEncryptedSnmpPayload(input);
  } catch (error) {
    redirect(`/admin/modules/cpe-adoption-queue?error=${encodeURIComponent(error instanceof Error ? error.message : "Invalid SNMP config")}`);
  }

  const macUpper = normalizeMacUppercase(candidate.macAddress) ?? candidate.macAddress.toUpperCase();
  const caps = new Set<DeviceCapability>(DEFAULT_CAPABILITIES_BY_ROLE[input.deviceRole]);
  if (snmpPayload.encryptedSnmpAuth) caps.add("SNMP_POLL");

  const adopted = await db.$transaction(async (tx) => {
    const existingByMac = await tx.networkDevice.findFirst({
      where: { tenantId: admin.tenantId, macAddress: macUpper },
    });

    const device = existingByMac
      ? await tx.networkDevice.update({
          where: { id: existingByMac.id },
          data: {
            siteId: site.id,
            name: input.name,
            type: roleToDeviceType(input.deviceRole),
            deviceRole: input.deviceRole,
            vendor: input.vendorType as DeviceVendor,
            vendorType: input.vendorType as DeviceVendor,
            deviceCapabilities: [...caps],
            model: input.model || existingByMac.model,
            managementIp: candidate.ipAddress ?? existingByMac.managementIp,
            managementAddress: candidate.ipAddress ?? existingByMac.managementAddress,
            parentDeviceId: resolvedParentId,
            uplinkPort: input.uplinkPort || candidate.ingressInterface || existingByMac.uplinkPort,
            snmpVersion: snmpPayload.snmpVersion ?? existingByMac.snmpVersion,
            encryptedSnmpAuth: snmpPayload.encryptedSnmpAuth ?? existingByMac.encryptedSnmpAuth,
            adoptionStatus: "ADOPTED",
            operatingState: "ONLINE",
            lastSeenAt: candidate.lastSeenAt,
          },
        })
      : await tx.networkDevice.create({
          data: {
            tenantId: admin.tenantId,
            siteId: site.id,
            name: input.name,
            type: roleToDeviceType(input.deviceRole),
            deviceRole: input.deviceRole,
            vendor: input.vendorType as DeviceVendor,
            vendorType: input.vendorType as DeviceVendor,
            deviceCapabilities: [...caps],
            model: input.model || candidate.detectedVendor || null,
            macAddress: macUpper,
            managementIp: candidate.ipAddress,
            managementAddress: candidate.ipAddress,
            managementProtocol: snmpPayload.snmpVersion ? `SNMPv${snmpPayload.snmpVersion}` : "LAYER2_DISCOVERED",
            parentDeviceId: resolvedParentId,
            uplinkPort: input.uplinkPort || candidate.ingressInterface || null,
            snmpVersion: snmpPayload.snmpVersion,
            encryptedSnmpAuth: snmpPayload.encryptedSnmpAuth,
            adoptionStatus: "ADOPTED",
            operatingState: "ONLINE",
            lastSeenAt: candidate.lastSeenAt,
          },
        });

    if (input.deviceRole === "CPE_BRIDGE" || input.deviceRole === "CPE_PPPOE") {
      await tx.cpeDevice.upsert({
        where: { networkDeviceId: device.id },
        update: {
          siteId: site.id,
          customerId: input.customerId || null,
          online: true,
          lastContactAt: candidate.lastSeenAt,
          wanIp: candidate.ipAddress,
          ...(candidate.signalDbm !== null
            ? { signalMetrics: { signalDbm: candidate.signalDbm, ingressInterface: candidate.ingressInterface } }
            : {}),
        },
        create: {
          tenantId: admin.tenantId,
          siteId: site.id,
          networkDeviceId: device.id,
          customerId: input.customerId || null,
          adoptionMethod: "DIRECT_API",
          online: true,
          lastContactAt: candidate.lastSeenAt,
          wanIp: candidate.ipAddress,
          ...(candidate.signalDbm !== null
            ? { signalMetrics: { signalDbm: candidate.signalDbm, ingressInterface: candidate.ingressInterface } }
            : {}),
        },
      });
    }

    await tx.cpeAdoptionCandidate.update({
      where: { id: candidate.id },
      data: { status: "ADOPTED", adoptedDeviceId: device.id },
    });

    return device;
  });

  // Bind optional PPPoE account and lock caller-id on MikroTik when requested
  let routerLockNote = "";
  if (input.deviceRole === "CPE_PPPOE" && input.pppoeAccountId) {
    const account = await db.pppoeAccount.findFirst({
      where: { id: input.pppoeAccountId, tenantId: admin.tenantId },
    });
    if (account) {
      await db.pppoeAccount.update({
        where: { id: account.id },
        data: {
          cpeDeviceId: adopted.id,
          customerId: input.customerId || account.customerId,
          callerIdMac: macUpper,
        },
      });

      if (input.lockCallerIdOnRouter && account.routerId) {
        try {
          const targetRouter = await routerWithCredential(account.routerId, admin.tenantId, "PROVISIONING");
          const secrets = await mikrotikNetworkAdapter.listPppSecrets(targetRouter);
          const match = secrets.find((item) => item.name === account.username);
          if (match?.id) {
            await mikrotikNetworkAdapter.setPppSecretCallerId(targetRouter, match.id, macUpper);
            routerLockNote = ` and locked PPPoE caller-id to ${macUpper} on MikroTik`;
          }
        } catch (err) {
          routerLockNote = ` (DB linked; MikroTik caller-id lock deferred: ${err instanceof Error ? err.message : "router unreachable"})`;
        }
      }
    }
  }

  await audit({
    tenantId: admin.tenantId,
    adminId: admin.id,
    actorType: "ADMIN",
    action: "CANDIDATE_DEVICE_ADOPTED",
    resourceType: "NetworkDevice",
    resourceId: adopted.id,
    metadata: {
      candidateId: candidate.id,
      macAddress: macUpper,
      deviceRole: adopted.deviceRole,
      discoverySource: candidate.discoverySource,
      pppoeAccountId: input.pppoeAccountId || null,
    },
  });

  revalidatePath("/admin/modules/cpe-adoption-queue");
  revalidatePath("/admin/modules/cpe-management");
  revalidatePath("/admin/modules/pppoe");
  revalidatePath("/admin/modules/network-topology");
  redirect(
    `/admin/modules/cpe-adoption-queue?notice=${encodeURIComponent(`Adopted ${adopted.name} (${macUpper})${routerLockNote}.`)}`,
  );
}

export async function ignoreCandidateDevice(formData: FormData) {
  const admin = await requireTenantPermission("network.manage");
  const candidateId = String(formData.get("candidateId") ?? "").trim();
  if (!candidateId) redirect("/admin/modules/cpe-adoption-queue?error=Missing+candidate+ID");

  const updated = await db.cpeAdoptionCandidate.updateMany({
    where: { id: candidateId, tenantId: admin.tenantId },
    data: { status: "IGNORED" },
  });
  if (!updated.count) redirect("/admin/modules/cpe-adoption-queue?error=Candidate+not+found");

  await audit({
    tenantId: admin.tenantId,
    adminId: admin.id,
    actorType: "ADMIN",
    action: "CANDIDATE_DEVICE_IGNORED",
    resourceType: "CpeAdoptionCandidate",
    resourceId: candidateId,
  });

  revalidatePath("/admin/modules/cpe-adoption-queue");
  redirect("/admin/modules/cpe-adoption-queue?notice=Candidate+ignored");
}

export async function restoreCandidateDevice(formData: FormData) {
  const admin = await requireTenantPermission("network.manage");
  const candidateId = String(formData.get("candidateId") ?? "").trim();
  if (!candidateId) redirect("/admin/modules/cpe-adoption-queue?error=Missing+candidate+ID");

  const updated = await db.cpeAdoptionCandidate.updateMany({
    where: { id: candidateId, tenantId: admin.tenantId, status: "IGNORED" },
    data: { status: "DISCOVERED" },
  });
  if (!updated.count) redirect("/admin/modules/cpe-adoption-queue?error=Ignored+candidate+not+found");

  revalidatePath("/admin/modules/cpe-adoption-queue");
  redirect("/admin/modules/cpe-adoption-queue?notice=Candidate+restored+to+queue");
}

export async function triggerDiscoveryScanNow(formData: FormData) {
  const admin = await requireTenantPermission("network.manage");
  const routerId = String(formData.get("routerId") ?? "").trim();

  const routers = await db.router.findMany({
    where: {
      tenantId: admin.tenantId,
      ...(routerId ? { id: routerId } : {}),
    },
    select: { id: true, name: true, device: { select: { connectorId: true } } },
  });

  if (routers.length === 0) {
    redirect("/admin/modules/cpe-adoption-queue?error=No+managed+gateways+found+to+scan");
  }

  const slot = Math.floor(Date.now() / 15_000);
  for (const router of routers) {
    await enqueueJob({
      tenantId: admin.tenantId,
      connectorId: router.device?.connectorId ?? undefined,
      type: JobType.SYNC_ROUTER,
      payload: { routerId: router.id },
      uniqueKey: `scan:${router.id}:${slot}`,
    });
  }

  await audit({
    tenantId: admin.tenantId,
    adminId: admin.id,
    actorType: "ADMIN",
    action: "DISCOVERY_SCAN_QUEUED",
    resourceType: "Router",
    metadata: { routerCount: routers.length, routerIds: routers.map((r) => r.id) },
  });

  revalidatePath("/admin/modules/cpe-adoption-queue");
  redirect(
    `/admin/modules/cpe-adoption-queue?notice=${encodeURIComponent(`Queued live discovery scan across ${routers.length} gateway${routers.length === 1 ? "" : "s"}.`)}`,
  );
}
