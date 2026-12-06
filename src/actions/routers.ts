"use server";

import { randomBytes, randomUUID } from "node:crypto";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { requireAdmin } from "@/lib/auth";
import { mikrotikOnboardingSchema, routerInputSchema } from "@/lib/validation";
import { encryptSecret } from "@/lib/crypto";
import { coreEnv } from "@/lib/env";
import { RouterOsClient } from "@/lib/routeros";
import { audit } from "@/lib/audit";
import { syncMonitoring, syncRouter } from "@/worker/processors";
import { buildNetworkChangePlan, type ProposedChange } from "@/lib/network-plan";
import { enqueueJob, JobType } from "@/lib/jobs";
import { Prisma } from "@/generated/prisma/client";
import { firmwarePreflight, generateRouterOnboardingScript, ROUTEROS_MINIMUM_SUPPORTED, ROUTEROS_SECURITY_BASELINE } from "@/lib/router-onboarding/script-generator";
import { adapterCatalog } from "@/lib/adapters/contracts";
import { DEFAULT_CAPABILITIES_BY_ROLE } from "@/lib/network/capabilities";
import { routerWithCredential } from "@/lib/router-credentials";
import { analyzeHotspotCoverage, discoverHotspotTopology } from "@/lib/hotspot-topology";

export async function addRouter(formData: FormData) {
  const admin = await requireAdmin(["SUPER_ADMIN", "NETWORK_ADMIN"]);
  const parsed = routerInputSchema.safeParse({
    name: formData.get("name"),
    deviceRole: formData.get("deviceRole") || "GATEWAY_COMPOSITE",
    baseUrl: formData.get("baseUrl"),
    apiUsername: formData.get("apiUsername"),
    apiPassword: formData.get("apiPassword"),
    tlsFingerprint: formData.get("tlsFingerprint"),
    caPem: formData.get("caPem") ?? "",
    authorizeProvisioning: formData.get("authorizeProvisioning") === "on",
    provisioningUsername: formData.get("provisioningUsername") ?? "",
    provisioningPassword: formData.get("provisioningPassword") ?? "",
  });
  if (!parsed.success) redirect(`/admin/routers?error=${encodeURIComponent(parsed.error.issues[0]?.message ?? "Invalid router details")}`);
  const site = await db.site.findFirst({ where: { tenantId: admin.tenantId, active: true }, orderBy: { createdAt: "asc" } });
  if (!site) redirect("/admin/sites?error=Create+a+site+before+adding+a+router");

  const encryptionKey = coreEnv().CREDENTIAL_ENCRYPTION_KEY;
  const encryptedDiscoveryPassword = encryptSecret(parsed.data.apiPassword, encryptionKey);
  const encryptedCaPem = parsed.data.caPem?.trim() ? encryptSecret(parsed.data.caPem.trim(), encryptionKey) : null;
  const certificatePin = parsed.data.tlsFingerprint || null;
  const hasDedicatedProvisioning = Boolean(parsed.data.provisioningUsername && parsed.data.provisioningPassword);
  const persistProvisioning = hasDedicatedProvisioning || parsed.data.authorizeProvisioning;

  const router = await db.$transaction(async (transaction) => {
    const deviceRole = parsed.data.deviceRole;
    const defaultCaps = [...DEFAULT_CAPABILITIES_BY_ROLE[deviceRole]];
    const device = await transaction.networkDevice.create({
      data: {
        tenantId: admin.tenantId,
        siteId: site.id,
        name: parsed.data.name,
        type: "ROUTER",
        deviceRole,
        vendor: "MIKROTIK",
        vendorType: "MIKROTIK",
        deviceCapabilities: defaultCaps,
        managementAddress: parsed.data.baseUrl,
        managementProtocol: "HTTPS_REST",
        capabilities: adapterCatalog[0].capabilities as unknown as Prisma.InputJsonValue,
        limitations: adapterCatalog[0].limitations as unknown as Prisma.InputJsonValue,
      },
    });
    const createdRouter = await transaction.router.create({
      data: {
        tenantId: admin.tenantId,
        siteId: site.id,
        deviceId: device.id,
        name: parsed.data.name,
        deviceRole,
        vendorType: "MIKROTIK",
        capabilities: defaultCaps,
        baseUrl: parsed.data.baseUrl.replace(/\/$/, ""),
        apiUsername: parsed.data.apiUsername,
        encryptedPassword: encryptedDiscoveryPassword,
        encryptedCaPem,
        tlsFingerprint: certificatePin,
        allowSelfSigned: Boolean(!encryptedCaPem && certificatePin),
      },
    });
    await transaction.routerCredential.create({
      data: {
        tenantId: admin.tenantId,
        routerId: createdRouter.id,
        purpose: "DISCOVERY",
        username: parsed.data.apiUsername,
        encryptedPassword: encryptedDiscoveryPassword,
        encryptedCaPem,
        certificatePin,
      },
    });
    if (persistProvisioning) {
      const provUser = hasDedicatedProvisioning ? parsed.data.provisioningUsername! : parsed.data.apiUsername;
      const provEncryptedPass = hasDedicatedProvisioning
        ? encryptSecret(parsed.data.provisioningPassword!, encryptionKey)
        : encryptedDiscoveryPassword;
      await transaction.routerCredential.create({
        data: {
          tenantId: admin.tenantId,
          routerId: createdRouter.id,
          purpose: "PROVISIONING",
          username: provUser,
          encryptedPassword: provEncryptedPass,
          encryptedCaPem,
          certificatePin,
        },
      });
    }
    return createdRouter;
  });
  await audit({
    tenantId: admin.tenantId,
    adminId: admin.id,
    actorType: "ADMIN",
    action: "ROUTER_ADDED_WITH_EXISTING_CREDENTIALS",
    resourceType: "Router",
    resourceId: router.id,
    metadata: { baseUrl: router.baseUrl, siteId: site.id, provisioningConfigured: persistProvisioning, dedicatedProvisioningAccount: hasDedicatedProvisioning },
  });
  redirect(`/admin/routers/${router.id}`);
}

