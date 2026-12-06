"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import type { DeviceCapability, DeviceRole, DeviceType, DeviceVendor } from "@/generated/prisma/client";
import { buildEncryptedSnmpPayload, syncTenantSnmpDevices } from "@/lib/adapters/monitoring/snmp";
import { audit } from "@/lib/audit";
import { requireTenantPermission } from "@/lib/auth";
import { db } from "@/lib/db";
import { DEFAULT_CAPABILITIES_BY_ROLE } from "@/lib/network/capabilities";
import { normalizeMacUppercase } from "@/lib/network/oui";

const multiRoleDeviceSchema = z.object({
  siteId: z.string().min(1, "Select an active site"),
  name: z.string().trim().min(2, "Device name must be at least 2 characters").max(120),
  deviceRole: z.enum(["SWITCH", "ACCESS_POINT", "CPE_BRIDGE", "CPE_PPPOE"]),
  vendorType: z.enum([
    "MIKROTIK",
    "TPLINK_OMADA",
    "TPLINK_PHAROS",
    "GRANDSTREAM_GWN",
    "UBIQUITI",
    "GENERIC_SNMP",
  ]),
  model: z.string().trim().max(120).optional().or(z.literal("")),
  macAddress: z.string().trim().max(32).optional().or(z.literal("")),
  managementIp: z.string().trim().max(64).optional().or(z.literal("")),
  parentDeviceId: z.string().trim().optional().or(z.literal("")),
  uplinkPort: z.string().trim().max(64).optional().or(z.literal("")),
  controllerId: z.string().trim().optional().or(z.literal("")),
  customerId: z.string().trim().optional().or(z.literal("")),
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

function mapRoleToType(role: DeviceRole): DeviceType {
  switch (role) {
    case "SWITCH":
      return "SWITCH";
    case "ACCESS_POINT":
      return "ACCESS_POINT";
    case "CPE_BRIDGE":
    case "CPE_PPPOE":
      return "CPE";
    default:
      return "ROUTER";
  }
}

export async function createMultiRoleDeviceAction(formData: FormData) {
  const admin = await requireTenantPermission("network.manage");
  const parsed = multiRoleDeviceSchema.safeParse({
    siteId: formData.get("siteId"),
    name: formData.get("name"),
    deviceRole: formData.get("deviceRole"),
    vendorType: formData.get("vendorType"),
    model: formData.get("model") ?? "",
    macAddress: formData.get("macAddress") ?? "",
    managementIp: formData.get("managementIp") ?? "",
    parentDeviceId: formData.get("parentDeviceId") ?? "",
    uplinkPort: formData.get("uplinkPort") ?? "",
    controllerId: formData.get("controllerId") ?? "",
    customerId: formData.get("customerId") ?? "",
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
    redirect(`/admin/network-devices/add/device?error=${encodeURIComponent(parsed.error.issues[0]?.message ?? "Invalid device details")}`);
  }

  const input = parsed.data;
  const normalizedMac = input.macAddress ? normalizeMacUppercase(input.macAddress) : null;
  if (input.macAddress && !normalizedMac) {
    redirect("/admin/network-devices/add/device?error=Enter+a+valid+MAC+address+(e.g.+AA:BB:CC:DD:EE:FF)");
  }

  const site = await db.site.findFirst({ where: { id: input.siteId, tenantId: admin.tenantId, active: true } });
  if (!site) redirect("/admin/network-devices/add/device?error=Selected+site+is+not+available");

  if (input.parentDeviceId) {
    const parent = await db.networkDevice.findFirst({ where: { id: input.parentDeviceId, tenantId: admin.tenantId }, select: { id: true } });
    if (!parent) redirect("/admin/network-devices/add/device?error=Selected+parent+device+is+not+authorized");
  }
  if (input.controllerId) {
    const ctrl = await db.networkController.findFirst({ where: { id: input.controllerId, tenantId: admin.tenantId }, select: { id: true } });
    if (!ctrl) redirect("/admin/network-devices/add/device?error=Selected+controller+is+not+authorized");
  }
  if (input.customerId) {
    const cust = await db.customer.findFirst({ where: { id: input.customerId, tenantId: admin.tenantId }, select: { id: true } });
    if (!cust) redirect("/admin/network-devices/add/device?error=Selected+customer+is+not+authorized");
  }

  let snmpPayload: { snmpVersion: string | null; encryptedSnmpAuth: string | null };
  try {
    snmpPayload = buildEncryptedSnmpPayload(input);
  } catch (error) {
    const msg = error instanceof Error ? error.message : "Invalid SNMP credentials";
    redirect(`/admin/network-devices/add/device?error=${encodeURIComponent(msg)}`);
  }

  const caps = new Set<DeviceCapability>(DEFAULT_CAPABILITIES_BY_ROLE[input.deviceRole]);
  if (snmpPayload.encryptedSnmpAuth) caps.add("SNMP_POLL");
  if (input.controllerId) caps.add("CONTROLLER_SYNC");

  const device = await db.$transaction(async (tx) => {
    const created = await tx.networkDevice.create({
      data: {
        tenantId: admin.tenantId,
        siteId: site.id,
        name: input.name,
        type: mapRoleToType(input.deviceRole),
        deviceRole: input.deviceRole,
        vendor: input.vendorType as DeviceVendor,
        vendorType: input.vendorType as DeviceVendor,
        deviceCapabilities: [...caps],
        model: input.model || null,
        macAddress: normalizedMac,
        managementIp: input.managementIp || null,
        managementAddress: input.managementIp || null,
        managementProtocol: snmpPayload.snmpVersion
          ? `SNMPv${snmpPayload.snmpVersion}`
          : input.controllerId
            ? "CONTROLLER_API"
            : "LAYER2_PASSIVE",
        parentDeviceId: input.parentDeviceId || null,
        uplinkPort: input.uplinkPort || null,
        controllerId: input.controllerId || null,
        snmpVersion: snmpPayload.snmpVersion,
        encryptedSnmpAuth: snmpPayload.encryptedSnmpAuth,
        adoptionStatus: "ADOPTED",
        operatingState: "PENDING",
      },
    });

    if (input.deviceRole === "CPE_BRIDGE" || input.deviceRole === "CPE_PPPOE") {
      await tx.cpeDevice.create({
        data: {
          tenantId: admin.tenantId,
          siteId: site.id,
          networkDeviceId: created.id,
          customerId: input.customerId || null,
          adoptionMethod: input.controllerId ? "VENDOR_CONTROLLER" : "DIRECT_API",
          wanIp: input.managementIp || null,
          online: false,
        },
      });
    }

    return created;
  });

  await audit({
    tenantId: admin.tenantId,
    adminId: admin.id,
    actorType: "ADMIN",
    action: "NETWORK_DEVICE_ONBOARDED",
    resourceType: "NetworkDevice",
    resourceId: device.id,
    metadata: {
      deviceRole: device.deviceRole,
      vendorType: device.vendorType,
      siteId: site.id,
      parentDeviceId: device.parentDeviceId,
      snmpConfigured: Boolean(device.encryptedSnmpAuth),
      controllerId: device.controllerId,
    },
  });

  revalidatePath("/admin/routers");
  revalidatePath("/admin/modules/network-topology");
  revalidatePath("/admin/modules/cpe-management");
  redirect(`/admin/network/devices/${device.id}/overview?notice=Device+onboarded+successfully`);
}

export async function triggerDeviceSnmpPollAction(formData: FormData) {
  const admin = await requireTenantPermission("network.manage");
  const deviceId = String(formData.get("deviceId") ?? "").trim();
  if (!deviceId) redirect("/admin/routers?error=Missing+device+ID");

  const device = await db.networkDevice.findFirst({
    where: { id: deviceId, tenantId: admin.tenantId },
    select: { id: true, name: true, encryptedSnmpAuth: true, managementIp: true },
  });
  if (!device) redirect("/admin/routers?error=Device+not+found");
  if (!device.encryptedSnmpAuth || !device.managementIp) {
    redirect(`/admin/network/devices/${deviceId}/overview?error=Configure+management+IP+and+SNMP+credentials+first`);
  }

  let summaryMessage = "";
  let errorMessage = "";
  try {
    const result = await syncTenantSnmpDevices(admin.tenantId, { deviceId });
    summaryMessage =
      result.online > 0
        ? `SNMP poll succeeded for ${device.name}.`
        : `SNMP poll completed but ${device.name} did not respond (marked OFFLINE).`;
  } catch (error) {
    errorMessage = error instanceof Error ? error.message : "SNMP poll failed";
  }

  revalidatePath(`/admin/network/devices/${deviceId}/overview`);
  revalidatePath("/admin/modules/network-topology");
  if (errorMessage) {
    redirect(`/admin/network/devices/${deviceId}/overview?error=${encodeURIComponent(errorMessage)}`);
  }
  redirect(`/admin/network/devices/${deviceId}/overview?notice=${encodeURIComponent(summaryMessage)}`);
}
