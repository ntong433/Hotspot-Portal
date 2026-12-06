"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import {
  rebootControllerManagedDevice,
  syncNetworkController,
  testNetworkControllerConnection,
} from "@/lib/adapters/controllers/registry";
import { audit } from "@/lib/audit";
import { requireTenantPermission } from "@/lib/auth";
import { encryptSecret } from "@/lib/crypto";
import { db } from "@/lib/db";
import { coreEnv } from "@/lib/env";

const controllerInputSchema = z.object({
  controllerId: z.string().trim().optional().or(z.literal("")),
  name: z.string().trim().min(2, "Controller name must be at least 2 characters").max(120),
  controllerType: z.enum(["OMADA_OPENAPI", "GWN_CLOUD", "GWN_MANAGER"]),
  baseUrl: z.url("Enter a valid controller base URL").refine((u) => u.startsWith("http://") || u.startsWith("https://"), "URL must start with http:// or https://"),
  siteId: z.string().trim().optional().or(z.literal("")),
  externalOrgId: z.string().trim().max(120).optional().or(z.literal("")),
  authMode: z.enum(["API_KEY", "OAUTH_CLIENT_CREDENTIALS", "APP_ID_SECRET"]),
  apiKey: z.string().trim().max(512).optional().or(z.literal("")),
  clientId: z.string().trim().max(256).optional().or(z.literal("")),
  clientSecret: z.string().trim().max(512).optional().or(z.literal("")),
  appId: z.string().trim().max(256).optional().or(z.literal("")),
  secretKey: z.string().trim().max(512).optional().or(z.literal("")),
});

function buildControllerCredentialsObject(input: z.infer<typeof controllerInputSchema>): Record<string, unknown> | null {
  if (input.authMode === "API_KEY") {
    if (!input.apiKey) return null;
    return {
      apiKey: input.apiKey,
      ...(input.externalOrgId ? { omadacId: input.externalOrgId } : {}),
    };
  }
  if (input.authMode === "OAUTH_CLIENT_CREDENTIALS") {
    if (!input.clientId || !input.clientSecret) return null;
    return {
      clientId: input.clientId,
      clientSecret: input.clientSecret,
      ...(input.externalOrgId ? { omadacId: input.externalOrgId } : {}),
    };
  }
  if (!input.appId || !input.secretKey) return null;
  return {
    appId: input.appId,
    secretKey: input.secretKey,
    ...(input.externalOrgId ? { networkId: input.externalOrgId } : {}),
  };
}

export async function saveNetworkControllerAction(formData: FormData) {
  const admin = await requireTenantPermission("network.manage");
  const parsed = controllerInputSchema.safeParse({
    controllerId: formData.get("controllerId") ?? "",
    name: formData.get("name"),
    controllerType: formData.get("controllerType"),
    baseUrl: formData.get("baseUrl"),
    siteId: formData.get("siteId") ?? "",
    externalOrgId: formData.get("externalOrgId") ?? "",
    authMode: formData.get("authMode"),
    apiKey: formData.get("apiKey") ?? "",
    clientId: formData.get("clientId") ?? "",
    clientSecret: formData.get("clientSecret") ?? "",
    appId: formData.get("appId") ?? "",
    secretKey: formData.get("secretKey") ?? "",
  });

  if (!parsed.success) {
    redirect(`/admin/network/controllers?error=${encodeURIComponent(parsed.error.issues[0]?.message ?? "Invalid controller details")}`);
  }
  const input = parsed.data;

  if (input.siteId) {
    const site = await db.site.findFirst({ where: { id: input.siteId, tenantId: admin.tenantId }, select: { id: true } });
    if (!site) redirect("/admin/network/controllers?error=Selected+site+is+not+authorized");
  }

  const credsObj = buildControllerCredentialsObject(input);
  const encryptionKey = coreEnv().CREDENTIAL_ENCRYPTION_KEY;

  if (input.controllerId) {
    const existing = await db.networkController.findFirst({
      where: { id: input.controllerId, tenantId: admin.tenantId },
    });
    if (!existing) redirect("/admin/network/controllers?error=Controller+not+found");

    await db.networkController.update({
      where: { id: existing.id },
      data: {
        name: input.name,
        controllerType: input.controllerType,
        baseUrl: input.baseUrl.replace(/\/+$/, ""),
        siteId: input.siteId || null,
        externalOrgId: input.externalOrgId || null,
        authMode: input.authMode,
        ...(credsObj ? { encryptedCredentials: encryptSecret(JSON.stringify(credsObj), encryptionKey) } : {}),
      },
    });

    await audit({
      tenantId: admin.tenantId,
      adminId: admin.id,
      actorType: "ADMIN",
      action: "NETWORK_CONTROLLER_UPDATED",
      resourceType: "NetworkController",
      resourceId: existing.id,
      metadata: { controllerType: input.controllerType, authMode: input.authMode, credentialsRotated: Boolean(credsObj) },
    });

    revalidatePath("/admin/network/controllers");
    redirect(`/admin/network/controllers?notice=${encodeURIComponent(`Updated controller '${input.name}'.`)}`);
  }

  if (!credsObj) {
    redirect("/admin/network/controllers?error=Provide+all+required+API+credentials+for+the+selected+auth+mode");
  }

  const created = await db.networkController.create({
    data: {
      tenantId: admin.tenantId,
      siteId: input.siteId || null,
      name: input.name,
      controllerType: input.controllerType,
      baseUrl: input.baseUrl.replace(/\/+$/, ""),
      externalOrgId: input.externalOrgId || null,
      authMode: input.authMode,
      encryptedCredentials: encryptSecret(JSON.stringify(credsObj), encryptionKey),
      status: "PENDING",
    },
  });

  await audit({
    tenantId: admin.tenantId,
    adminId: admin.id,
    actorType: "ADMIN",
    action: "NETWORK_CONTROLLER_CREATED",
    resourceType: "NetworkController",
    resourceId: created.id,
    metadata: { controllerType: created.controllerType, authMode: created.authMode, baseUrl: created.baseUrl },
  });

  revalidatePath("/admin/network/controllers");
  redirect(`/admin/network/controllers?notice=${encodeURIComponent(`Saved controller '${created.name}'. Run Test Connection or Sync Fleet Now.`)}`);
}