export async function createMikrotikOnboarding(formData: FormData) {
  const admin = await requireAdmin(["SUPER_ADMIN", "NETWORK_ADMIN"]);
  const parsed = mikrotikOnboardingSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) redirect(`/admin/network-devices/add/mikrotik?error=${encodeURIComponent(parsed.error.issues[0]?.message ?? "Invalid onboarding details")}`);
  const input = parsed.data;
  const site = await db.site.findFirst({ where: { id: input.siteId, tenantId: admin.tenantId, active: true } });
  if (!site) redirect("/admin/network-devices/add/mikrotik?error=The+selected+site+is+not+available");
  const connector = input.connectorId ? await db.siteConnector.findFirst({ where: { id: input.connectorId, tenantId: admin.tenantId, siteId: site.id, revokedAt: null } }) : null;
  if (input.connectorId && !connector) redirect("/admin/network-devices/add/mikrotik?error=The+selected+connector+is+not+authorized+for+this+site");

  const onboardingId = `onboard_${randomUUID().replaceAll("-", "")}`;
  const suffix = randomBytes(5).toString("hex");
  const discoveryUsername = `jt-discovery-${suffix}`;
  const provisioningUsername = `jt-provision-${suffix}`;
  const discoveryPassword = randomBytes(32).toString("base64url");
  const provisioningPassword = randomBytes(32).toString("base64url");
  const preflightIssues = firmwarePreflight(input.routerOsVersion);
  const generated = input.onboardingMethod === "ROUTEROS_SCRIPT" ? generateRouterOnboardingScript({
    onboardingId,
    tenantSlug: admin.tenant!.slug,
    routerName: input.routerName,
    model: input.model,
    routerOsVersion: input.routerOsVersion,
    managementAddress: input.managementAddress,
    authorizedSourceCidr: input.authorizedSourceCidr,
    discoveryUsername,
    discoveryPassword,
    provisioningUsername,
    provisioningPassword,
  }) : null;
  const blocked = generated?.blocked ?? preflightIssues.some((issue) => issue.severity === "BLOCKER");
  const trustedCa = input.caPem ? encryptSecret(input.caPem, coreEnv().CREDENTIAL_ENCRYPTION_KEY) : null;
  const apiUsername = input.onboardingMethod === "ROUTEROS_SCRIPT" ? discoveryUsername : input.apiUsername!;
  const apiPassword = input.onboardingMethod === "ROUTEROS_SCRIPT" ? discoveryPassword : input.apiPassword!;
  const baseUrl = managementBaseUrl(input.managementAddress);

  const onboarding = await db.$transaction(async (transaction) => {
    const deviceRole = input.deviceRole;
    const defaultCaps = [...DEFAULT_CAPABILITIES_BY_ROLE[deviceRole]];
    const device = await transaction.networkDevice.create({
      data: {
        tenantId: admin.tenantId,
        siteId: site.id,
        connectorId: connector?.id,
        name: input.routerName,
        type: "ROUTER",
        deviceRole,
        vendor: "MIKROTIK",
        vendorType: "MIKROTIK",
        deviceCapabilities: defaultCaps,
        model: input.model,
        managementAddress: input.managementAddress,
        managementProtocol: input.managementMethod,
        firmwareVersion: input.routerOsVersion,
        capabilities: adapterCatalog[0].capabilities as unknown as Prisma.InputJsonValue,
        limitations: adapterCatalog[0].limitations as unknown as Prisma.InputJsonValue,
      },
    });
    const router = await transaction.router.create({
      data: {
        tenantId: admin.tenantId,
        siteId: site.id,
        deviceId: device.id,
        name: input.routerName,
        deviceRole,
        vendorType: "MIKROTIK",
        capabilities: defaultCaps,
        model: input.model,
        firmwareVersion: input.routerOsVersion,
        baseUrl,
        apiUsername,
        encryptedPassword: encryptSecret(apiPassword, coreEnv().CREDENTIAL_ENCRYPTION_KEY),
        encryptedCaPem: trustedCa,
        tlsFingerprint: input.tlsFingerprint || null,
        allowSelfSigned: Boolean(!trustedCa && input.tlsFingerprint),
      },
    });
    await transaction.routerCredential.create({
      data: { tenantId: admin.tenantId, routerId: router.id, purpose: "DISCOVERY", username: apiUsername, encryptedPassword: encryptSecret(apiPassword, coreEnv().CREDENTIAL_ENCRYPTION_KEY), encryptedCaPem: trustedCa, certificatePin: input.tlsFingerprint || null },
    });
    if (input.onboardingMethod === "ROUTEROS_SCRIPT") {
      await transaction.routerCredential.create({
        data: { tenantId: admin.tenantId, routerId: router.id, purpose: "PROVISIONING", username: provisioningUsername, encryptedPassword: encryptSecret(provisioningPassword, coreEnv().CREDENTIAL_ENCRYPTION_KEY), encryptedCaPem: trustedCa, certificatePin: input.tlsFingerprint || null },
      });
    } else if (input.authorizeProvisioning || (input.provisioningUsername && input.provisioningPassword)) {
      const dedicated = Boolean(input.provisioningUsername && input.provisioningPassword);
      await transaction.routerCredential.create({
        data: {
          tenantId: admin.tenantId,
          routerId: router.id,
          purpose: "PROVISIONING",
          username: dedicated ? input.provisioningUsername! : apiUsername,
          encryptedPassword: encryptSecret(dedicated ? input.provisioningPassword! : apiPassword, coreEnv().CREDENTIAL_ENCRYPTION_KEY),
          encryptedCaPem: trustedCa,
          certificatePin: input.tlsFingerprint || null,
        },
      });
    }
    return transaction.routerOnboarding.create({
      data: {
        id: onboardingId,
        tenantId: admin.tenantId,
        siteId: site.id,
        routerId: router.id,
        connectorId: connector?.id,
        createdById: admin.id,
        method: input.onboardingMethod,
        serviceIntent: input.intendedService,
        managementAddress: input.managementAddress,
        authorizedSourceCidr: input.authorizedSourceCidr,
        reportedRouterOs: input.routerOsVersion,
        minimumRouterOs: ROUTEROS_MINIMUM_SUPPORTED,
        securityBaseline: ROUTEROS_SECURITY_BASELINE,
        status: blocked ? "PREFLIGHT_BLOCKED" : generated ? "SCRIPT_READY" : "VERIFYING",
        preflight: (generated?.issues ?? preflightIssues) as unknown as Prisma.InputJsonValue,
        recoveryInstructions: generated?.recoveryInstructions ?? "Preserve the active WinBox session. Revert only the supplied service account and www-ssl changes if verification fails.",
        ...(generated ? { scripts: { create: { tenantId: admin.tenantId, version: 1, checksum: generated.checksum, encryptedScript: encryptSecret(generated.script, coreEnv().CREDENTIAL_ENCRYPTION_KEY), changePreview: generated.preview as unknown as Prisma.InputJsonValue } } } : {}),
      },
    });
  });
  await audit({ tenantId: admin.tenantId, adminId: admin.id, actorType: "ADMIN", action: "ROUTER_ONBOARDING_CREATED", resourceType: "RouterOnboarding", resourceId: onboarding.id, metadata: { siteId: site.id, method: input.onboardingMethod, blocked, credentialsLogged: false } });
  redirect(`/admin/router-onboarding/${onboarding.id}`);
}

