"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { mikrotikNetworkAdapter } from "@/lib/adapters/network/mikrotik";
import { audit } from "@/lib/audit";
import { requireTenantPermission } from "@/lib/auth";
import { encryptSecret } from "@/lib/crypto";
import { db } from "@/lib/db";
import { coreEnv } from "@/lib/env";
import { enqueueJob, JobType } from "@/lib/jobs";
import { normalizeMacUppercase } from "@/lib/network/oui";
import { routerWithCredential } from "@/lib/router-credentials";

const createPppoeSchema = z.object({
  routerId: z.string().min(1, "Select a PPPoE gateway router"),
  username: z.string().trim().min(2).max(64).regex(/^[a-zA-Z0-9._@-]+$/, "Username may contain letters, numbers, ., _, @, -"),
  password: z.string().min(6, "PPPoE password must be at least 6 characters").max(128),
  profile: z.string().trim().max(80).optional().or(z.literal("")),
  callerIdMac: z.string().trim().max(32).optional().or(z.literal("")),
  staticIp: z.string().trim().max(45).optional().or(z.literal("")),
  customerId: z.string().trim().optional().or(z.literal("")),
  cpeDeviceId: z.string().trim().optional().or(z.literal("")),
});

const updatePppoeSchema = z.object({
  accountId: z.string().min(1),
  profile: z.string().trim().max(80).optional().or(z.literal("")),
  callerIdMac: z.string().trim().max(32).optional().or(z.literal("")),
  staticIp: z.string().trim().max(45).optional().or(z.literal("")),
  customerId: z.string().trim().optional().or(z.literal("")),
  cpeDeviceId: z.string().trim().optional().or(z.literal("")),
  newPassword: z.string().max(128).optional().or(z.literal("")),
});

const swapCpeSchema = z.object({
  cpeDeviceId: z.string().min(1),
  newMacAddress: z.string().trim().min(12, "Enter the replacement CPE MAC address").max(32),
  newModel: z.string().trim().max(120).optional().or(z.literal("")),
  candidateId: z.string().trim().optional().or(z.literal("")),
});

export async function createPppoeAccountAction(formData: FormData) {
  const admin = await requireTenantPermission("network.manage");
  const parsed = createPppoeSchema.safeParse({
    routerId: formData.get("routerId"),
    username: formData.get("username"),
    password: formData.get("password"),
    profile: formData.get("profile") ?? "",
    callerIdMac: formData.get("callerIdMac") ?? "",
    staticIp: formData.get("staticIp") ?? "",
    customerId: formData.get("customerId") ?? "",
    cpeDeviceId: formData.get("cpeDeviceId") ?? "",
  });

  if (!parsed.success) {
    redirect(`/admin/modules/pppoe?error=${encodeURIComponent(parsed.error.issues[0]?.message ?? "Invalid PPPoE details")}`);
  }
  const input = parsed.data;

  const router = await db.router.findFirst({ where: { id: input.routerId, tenantId: admin.tenantId } });
  if (!router) redirect("/admin/modules/pppoe?error=Selected+router+is+not+authorized");

  const callerIdMac = input.callerIdMac ? normalizeMacUppercase(input.callerIdMac) : null;
  if (input.callerIdMac && !callerIdMac) {
    redirect("/admin/modules/pppoe?error=Caller-ID+must+be+a+valid+MAC+address");
  }

  if (input.customerId) {
    const customer = await db.customer.findFirst({ where: { id: input.customerId, tenantId: admin.tenantId }, select: { id: true } });
    if (!customer) redirect("/admin/modules/pppoe?error=Selected+customer+is+not+authorized");
  }
  if (input.cpeDeviceId) {
    const dev = await db.networkDevice.findFirst({ where: { id: input.cpeDeviceId, tenantId: admin.tenantId }, select: { id: true } });
    if (!dev) redirect("/admin/modules/pppoe?error=Selected+CPE+device+is+not+authorized");
  }

  let errorMsg = "";
  try {
    const targetRouter = await routerWithCredential(router.id, admin.tenantId, "PROVISIONING");
    await mikrotikNetworkAdapter.createPppSecret(targetRouter, {
      name: input.username,
      password: input.password,
      profile: input.profile || undefined,
      callerId: callerIdMac,
      remoteAddress: input.staticIp || undefined,
      comment: `jaytech-tenant:${admin.tenantId}`,
    });

    const encryptedPassword = encryptSecret(input.password, coreEnv().CREDENTIAL_ENCRYPTION_KEY);
    const created = await db.pppoeAccount.create({
      data: {
        tenantId: admin.tenantId,
        siteId: router.siteId,
        routerId: router.id,
        customerId: input.customerId || null,
        cpeDeviceId: input.cpeDeviceId || null,
        username: input.username,
        encryptedPassword,
        profile: input.profile || null,
        callerIdMac,
        staticIp: input.staticIp || null,
        status: "ACTIVE",
      },
    });

    await audit({
      tenantId: admin.tenantId,
      adminId: admin.id,
      actorType: "ADMIN",
      action: "PPPOE_ACCOUNT_CREATED",
      resourceType: "PppoeAccount",
      resourceId: created.id,
      metadata: { routerId: router.id, username: created.username, callerIdMac },
    });
  } catch (error) {
    errorMsg = error instanceof Error ? error.message : "Failed to create PPPoE account";
  }

  revalidatePath("/admin/modules/pppoe");
  if (errorMsg) redirect(`/admin/modules/pppoe?error=${encodeURIComponent(errorMsg)}`);
  redirect(`/admin/modules/pppoe?notice=${encodeURIComponent(`PPPoE account '${input.username}' provisioned on ${router.name}.`)}`);
}