export async function deleteNetworkControllerAction(formData: FormData) {
  const admin = await requireTenantPermission("network.manage");
  const controllerId = String(formData.get("controllerId") ?? "").trim();
  if (!controllerId) redirect("/admin/network/controllers?error=Missing+controller+ID");

  const deleted = await db.networkController.deleteMany({
    where: { id: controllerId, tenantId: admin.tenantId },
  });
  if (!deleted.count) redirect("/admin/network/controllers?error=Controller+not+found");

  await audit({
    tenantId: admin.tenantId,
    adminId: admin.id,
    actorType: "ADMIN",
    action: "NETWORK_CONTROLLER_DELETED",
    resourceType: "NetworkController",
    resourceId: controllerId,
  });

  revalidatePath("/admin/network/controllers");
  redirect("/admin/network/controllers?notice=Controller+removed");
}

export async function testNetworkControllerAction(formData: FormData) {
  const admin = await requireTenantPermission("network.manage");
  const controllerId = String(formData.get("controllerId") ?? "").trim();
  if (!controllerId) redirect("/admin/network/controllers?error=Missing+controller+ID");

  let notice = "";
  let errMsg = "";
  try {
    const result = await testNetworkControllerConnection(controllerId, admin.tenantId);
    notice = result.message;
  } catch (error) {
    errMsg = error instanceof Error ? error.message : "Controller connection test failed";
  }

  revalidatePath("/admin/network/controllers");
  if (errMsg) redirect(`/admin/network/controllers?error=${encodeURIComponent(errMsg)}`);
  redirect(`/admin/network/controllers?notice=${encodeURIComponent(notice)}`);
}

export async function syncNetworkControllerNowAction(formData: FormData) {
  const admin = await requireTenantPermission("network.manage");
  const controllerId = String(formData.get("controllerId") ?? "").trim();
  if (!controllerId) redirect("/admin/network/controllers?error=Missing+controller+ID");

  let notice = "";
  let errMsg = "";
  try {
    const result = await syncNetworkController(controllerId, admin.tenantId);
    notice = `Synced ${result.synced} device${result.synced === 1 ? "" : "s"} (${result.created} new, ${result.updated} updated).`;
  } catch (error) {
    errMsg = error instanceof Error ? error.message : "Controller fleet sync failed";
  }

  revalidatePath("/admin/network/controllers");
  revalidatePath("/admin/modules/network-topology");
  revalidatePath("/admin/routers");
  if (errMsg) redirect(`/admin/network/controllers?error=${encodeURIComponent(errMsg)}`);
  redirect(`/admin/network/controllers?notice=${encodeURIComponent(notice)}`);
}

export async function rebootControllerDeviceAction(formData: FormData) {
  const admin = await requireTenantPermission("network.manage");
  const deviceId = String(formData.get("deviceId") ?? "").trim();
  if (!deviceId) redirect("/admin/routers?error=Missing+device+ID");

  const device = await db.networkDevice.findFirst({
    where: { id: deviceId, tenantId: admin.tenantId },
    include: {
      telemetrySamples: {
        where: { source: "CONTROLLER" },
        orderBy: { capturedAt: "desc" },
        take: 1,
      },
    },
  });
  if (!device || !device.controllerId || !device.macAddress) {
    redirect(`/admin/network/devices/${deviceId}/overview?error=Device+is+not+linked+to+a+vendor+controller`);
  }

  const latestWireless = (device.telemetrySamples[0]?.wirelessMetrics ?? {}) as Record<string, unknown>;
  let notice = "";
  let errMsg = "";
  try {
    const res = await rebootControllerManagedDevice(device.controllerId, admin.tenantId, {
      macAddress: device.macAddress,
      externalId: typeof latestWireless.externalId === "string" ? latestWireless.externalId : undefined,
      siteIdExternal: typeof latestWireless.siteIdExternal === "string" ? latestWireless.siteIdExternal : undefined,
    });
    notice = res.message;
    await audit({
      tenantId: admin.tenantId,
      adminId: admin.id,
      actorType: "ADMIN",
      action: "CONTROLLER_DEVICE_REBOOTED",
      resourceType: "NetworkDevice",
      resourceId: device.id,
      metadata: { controllerId: device.controllerId, macAddress: device.macAddress },
    });
  } catch (error) {
    errMsg = error instanceof Error ? error.message : "Remote AP reboot failed";
  }

  revalidatePath(`/admin/network/devices/${deviceId}/overview`);
  if (errMsg) redirect(`/admin/network/devices/${deviceId}/overview?error=${encodeURIComponent(errMsg)}`);
  redirect(`/admin/network/devices/${deviceId}/overview?notice=${encodeURIComponent(notice)}`);
}