export async function rotateMikrotikOnboardingCredentials(formData: FormData) {
  const admin = await requireAdmin(["SUPER_ADMIN", "NETWORK_ADMIN"]);
  const onboardingId = String(formData.get("onboardingId") ?? "");
  if (formData.get("confirmation") !== "ROTATE") redirect(`/admin/router-onboarding/${onboardingId}?error=${encodeURIComponent("Confirm that verification will pause until the replacement script is imported.")}`);

  const onboarding = await db.routerOnboarding.findFirst({
    where: { id: onboardingId, tenantId: admin.tenantId },
    include: {
      router: { include: { credentials: true } },
      scripts: { orderBy: { version: "desc" } },
    },
  });
  if (!onboarding) redirect("/admin/routers?error=Onboarding+record+not+found");
  if (onboarding.method !== "ROUTEROS_SCRIPT") redirect(`/admin/router-onboarding/${onboarding.id}?error=${encodeURIComponent("Credential rotation through a replacement script is available only for RouterOS script onboarding.")}`);

  const discoveryCredential = onboarding.router.credentials.find((credential) => credential.purpose === "DISCOVERY");
  const provisioningCredential = onboarding.router.credentials.find((credential) => credential.purpose === "PROVISIONING");
  if (!discoveryCredential || !provisioningCredential) redirect(`/admin/router-onboarding/${onboarding.id}?error=${encodeURIComponent("The dedicated discovery or provisioning credential record is missing.")}`);

  const discoveryPassword = randomBytes(32).toString("base64url");
  const provisioningPassword = randomBytes(32).toString("base64url");
  const generated = generateRouterOnboardingScript({
    onboardingId: onboarding.id,
    tenantSlug: admin.tenant.slug,
    routerName: onboarding.router.name,
    model: onboarding.router.model ?? undefined,
    routerOsVersion: onboarding.reportedRouterOs ?? onboarding.router.firmwareVersion ?? "",
    managementAddress: onboarding.managementAddress,
    authorizedSourceCidr: onboarding.authorizedSourceCidr,
    discoveryUsername: discoveryCredential.username,
    discoveryPassword,
    provisioningUsername: provisioningCredential.username,
    provisioningPassword,
  });
  if (generated.blocked) redirect(`/admin/router-onboarding/${onboarding.id}?error=${encodeURIComponent("The current RouterOS version no longer passes security preflight.")}`);

  const previousVersion = onboarding.scripts[0]?.version ?? 0;
  const nextVersion = previousVersion + 1;
  const rotatedAt = new Date();
  const encryptionKey = coreEnv().CREDENTIAL_ENCRYPTION_KEY;
  const purgedScriptCount = await db.$transaction(async (transaction) => {
    await transaction.router.update({
      where: { id: onboarding.routerId },
      data: {
        apiUsername: discoveryCredential.username,
        encryptedPassword: encryptSecret(discoveryPassword, encryptionKey),
        status: "PENDING",
        lastError: null,
      },
    });
    if (onboarding.router.deviceId) {
      await transaction.networkDevice.update({ where: { id: onboarding.router.deviceId }, data: { operatingState: "PENDING" } });
    }
    await transaction.routerCredential.update({
      where: { id: discoveryCredential.id },
      data: { encryptedPassword: encryptSecret(discoveryPassword, encryptionKey), active: true, rotatedAt },
    });
    await transaction.routerCredential.update({
      where: { id: provisioningCredential.id },
      data: { encryptedPassword: encryptSecret(provisioningPassword, encryptionKey), active: true, rotatedAt },
    });
    await transaction.routerOnboardingScript.create({
      data: {
        tenantId: admin.tenantId,
        onboardingId: onboarding.id,
        version: nextVersion,
        checksum: generated.checksum,
        encryptedScript: encryptSecret(generated.script, encryptionKey),
        changePreview: generated.preview as unknown as Prisma.InputJsonValue,
      },
    });
    const purged = await transaction.routerOnboardingScript.deleteMany({
      where: { onboardingId: onboarding.id, tenantId: admin.tenantId, version: { lt: nextVersion } },
    });
    await transaction.routerOnboarding.update({
      where: { id: onboarding.id },
      data: {
        status: "SCRIPT_READY",
        preflight: generated.issues as unknown as Prisma.InputJsonValue,
        recoveryInstructions: generated.recoveryInstructions,
        verifiedAt: null,
        lastError: null,
      },
    });
    return purged.count;
  });

  await audit({
    tenantId: admin.tenantId,
    adminId: admin.id,
    actorType: "ADMIN",
    action: "ROUTER_ONBOARDING_CREDENTIALS_ROTATED",
    resourceType: "RouterOnboarding",
    resourceId: onboarding.id,
    metadata: { previousVersion, version: nextVersion, purgedScriptCount, credentialsLogged: false },
  });
  redirect(`/admin/router-onboarding/${onboarding.id}?notice=${encodeURIComponent(`Credentials rotated. Download and import script version ${nextVersion}; all earlier script files are revoked.`)}`);
}