export async function updatePppoeAccountAction(formData: FormData) {
  const admin = await requireTenantPermission("network.manage");
  const parsed = updatePppoeSchema.safeParse({
    accountId: formData.get("accountId"),
    profile: formData.get("profile") ?? "",
    callerIdMac: formData.get("callerIdMac") ?? "",
    staticIp: formData.get("staticIp") ?? "",
    customerId: formData.get("customerId") ?? "",
    cpeDeviceId: formData.get("cpeDeviceId") ?? "",
    newPassword: formData.get("newPassword") ?? "",
  });
  if (!parsed.success) {
    redirect(`/admin/modules/pppoe?error=${encodeURIComponent(parsed.error.issues[0]?.message ?? "Invalid PPPoE update")}`);
  }
  const input = parsed.data;

  const account = await db.pppoeAccount.findFirst({
    where: { id: input.accountId, tenantId: admin.tenantId },
  });
  if (!account) redirect("/admin/modules/pppoe?error=PPPoE+account+not+found");

  const callerIdMac = input.callerIdMac ? normalizeMacUppercase(input.callerIdMac) : null;
  if (input.callerIdMac && !callerIdMac) {
    redirect("/admin/modules/pppoe?error=Caller-ID+must+be+a+valid+MAC+address");
  }

  let errorMsg = "";
  try {
    if (account.routerId) {
      const targetRouter = await routerWithCredential(account.routerId, admin.tenantId, "PROVISIONING");
      const secrets = await mikrotikNetworkAdapter.listPppSecrets(targetRouter);
      const match = secrets.find((s) => s.name === account.username);
      if (match?.id) {
        await mikrotikNetworkAdapter.updatePppSecret(targetRouter, match.id, {
          profile: input.profile || undefined,
          callerId: callerIdMac,
          remoteAddress: input.staticIp || null,
          ...(input.newPassword && input.newPassword.length >= 6 ? { password: input.newPassword } : {}),
        });
      }
    }

    await db.pppoeAccount.update({
      where: { id: account.id },
      data: {
        profile: input.profile || null,
        callerIdMac,
        staticIp: input.staticIp || null,
        customerId: input.customerId || null,
        cpeDeviceId: input.cpeDeviceId || null,
        ...(input.newPassword && input.newPassword.length >= 6
          ? { encryptedPassword: encryptSecret(input.newPassword, coreEnv().CREDENTIAL_ENCRYPTION_KEY) }
          : {}),
      },
    });

    await audit({
      tenantId: admin.tenantId,
      adminId: admin.id,
      actorType: "ADMIN",
      action: "PPPOE_ACCOUNT_UPDATED",
      resourceType: "PppoeAccount",
      resourceId: account.id,
      metadata: { username: account.username, callerIdMac, profile: input.profile || null },
    });
  } catch (error) {
    errorMsg = error instanceof Error ? error.message : "Failed to update PPPoE account";
  }

  revalidatePath("/admin/modules/pppoe");
  if (errorMsg) redirect(`/admin/modules/pppoe?error=${encodeURIComponent(errorMsg)}`);
  redirect(`/admin/modules/pppoe?notice=${encodeURIComponent(`Updated PPPoE account '${account.username}'.`)}`);
}