export async function saveRouterCaCertificate(formData: FormData) {
  const admin = await requireAdmin(["SUPER_ADMIN", "NETWORK_ADMIN"]);
  const routerId = String(formData.get("routerId") ?? "");
  const caPem = String(formData.get("caPem") ?? "").trim();
  if (!caPem.includes("-----BEGIN CERTIFICATE-----") || !caPem.includes("-----END CERTIFICATE-----")) redirect(`/admin/routers/${routerId}?error=Paste+a+valid+PEM+CA+certificate`);
  const router = await db.router.findFirst({ where: { id: routerId, tenantId: admin.tenantId } });
  if (!router) redirect("/admin/routers?error=Router+not+found");
  const encryptedCaPem = encryptSecret(caPem, coreEnv().CREDENTIAL_ENCRYPTION_KEY);
  await db.$transaction([
    db.router.update({ where: { id: router.id }, data: { encryptedCaPem, allowSelfSigned: false, tlsFingerprint: null } }),
    db.routerCredential.updateMany({ where: { routerId: router.id, tenantId: admin.tenantId }, data: { encryptedCaPem, certificatePin: null } }),
  ]);
  await audit({ tenantId: admin.tenantId, adminId: admin.id, actorType: "ADMIN", action: "ROUTER_CA_TRUST_UPDATED", resourceType: "Router", resourceId: router.id });
  revalidatePath(`/admin/routers/${router.id}`);
}

export async function saveRouterProvisioningCredential(formData: FormData) {
  const admin = await requireAdmin(["SUPER_ADMIN", "NETWORK_ADMIN"]);
  const routerId = String(formData.get("routerId") ?? "");
  const confirmation = String(formData.get("confirmation") ?? "").trim();
  const promoteDiscovery = formData.get("promoteDiscovery") === "on";
  const username = String(formData.get("provisioningUsername") ?? "").trim();
  const password = String(formData.get("provisioningPassword") ?? "");

  if (confirmation !== "PROVISION") {
    redirect(`/admin/routers/${routerId}?error=${encodeURIComponent("Type PROVISION to authorize RouterOS write/provisioning credentials.")}`);
  }

  const router = await db.router.findFirst({
    where: { id: routerId, tenantId: admin.tenantId },
    include: { credentials: true },
  });
  if (!router) redirect("/admin/routers?error=Router+not+found");

  const encryptionKey = coreEnv().CREDENTIAL_ENCRYPTION_KEY;
  let targetUsername: string;
  let targetEncryptedPassword: string;

  if (promoteDiscovery) {
    const discoveryCred = router.credentials.find((c) => c.purpose === "DISCOVERY" && c.active);
    const fallbackPass = discoveryCred?.encryptedPassword ?? router.encryptedPassword;
    if (!fallbackPass) {
      redirect(`/admin/routers/${routerId}?error=${encodeURIComponent("No existing discovery credential is available to promote.")}`);
    }
    targetUsername = discoveryCred?.username ?? router.apiUsername;
    targetEncryptedPassword = fallbackPass;
  } else {
    if (!username || password.length < 12) {
      redirect(`/admin/routers/${routerId}?error=${encodeURIComponent("Enter a provisioning API username and a password of at least 12 characters.")}`);
    }
    targetUsername = username;
    targetEncryptedPassword = encryptSecret(password, encryptionKey);
  }

  await db.routerCredential.upsert({
    where: { routerId_purpose: { routerId: router.id, purpose: "PROVISIONING" } },
    update: {
      username: targetUsername,
      encryptedPassword: targetEncryptedPassword,
      encryptedCaPem: router.encryptedCaPem,
      certificatePin: router.tlsFingerprint,
      active: true,
      rotatedAt: new Date(),
    },
    create: {
      tenantId: admin.tenantId,
      routerId: router.id,
      purpose: "PROVISIONING",
      username: targetUsername,
      encryptedPassword: targetEncryptedPassword,
      encryptedCaPem: router.encryptedCaPem,
      certificatePin: router.tlsFingerprint,
      active: true,
    },
  });

  await audit({
    tenantId: admin.tenantId,
    adminId: admin.id,
    actorType: "ADMIN",
    action: "ROUTER_PROVISIONING_CREDENTIAL_CONFIGURED",
    resourceType: "Router",
    resourceId: router.id,
    metadata: { username: targetUsername, promotedFromDiscovery: promoteDiscovery, credentialsLogged: false },
  });
  revalidatePath(`/admin/routers/${router.id}`);
  redirect(`/admin/routers/${router.id}`);
}

export async function testRouterConnection(formData: FormData) {
  const admin = await requireAdmin(["SUPER_ADMIN", "NETWORK_ADMIN"]);
  const routerId = String(formData.get("routerId") ?? "");
  const router = await db.router.findFirstOrThrow({ where: { id: routerId, tenantId: admin.tenantId } });
  try {
    const result = await new RouterOsClient(router).testConnection();
    const update = { status: "ONLINE" as const, identity: String(result.identity.name ?? router.identity ?? ""), firmwareVersion: String(result.resource.version ?? router.firmwareVersion ?? ""), model: String(result.resource["board-name"] ?? router.model ?? ""), serialNumber: String(result.routerboard["serial-number"] ?? result.resource["serial-number"] ?? router.serialNumber ?? ""), lastSeenAt: new Date(), lastError: null };
    await db.$transaction([
      db.router.update({ where: { id: router.id }, data: update }),
      ...(router.deviceId ? [db.networkDevice.update({ where: { id: router.deviceId }, data: { operatingState: "ONLINE", firmwareVersion: update.firmwareVersion, model: update.model, serialNumber: update.serialNumber, lastSeenAt: update.lastSeenAt } })] : []),
      db.routerOnboarding.updateMany({ where: { routerId: router.id, tenantId: admin.tenantId }, data: { status: "CONNECTED", verifiedAt: new Date(), lastError: null } }),
    ]);
    await syncRouter(router.id, admin.tenantId);
    await audit({ tenantId: admin.tenantId, adminId: admin.id, actorType: "ADMIN", action: "ROUTER_CONNECTION_TESTED", resourceType: "Router", resourceId: router.id, metadata: { success: true, tlsVerified: !router.allowSelfSigned } });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await db.$transaction([
      db.router.update({ where: { id: router.id }, data: { status: "OFFLINE", lastError: message.slice(0, 2000) } }),
      db.routerOnboarding.updateMany({ where: { routerId: router.id, tenantId: admin.tenantId }, data: { status: "FAILED", lastError: message.slice(0, 2000) } }),
    ]);
    redirect(`/admin/routers/${router.id}?error=${encodeURIComponent(connectionAdvice(message))}`);
  }
  revalidatePath(`/admin/routers/${router.id}`);
  revalidatePath("/admin/routers");
}

export async function discoverRouter(formData: FormData) {
  const admin = await requireAdmin(["SUPER_ADMIN", "NETWORK_ADMIN"]);
  const routerId = String(formData.get("routerId") ?? "");
  try {
    await syncRouter(routerId, admin.tenantId);
    await audit({ tenantId: admin.tenantId, adminId: admin.id, actorType: "ADMIN", action: "ROUTER_DISCOVERED", resourceType: "Router", resourceId: routerId });
  } catch (error) {
    redirect(`/admin/routers/${routerId}?error=${encodeURIComponent(error instanceof Error ? error.message : String(error))}`);
  }
  revalidatePath(`/admin/routers/${routerId}`);
  revalidatePath("/admin/access-points");
  revalidatePath("/admin/sites");
}

export async function rediscoverDeviceCapabilities(formData: FormData) {
  const admin = await requireAdmin(["SUPER_ADMIN", "NETWORK_ADMIN"]);
  const deviceId = String(formData.get("deviceId") ?? "");
  const requestedReturnTo = String(formData.get("returnTo") ?? "");
  const device = await db.networkDevice.findFirst({ where: { id: deviceId, tenantId: admin.tenantId }, include: { router: true } });
  if (!device?.router) redirect("/admin/routers?error=The+selected+device+does+not+have+a+RouterOS+adapter");
  const returnTo = requestedReturnTo === `/admin/network/devices/${device.id}/hotspot` ? requestedReturnTo : `/admin/network/devices/${device.id}/overview`;
  try {
    await syncRouter(device.router.id, admin.tenantId);
    await syncMonitoring(device.router.id, admin.tenantId);
    await syncRouter(device.router.id, admin.tenantId);
    await audit({ tenantId: admin.tenantId, adminId: admin.id, actorType: "ADMIN", action: "DEVICE_CAPABILITIES_REDISCOVERED", resourceType: "NetworkDevice", resourceId: device.id, metadata: { routerId: device.router.id, readOnly: true } });
  } catch (error) {
    redirect(`${returnTo}?error=${encodeURIComponent(error instanceof Error ? error.message : String(error))}`);
  }
  revalidatePath(`/admin/network/devices/${device.id}/overview`);
  revalidatePath(`/admin/network/devices/${device.id}/operational-activation`);
  revalidatePath(`/admin/network/devices/${device.id}/sector-monitor`);
  revalidatePath(`/admin/network/devices/${device.id}/hotspot`);
  revalidatePath("/admin/access-points");
  revalidatePath("/admin/routers");
  redirect(`${returnTo}?notice=${encodeURIComponent("Capabilities refreshed from RouterOS without changing router configuration.")}`);
}

export async function generateChangePlan(formData: FormData) {
  const admin = await requireAdmin(["SUPER_ADMIN", "NETWORK_ADMIN"]);
  const routerId = String(formData.get("routerId") ?? "");
  const router = await db.router.findFirst({ where: { id: routerId, tenantId: admin.tenantId }, include: { device: true } });
  if (!router) redirect("/admin/routers?error=Router+not+found");
  const snapshot = await db.routerSnapshot.findFirst({ where: { tenantId: admin.tenantId, routerId, kind: "FULL_DISCOVERY" }, orderBy: { collectedAt: "desc" } });
  if (!snapshot) redirect(`/admin/routers/${routerId}?error=${encodeURIComponent("Run configuration discovery before generating a plan.")}`);
  const trialSetting = await db.systemSetting.findUnique({ where: { tenantId_key: { tenantId: admin.tenantId, key: "trial.policy" } } });
  const rawPolicy = trialSetting?.value && typeof trialSetting.value === "object" && !Array.isArray(trialSetting.value) ? trialSetting.value as Record<string, unknown> : {};
  const selectionSetting = router.deviceId ? await db.systemSetting.findUnique({ where: { tenantId_key: { tenantId: admin.tenantId, key: `hotspot.coverage.${router.deviceId}` } } }) : null;
  const selectionValue = objectValue(selectionSetting?.value);
  const selectedNames = stringArray(selectionValue.interfaceNames);
  const changes = buildNetworkChangePlan(snapshot.data as Record<string, unknown>, new URL(coreEnv().APP_URL).hostname, { enabled: rawPolicy.enabled !== false, durationMinutes: Number(rawPolicy.durationMinutes ?? 20), repeatAfterDays: Number(rawPolicy.repeatAfterDays ?? 30) }, selectedNames.length ? { interfaceNames: selectedNames } : undefined);
  const plan = await createRouterChangePlan({ tenantId: admin.tenantId, routerId, title: "JayTech target architecture", summary: `${changes.length} proposed changes from the latest read-only discovery. No change has been applied.`, changes });
  await audit({ tenantId: admin.tenantId, adminId: admin.id, actorType: "ADMIN", action: "CHANGE_PLAN_GENERATED", resourceType: "RouterChangePlan", resourceId: plan.id, metadata: { routerId, changes: changes.length } });
  redirect(`/admin/change-plans/${plan.id}`);
}