export async function togglePppoeAccountStatusAction(formData: FormData) {
  const admin = await requireTenantPermission("network.manage");
  const accountId = String(formData.get("accountId") ?? "").trim();
  const desired = String(formData.get("desiredStatus") ?? "").trim();
  if (!accountId || (desired !== "ACTIVE" && desired !== "SUSPENDED")) {
    redirect("/admin/modules/pppoe?error=Invalid+PPPoE+status+request");
  }

  const account = await db.pppoeAccount.findFirst({ where: { id: accountId, tenantId: admin.tenantId } });
  if (!account) redirect("/admin/modules/pppoe?error=PPPoE+account+not+found");

  const disable = desired === "SUSPENDED";
  let errorMsg = "";
  try {
    if (account.routerId) {
      const targetRouter = await routerWithCredential(account.routerId, admin.tenantId, "PROVISIONING");
      const secrets = await mikrotikNetworkAdapter.listPppSecrets(targetRouter);
      const match = secrets.find((s) => s.name === account.username);
      if (match?.id) {
        await mikrotikNetworkAdapter.setPppSecretDisabled(targetRouter, match.id, disable);
      }
      if (disable) {
        await mikrotikNetworkAdapter.disconnectPppActive(targetRouter, { username: account.username });
      }
    }

    await db.pppoeAccount.update({
      where: { id: account.id },
      data: { status: desired },
    });

    await audit({
      tenantId: admin.tenantId,
      adminId: admin.id,
      actorType: "ADMIN",
      action: disable ? "PPPOE_ACCOUNT_SUSPENDED" : "PPPOE_ACCOUNT_ENABLED",
      resourceType: "PppoeAccount",
      resourceId: account.id,
      metadata: { username: account.username },
    });
  } catch (error) {
    errorMsg = error instanceof Error ? error.message : "Failed to update PPPoE account status";
  }

  revalidatePath("/admin/modules/pppoe");
  if (errorMsg) redirect(`/admin/modules/pppoe?error=${encodeURIComponent(errorMsg)}`);
  redirect(`/admin/modules/pppoe?notice=${encodeURIComponent(`PPPoE account '${account.username}' is now ${desired}.`)}`);
}

export async function disconnectPppoeSessionAction(formData: FormData) {
  const admin = await requireTenantPermission("network.manage");
  const accountId = String(formData.get("accountId") ?? "").trim();
  if (!accountId) redirect("/admin/modules/pppoe?error=Missing+account+ID");

  const account = await db.pppoeAccount.findFirst({ where: { id: accountId, tenantId: admin.tenantId } });
  if (!account || !account.routerId) {
    redirect("/admin/modules/pppoe?error=PPPoE+account+is+not+linked+to+a+MikroTik+router");
  }

  let disconnected = 0;
  let errorMsg = "";
  try {
    const targetRouter = await routerWithCredential(account.routerId, admin.tenantId, "PROVISIONING");
    disconnected = await mikrotikNetworkAdapter.disconnectPppActive(targetRouter, { username: account.username });
    await audit({
      tenantId: admin.tenantId,
      adminId: admin.id,
      actorType: "ADMIN",
      action: "PPPOE_SESSION_DISCONNECTED",
      resourceType: "PppoeAccount",
      resourceId: account.id,
      metadata: { username: account.username, disconnected },
    });
  } catch (error) {
    errorMsg = error instanceof Error ? error.message : "Failed to disconnect PPPoE session";
  }

  revalidatePath("/admin/modules/pppoe");
  if (errorMsg) redirect(`/admin/modules/pppoe?error=${encodeURIComponent(errorMsg)}`);
  redirect(
    `/admin/modules/pppoe?notice=${encodeURIComponent(`Disconnected ${disconnected} active PPPoE session${disconnected === 1 ? "" : "s"} for '${account.username}'.`)}`,
  );
}

export async function syncPppoeFromRouterAction(formData: FormData) {
  const admin = await requireTenantPermission("network.manage");
  const routerId = String(formData.get("routerId") ?? "").trim();
  const routers = await db.router.findMany({
    where: { tenantId: admin.tenantId, ...(routerId ? { id: routerId } : {}) },
    select: { id: true, device: { select: { connectorId: true } } },
  });
  if (!routers.length) redirect("/admin/modules/pppoe?error=No+routers+found+to+sync");

  const slot = Math.floor(Date.now() / 15_000);
  for (const r of routers) {
    await enqueueJob({
      tenantId: admin.tenantId,
      connectorId: r.device?.connectorId ?? undefined,
      type: JobType.SYNC_ROUTER,
      payload: { routerId: r.id },
      uniqueKey: `pppoe-sync:${r.id}:${slot}`,
    });
  }

  revalidatePath("/admin/modules/pppoe");
  redirect(`/admin/modules/pppoe?notice=${encodeURIComponent(`Queued PPPoE secret & session sync across ${routers.length} router${routers.length === 1 ? "" : "s"}.`)}`);
}