export async function generateServiceProfileChangePlan(formData: FormData) {
  const admin = await requireAdmin(["SUPER_ADMIN", "NETWORK_ADMIN"]);
  const deviceId = String(formData.get("deviceId") ?? "");
  const device = await db.networkDevice.findFirst({ where: { id: deviceId, tenantId: admin.tenantId }, include: { router: true } });
  if (!device?.router) redirect("/admin/routers?error=RouterOS+device+not+found");

  try {
    await syncRouter(device.router.id, admin.tenantId);
  } catch (error) {
    redirect(`/admin/network/devices/${device.id}/bandwidth?error=${encodeURIComponent(`Read-only RouterOS preflight failed: ${error instanceof Error ? error.message : String(error)}`)}`);
  }

  const [snapshot, plans] = await Promise.all([
    db.routerSnapshot.findFirstOrThrow({ where: { tenantId: admin.tenantId, routerId: device.router.id, kind: "FULL_DISCOVERY" }, orderBy: { collectedAt: "desc" } }),
    db.plan.findMany({ where: { tenantId: admin.tenantId, serviceType: "HOTSPOT", active: true }, orderBy: { priceKobo: "asc" } }),
  ]);
  const snapshotData = snapshot.data as Record<string, unknown>;
  const profiles = Array.isArray(snapshotData.hotspotUserProfiles)
    ? snapshotData.hotspotUserProfiles.filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === "object")
    : [];
  const changes: ProposedChange[] = [];

  for (const servicePlan of plans) {
    const existing = profiles.find((profile) => String(profile.name ?? "") === servicePlan.routerProfileName);
    const desiredData = {
      name: servicePlan.routerProfileName,
      "rate-limit": `${routerRate(servicePlan.uploadKbps)}/${routerRate(servicePlan.downloadKbps)}`,
      "shared-users": String(servicePlan.simultaneousDevices),
    };
    const alreadyMatches = existing
      && routerRateKbps(String(existing["rate-limit"] ?? "").split("/")[0]) === servicePlan.uploadKbps
      && routerRateKbps(String(existing["rate-limit"] ?? "").split("/")[1]) === servicePlan.downloadKbps
      && Number(existing["shared-users"] ?? 1) === servicePlan.simultaneousDevices;
    if (alreadyMatches) continue;
    if (existing?.[".id"]) {
      changes.push({ resource: "ip/hotspot/user/profile", action: "update", currentData: existing, desiredData, command: { method: "PATCH", path: "ip/hotspot/user/profile", id: existing[".id"] }, destructive: false });
    } else {
      changes.push({ resource: "ip/hotspot/user/profile", action: "create", desiredData, command: { method: "PUT", path: "ip/hotspot/user/profile" }, rollback: { method: "DELETE", lookup: { name: servicePlan.routerProfileName } }, destructive: false });
    }
  }

  if (!changes.length) redirect(`/admin/network/devices/${device.id}/bandwidth?notice=${encodeURIComponent("Every active HotSpot plan already has a matching RouterOS profile.")}`);
  const changePlan = await createRouterChangePlan({ tenantId: admin.tenantId, routerId: device.router.id, title: `${device.name} service profiles`, summary: `${changes.length} RouterOS HotSpot profile change(s) required for automatic paid-voucher fulfillment. No change has been applied.`, changes });
  await audit({ tenantId: admin.tenantId, adminId: admin.id, actorType: "ADMIN", action: "SERVICE_PROFILE_CHANGE_PLAN_GENERATED", resourceType: "RouterChangePlan", resourceId: changePlan.id, metadata: { routerId: device.router.id, deviceId: device.id, changes: changes.length, readOnlyPreflight: true } });
  redirect(`/admin/change-plans/${changePlan.id}`);
}