export async function swapCpeHardwareAction(formData: FormData) {
  const admin = await requireTenantPermission("network.manage");
  const parsed = swapCpeSchema.safeParse({
    cpeDeviceId: formData.get("cpeDeviceId"),
    newMacAddress: formData.get("newMacAddress"),
    newModel: formData.get("newModel") ?? "",
    candidateId: formData.get("candidateId") ?? "",
  });
  if (!parsed.success) {
    redirect(`/admin/modules/cpe-management?error=${encodeURIComponent(parsed.error.issues[0]?.message ?? "Invalid CPE hardware swap input")}`);
  }
  const input = parsed.data;
  const newMacUpper = normalizeMacUppercase(input.newMacAddress);
  if (!newMacUpper) {
    redirect("/admin/modules/cpe-management?error=Replacement+MAC+address+is+invalid");
  }

  const cpe = await db.cpeDevice.findFirst({
    where: { id: input.cpeDeviceId, tenantId: admin.tenantId },
    include: {
      networkDevice: {
        include: { pppoeAccounts: true },
      },
    },
  });
  if (!cpe) redirect("/admin/modules/cpe-management?error=CPE+device+not+found+in+this+tenant");

  const previousMac = cpe.networkDevice.macAddress;

  // Perform DB swap while preserving customer, subscription, and billing linkage
  await db.$transaction(async (tx) => {
    await tx.networkDevice.update({
      where: { id: cpe.networkDeviceId },
      data: {
        macAddress: newMacUpper,
        ...(input.newModel ? { model: input.newModel } : {}),
      },
    });
    if (cpe.networkDevice.pppoeAccounts.length > 0) {
      await tx.pppoeAccount.updateMany({
        where: { tenantId: admin.tenantId, cpeDeviceId: cpe.networkDeviceId },
        data: { callerIdMac: newMacUpper },
      });
    }
    if (input.candidateId) {
      await tx.cpeAdoptionCandidate.updateMany({
        where: { id: input.candidateId, tenantId: admin.tenantId },
        data: { status: "ADOPTED", adoptedDeviceId: cpe.networkDeviceId },
      });
    }
  });

  // Push updated UPPERCASE caller-id lock to MikroTik for linked PPPoE accounts
  const routerWarnings: string[] = [];
  for (const account of cpe.networkDevice.pppoeAccounts) {
    if (!account.routerId) continue;
    try {
      const targetRouter = await routerWithCredential(account.routerId, admin.tenantId, "PROVISIONING");
      const secrets = await mikrotikNetworkAdapter.listPppSecrets(targetRouter);
      const match = secrets.find((s) => s.name === account.username);
      if (match?.id) {
        await mikrotikNetworkAdapter.setPppSecretCallerId(targetRouter, match.id, newMacUpper);
        await mikrotikNetworkAdapter.disconnectPppActive(targetRouter, { username: account.username });
      }
    } catch (err) {
      routerWarnings.push(`${account.username}: ${err instanceof Error ? err.message : "router update failed"}`);
    }
  }

  await audit({
    tenantId: admin.tenantId,
    adminId: admin.id,
    actorType: "ADMIN",
    action: "CPE_HARDWARE_SWAPPED",
    resourceType: "NetworkDevice",
    resourceId: cpe.networkDeviceId,
    metadata: {
      cpeDeviceId: cpe.id,
      previousMac,
      newMac: newMacUpper,
      relinkedPppoeAccounts: cpe.networkDevice.pppoeAccounts.map((a) => a.username),
      routerWarnings,
    },
  });

  revalidatePath("/admin/modules/cpe-management");
  revalidatePath("/admin/modules/pppoe");
  revalidatePath("/admin/modules/cpe-adoption-queue");

  const suffix = routerWarnings.length ? ` (router caller-id warning: ${routerWarnings.join("; ")})` : "";
  redirect(
    `/admin/modules/cpe-management?notice=${encodeURIComponent(`Swapped ${cpe.networkDevice.name} MAC to ${newMacUpper} with billing preserved${suffix}.`)}`,
  );
}