export async function saveHotspotCoverageAndGeneratePlan(formData: FormData) {
  const admin = await requireAdmin(["SUPER_ADMIN", "NETWORK_ADMIN"]);
  const deviceId = String(formData.get("deviceId") ?? "");
  const requestedInterfaces = formData.getAll("wifiInterface").map(String).filter(Boolean);
  const device = await db.networkDevice.findFirst({ where: { id: deviceId, tenantId: admin.tenantId }, include: { router: true } });
  if (!device?.router) redirect("/admin/routers?error=RouterOS+device+not+found");
  try {
    await syncRouter(device.router.id, admin.tenantId);
  } catch (error) {
    redirect(`/admin/network/devices/${device.id}/hotspot?error=${encodeURIComponent(`Read-only RouterOS preflight failed: ${error instanceof Error ? error.message : String(error)}`)}`);
  }
  const snapshot = await db.routerSnapshot.findFirstOrThrow({ where: { tenantId: admin.tenantId, routerId: device.router.id, kind: "FULL_DISCOVERY" }, orderBy: { collectedAt: "desc" } });
  const snapshotData = snapshot.data as Record<string, unknown>;
  const topology = discoverHotspotTopology(snapshotData);
  if (topology.errors.length) redirect(`/admin/network/devices/${device.id}/hotspot?error=${encodeURIComponent(topology.errors.map((item) => `${item.resource}: ${item.error}`).join(" | "))}`);
  const coverage = analyzeHotspotCoverage(topology, requestedInterfaces);
  if (!coverage.valid) redirect(`/admin/network/devices/${device.id}/hotspot?error=${encodeURIComponent(coverage.errors.join(" "))}`);
  const selectedAt = new Date();
  await db.systemSetting.upsert({
    where: { tenantId_key: { tenantId: admin.tenantId, key: `hotspot.coverage.${device.id}` } },
    update: { value: { interfaceNames: coverage.selected.map((item) => item.name), targetBridge: coverage.targetBridge, requiresSeparation: coverage.requiresSeparation, selectedAt: selectedAt.toISOString(), selectedById: admin.id } },
    create: { tenantId: admin.tenantId, key: `hotspot.coverage.${device.id}`, value: { interfaceNames: coverage.selected.map((item) => item.name), targetBridge: coverage.targetBridge, requiresSeparation: coverage.requiresSeparation, selectedAt: selectedAt.toISOString(), selectedById: admin.id } },
  });
  const trialSetting = await db.systemSetting.findUnique({ where: { tenantId_key: { tenantId: admin.tenantId, key: "trial.policy" } } });
  const rawPolicy = objectValue(trialSetting?.value);
  const changes = buildNetworkChangePlan(snapshotData, new URL(coreEnv().APP_URL).hostname, { enabled: rawPolicy.enabled !== false, durationMinutes: Number(rawPolicy.durationMinutes ?? 20), repeatAfterDays: Number(rawPolicy.repeatAfterDays ?? 30) }, { interfaceNames: coverage.selected.map((item) => item.name) });
  const summary = coverage.requiresSeparation
    ? `SSID coverage selection saved. The selected subset shares ${coverage.targetBridge}; the plan is blocked until a dedicated bridge/VLAN design is reviewed. No change has been applied.`
    : `${coverage.selected.length} customer SSID(s) selected on ${coverage.targetBridge}. Existing addressing, DHCP, NAT and isolation are reused where discovered. No change has been applied.`;
  const plan = await createRouterChangePlan({ tenantId: admin.tenantId, routerId: device.router.id, title: `${device.name} HotSpot activation`, summary, changes });
  await audit({ tenantId: admin.tenantId, adminId: admin.id, actorType: "ADMIN", action: "HOTSPOT_COVERAGE_SELECTED", resourceType: "NetworkDevice", resourceId: device.id, metadata: { interfaceNames: coverage.selected.map((item) => item.name), targetBridge: coverage.targetBridge, requiresSeparation: coverage.requiresSeparation, planId: plan.id, readOnlyPreflight: true } });
  revalidatePath(`/admin/network/devices/${device.id}/hotspot`);
  redirect(`/admin/change-plans/${plan.id}`);
}

export async function approveAndApplyChangePlan(formData: FormData) {
  const admin = await requireAdmin(["SUPER_ADMIN", "NETWORK_ADMIN"]);
  const changePlanId = String(formData.get("changePlanId") ?? "");
  const confirmation = String(formData.get("confirmation") ?? "");
  const alternateAccess = String(formData.get("alternateAccess") ?? "").trim();
  if (confirmation !== "APPROVE" || !alternateAccess) redirect(`/admin/change-plans/${changePlanId}?error=${encodeURIComponent("Type APPROVE and document the verified alternate management path.")}`);
  const plan = await db.routerChangePlan.findFirst({ where: { id: changePlanId, tenantId: admin.tenantId, status: "DRAFT" }, include: { items: true } });
  if (!plan) redirect("/admin/change-plans?error=Change+plan+not+found+or+already+processed");
  const blocker = plan.items.find((item) => objectValue(item.command).method === "MANUAL_BLOCKER");
  if (blocker) redirect(`/admin/change-plans/${changePlanId}?error=${encodeURIComponent(`This plan cannot be applied until the blocker '${blocker.resource}' is resolved and a fresh read-only plan is generated.`)}`);
  const result = await db.routerChangePlan.updateMany({ where: { id: changePlanId, tenantId: admin.tenantId, status: "DRAFT" }, data: { status: "APPROVED", approvedById: admin.id, approvedAt: new Date(), alternateAccess } });
  if (!result.count) redirect("/admin/change-plans?error=Change+plan+not+found+or+already+processed");
  await enqueueJob({ tenantId: admin.tenantId, type: JobType.APPLY_CHANGE_PLAN, payload: { changePlanId }, uniqueKey: `change-plan:${changePlanId}` });
  await audit({ tenantId: admin.tenantId, adminId: admin.id, actorType: "ADMIN", action: "CHANGE_PLAN_APPROVED", resourceType: "RouterChangePlan", resourceId: changePlanId, metadata: { alternateAccess } });
  revalidatePath(`/admin/change-plans/${changePlanId}`);
}

export async function queueRouterBackup(formData: FormData) {
  const admin = await requireAdmin(["SUPER_ADMIN", "NETWORK_ADMIN"]);
  const routerId = String(formData.get("routerId") ?? "");
  const router = await db.router.findFirst({ where: { id: routerId, tenantId: admin.tenantId }, select: { id: true, device: { select: { connectorId: true } } } });
  if (!router) redirect("/admin/routers?error=Router+not+found");
  await enqueueJob({ tenantId: admin.tenantId, connectorId: router.device?.connectorId ?? undefined, type: JobType.BACKUP_ROUTER, payload: { routerId } });
  await audit({ tenantId: admin.tenantId, adminId: admin.id, actorType: "ADMIN", action: "ROUTER_BACKUP_QUEUED", resourceType: "Router", resourceId: routerId });
  revalidatePath(`/admin/routers/${routerId}`);
}

export async function refreshSectorMonitoring(formData: FormData) {
  const admin = await requireAdmin(["SUPER_ADMIN", "NETWORK_ADMIN"]);
  const deviceId = String(formData.get("deviceId") ?? "");
  const device = await db.networkDevice.findFirst({ where: { id: deviceId, tenantId: admin.tenantId }, include: { router: true } });
  if (!device?.router) redirect("/admin/routers?error=Router+device+not+found");
  try {
    if (device.connectorId) {
      await enqueueJob({ tenantId: admin.tenantId, connectorId: device.connectorId, type: JobType.SYNC_MONITORING, payload: { routerId: device.router.id }, uniqueKey: `monitor-manual:${device.router.id}:${randomUUID()}` });
    } else {
      await syncMonitoring(device.router.id, admin.tenantId);
    }
    await audit({ tenantId: admin.tenantId, adminId: admin.id, actorType: "ADMIN", action: "SECTOR_MONITOR_REFRESHED", resourceType: "NetworkDevice", resourceId: device.id, metadata: { connectorQueued: Boolean(device.connectorId) } });
  } catch (error) {
    redirect(`/admin/network/devices/${device.id}/sector-monitor?error=${encodeURIComponent(error instanceof Error ? error.message : String(error))}`);
  }
  revalidatePath(`/admin/network/devices/${device.id}/sector-monitor`);
  revalidatePath(`/admin/network/rf-coverage`);
}

export async function saveSectorInstallation(formData: FormData) {
  const admin = await requireAdmin(["SUPER_ADMIN", "NETWORK_ADMIN"]);
  const deviceId = String(formData.get("deviceId") ?? "");
  const device = await db.networkDevice.findFirst({ where: { id: deviceId, tenantId: admin.tenantId }, select: { id: true } });
  if (!device) redirect("/admin/routers?error=Device+not+found");
  const installationHeightM = optionalFiniteNumber(formData.get("installationHeightM"), 0, 500);
  const sectorAzimuth = optionalFiniteNumber(formData.get("sectorAzimuth"), 0, 359.9);
  const value = {
    coordinates: String(formData.get("coordinates") ?? "").trim().slice(0, 120) || null,
    installationHeightM,
    mountingDirection: String(formData.get("mountingDirection") ?? "").trim().slice(0, 120) || null,
    sectorAzimuth,
    intendedCoverageArea: String(formData.get("intendedCoverageArea") ?? "").trim().slice(0, 500) || null,
    notes: String(formData.get("notes") ?? "").trim().slice(0, 2000) || null,
  };
  await db.systemSetting.upsert({ where: { tenantId_key: { tenantId: admin.tenantId, key: `sector.installation.${device.id}` } }, update: { value }, create: { tenantId: admin.tenantId, key: `sector.installation.${device.id}`, value } });
  await audit({ tenantId: admin.tenantId, adminId: admin.id, actorType: "ADMIN", action: "SECTOR_INSTALLATION_UPDATED", resourceType: "NetworkDevice", resourceId: device.id, metadata: value });
  revalidatePath(`/admin/network/devices/${device.id}/sector-monitor`);
}

export async function disconnectWirelessClient(formData: FormData) {
  const admin = await requireAdmin(["SUPER_ADMIN", "NETWORK_ADMIN"]);
  const deviceId = String(formData.get("deviceId") ?? "");
  const clientId = String(formData.get("clientId") ?? "");
  const macAddress = String(formData.get("macAddress") ?? "");
  if (formData.get("confirmed") !== "on") redirect(`/admin/network/devices/${deviceId}/sector-monitor?error=Confirm+the+client+disconnect+before+continuing`);
  const device = await db.networkDevice.findFirst({ where: { id: deviceId, tenantId: admin.tenantId }, include: { router: true } });
  if (!device?.router || !clientId) redirect("/admin/routers?error=Router+or+wireless+client+not+found");
  const client = new RouterOsClient(await routerWithCredential(device.router.id, admin.tenantId, "PROVISIONING"));
  await client.request(`interface/wifi/registration-table/${encodeURIComponent(clientId)}`, { method: "DELETE" });
  await audit({ tenantId: admin.tenantId, adminId: admin.id, actorType: "ADMIN", action: "WIRELESS_CLIENT_DISCONNECTED", resourceType: "NetworkDevice", resourceId: device.id, metadata: { macAddress } });
  revalidatePath(`/admin/network/devices/${device.id}/sector-monitor`);
}

function managementBaseUrl(address: string) {
  return `https://${address.includes(":") && !address.startsWith("[") ? `[${address}]` : address}`;
}

function connectionAdvice(message: string) {
  if (/certificate|self.signed|unable to verify|fingerprint/i.test(message)) return `${message}. Import the RouterOS CA certificate into JayTech; TLS verification is not disabled.`;
  if (/timeout/i.test(message)) return `${message}. Confirm the connector can reach TCP 443 and that www-ssl allows the connector CIDR.`;
  if (/401|403|denied|permission/i.test(message)) return `${message}. Verify the dedicated discovery account has read, api and rest-api policies.`;
  return message;
}

async function createRouterChangePlan(input: { tenantId: string; routerId: string; title: string; summary: string; changes: ProposedChange[] }) {
  return db.routerChangePlan.create({
    data: {
      tenantId: input.tenantId,
      routerId: input.routerId,
      title: input.title,
      summary: input.summary,
      riskLevel: input.changes.some((item) => item.destructive) ? "HIGH" : "MEDIUM",
      items: { create: input.changes.map((item, position) => ({ tenantId: input.tenantId, position, resource: item.resource, action: item.action, currentData: item.currentData as Prisma.InputJsonValue | undefined, desiredData: item.desiredData as Prisma.InputJsonValue, command: item.command as Prisma.InputJsonValue, rollback: item.rollback as Prisma.InputJsonValue | undefined, destructive: item.destructive })) },
    },
  });
}

function objectValue(value: unknown): Record<string, unknown> { return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {}; }
function stringArray(value: unknown) { return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : []; }

function optionalFiniteNumber(value: FormDataEntryValue | null, minimum: number, maximum: number) {
  const text = String(value ?? "").trim();
  if (!text) return null;
  const number = Number(text);
  return Number.isFinite(number) && number >= minimum && number <= maximum ? number : null;
}

function routerRate(kbps: number) {
  return kbps % 1000 === 0 ? `${kbps / 1000}M` : `${kbps}k`;
}

function routerRateKbps(value: string | undefined) {
  const match = value?.trim().match(/^(\d+(?:\.\d+)?)([kKmMgG]?)$/);
  if (!match) return Number.NaN;
  const unit = match[2].toLowerCase();
  return Number(match[1]) * (unit === "g" ? 1_000_000 : unit === "m" ? 1_000 : unit === "k" ? 1 : 0.001);
}
