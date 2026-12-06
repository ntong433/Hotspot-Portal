"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import sharp from "sharp";
import { Prisma } from "@/generated/prisma/client";
import { audit } from "@/lib/audit";
import { requireAdmin } from "@/lib/auth";
import { generateRouterOsPortalFiles, portalConfigSchema, portalFilesChecksum, validateRouterOsPortalFiles, type RouterOsPortalFiles } from "@/lib/captive-portal/templates";
import { coreEnv } from "@/lib/env";
import { db } from "@/lib/db";
import { routerWithCredential } from "@/lib/router-credentials";
import { RouterOsClient } from "@/lib/routeros";

export async function saveCaptivePortalTemplate(formData: FormData) {
  const admin = await requireAdmin(["SUPER_ADMIN", "NETWORK_ADMIN"]);
  const deviceId = String(formData.get("deviceId") ?? "");
  const templateId = String(formData.get("templateId") ?? "");
  const device = await db.networkDevice.findFirst({ where: { id: deviceId, tenantId: admin.tenantId }, include: { router: true } });
  if (!device?.router) redirect("/admin/routers?error=The+selected+device+does+not+support+RouterOS+portal+templates");
  const existing = templateId ? await db.captivePortalTemplate.findFirst({ where: { id: templateId, tenantId: admin.tenantId, deviceId } }) : null;
  const previousConfig = objectValue(existing?.config);
  let logoDataUrl: string;
  let backgroundDataUrl: string;
  try {
    [logoDataUrl, backgroundDataUrl] = await Promise.all([
      imageDataUrl(formData.get("logo"), String(previousConfig.logoDataUrl ?? ""), 1_000_000, "logo"),
      imageDataUrl(formData.get("background"), String(previousConfig.backgroundDataUrl ?? ""), 2_000_000, "background"),
    ]);
  } catch (error) {
    redirect(`/admin/network/devices/${deviceId}/captive-portal?error=${encodeURIComponent(error instanceof Error ? error.message : "Invalid image")}`);
  }
  const parsed = portalConfigSchema.safeParse({
    templateName: formData.get("templateName"), ispName: formData.get("ispName"), primaryColor: formData.get("primaryColor"), secondaryColor: formData.get("secondaryColor"), welcomeHeading: formData.get("welcomeHeading"), welcomeText: formData.get("welcomeText"), supportPhone: formData.get("supportPhone"), supportEmail: formData.get("supportEmail"), termsUrl: formData.get("termsUrl"), privacyUrl: formData.get("privacyUrl"), trialEnabled: formData.get("trialEnabled") === "on",
    logoDataUrl,
    backgroundDataUrl,
  });
  if (!parsed.success) redirect(`/admin/network/devices/${deviceId}/captive-portal?error=${encodeURIComponent(parsed.error.issues[0]?.message ?? "Invalid portal configuration")}`);
  const config = parsed.data;
  // The router-hosted page is static after deployment; include only packages
  // that are explicitly published and currently provisionable for customers.
  const plans = await db.plan.findMany({
    where: { tenantId: admin.tenantId, serviceType: "HOTSPOT", active: true, isPublished: true },
    orderBy: [{ priceKobo: "asc" }, { name: "asc" }],
    select: { id: true, name: true, priceKobo: true, durationValue: true, durationUnit: true, validityDays: true, downloadKbps: true, uploadKbps: true, dataBytes: true, simultaneousDevices: true },
  });
  const portalPlans = plans.map((plan) => ({ ...plan, dataBytes: Number(plan.dataBytes) }));
  const files = generateRouterOsPortalFiles(config, coreEnv().APP_URL, portalPlans, { routerId: device.router.id });
  const validation = validateRouterOsPortalFiles(files);
  const oversizedFiles = oversizedPortalFiles(files);
  if (oversizedFiles.length) {
    redirect(`/admin/network/devices/${deviceId}/captive-portal?error=${encodeURIComponent(`Portal files exceed the RouterOS 60 KiB safe limit: ${oversizedFiles.join(", ")}. Use the automatic image optimization or choose smaller images.`)}`);
  }
  const checksum = portalFilesChecksum(files);
  const result = await db.$transaction(async (transaction) => {
    const template = existing ? await transaction.captivePortalTemplate.update({ where: { id: existing.id }, data: { name: config.templateName, config: config as Prisma.InputJsonValue } }) : await transaction.captivePortalTemplate.create({ data: { tenantId: admin.tenantId, deviceId, name: config.templateName, config: config as Prisma.InputJsonValue, createdById: admin.id } });
    const latest = await transaction.captivePortalTemplateVersion.findFirst({ where: { templateId: template.id }, orderBy: { version: "desc" } });
    const version = await transaction.captivePortalTemplateVersion.create({ data: { tenantId: admin.tenantId, templateId: template.id, version: (latest?.version ?? 0) + 1, status: validation.valid ? "VALIDATED" : "DRAFT", config: config as Prisma.InputJsonValue, files: files as unknown as Prisma.InputJsonValue, checksum, validation: validation as unknown as Prisma.InputJsonValue, createdById: admin.id } });
    return { template, version };
  });
  await audit({ tenantId: admin.tenantId, adminId: admin.id, actorType: "ADMIN", action: "CAPTIVE_PORTAL_TEMPLATE_SAVED", resourceType: "CaptivePortalTemplateVersion", resourceId: result.version.id, metadata: { deviceId, templateId: result.template.id, version: result.version.version, valid: validation.valid, checksum } });
  revalidatePath(`/admin/network/devices/${deviceId}/captive-portal`);
  redirect(`/admin/network/devices/${deviceId}/captive-portal?templateId=${result.template.id}&notice=${encodeURIComponent(`Draft version ${result.version.version} saved and RouterOS variables validated.`)}`);
}

export async function deployCaptivePortalTemplate(formData: FormData) {
  const admin = await requireAdmin(["SUPER_ADMIN", "NETWORK_ADMIN"]);
  const deviceId = String(formData.get("deviceId") ?? "");
  const versionId = String(formData.get("versionId") ?? "");
  if (formData.get("confirmation") !== "DEPLOY") redirect(`/admin/network/devices/${deviceId}/captive-portal?error=${encodeURIComponent("Type DEPLOY to confirm backup, upload, verification and profile activation.")}`);
  const version = await db.captivePortalTemplateVersion.findFirst({ where: { id: versionId, tenantId: admin.tenantId, template: { deviceId } }, include: { template: { include: { device: { include: { router: { include: { snapshots: { where: { kind: "FULL_DISCOVERY" }, orderBy: { collectedAt: "desc" }, take: 1 } } } } } } } } });
  if (!version?.template.device?.router) redirect(`/admin/network/devices/${deviceId}/captive-portal?error=Template+or+RouterOS+device+not+found`);
  const validation = validateRouterOsPortalFiles(version.files as unknown as RouterOsPortalFiles);
  if (!validation.valid) redirect(`/admin/network/devices/${deviceId}/captive-portal?error=${encodeURIComponent(`Template validation failed: ${validation.missing.join(", ")}`)}`);
  const snapshot = objectValue(version.template.device.router.snapshots[0]?.data);
  const servers = records(snapshot.hotspotServers).filter(enabled);
  const profiles = records(snapshot.hotspotProfiles);
  const server = servers.find((item) => !version.template.hotspotServerName || item.name === version.template.hotspotServerName) ?? servers[0];
  if (!server) redirect(`/admin/network/devices/${deviceId}/captive-portal?error=${encodeURIComponent("Configure and rediscover a RouterOS HotSpot server before deploying this template.")}`);
  const profile = profiles.find((item) => item.name === server.profile);
  if (!profile?.[".id"]) redirect(`/admin/network/devices/${deviceId}/captive-portal?error=${encodeURIComponent("The active HotSpot server profile could not be resolved from discovery.")}`);
  const savedConfig = portalConfigSchema.safeParse(version.config);
  const trialGatedCheckout = savedConfig.success
    && savedConfig.data.trialEnabled
    && String(profile["login-by"] ?? "").split(",").map((item) => item.trim()).includes("trial")
    && String(profile["trial-uptime-limit"] ?? "0s") !== "0s";
  const router = version.template.device.router;
  const provisioningRouter = await routerWithCredential(router.id, admin.tenantId, "PROVISIONING");
  const client = new RouterOsClient(provisioningRouter);
  const backupName = `jaytech-before-portal-v${version.version}-${Date.now()}`;
  const directoryBase = `jaytech-portal-${version.template.id.slice(-8)}-v${version.version}`;
  const files = version.files as unknown as RouterOsPortalFiles;
  const oversizedFiles = oversizedPortalFiles(files);
  if (oversizedFiles.length) {
    redirect(`/admin/network/devices/${deviceId}/captive-portal?templateId=${version.templateId}&error=${encodeURIComponent(`Portal files exceed the RouterOS 60 KiB safe limit: ${oversizedFiles.join(", ")}. Save a new version with the automatic image optimization or choose smaller images.`)}`);
  }
  try {
    const publicOrigin = coreEnv().APP_URL;
    const publicHost = new URL(publicOrigin).hostname.toLowerCase();
    await verifyCustomerPortalReachability(publicOrigin, router.id);
    const [usersResponse, groupsResponse, servicesResponse, walledGardenResponse] = await Promise.all([client.request("user"), client.request("user/group"), client.request("ip/service"), client.request("ip/hotspot/walled-garden")]);
    const currentUser = records(usersResponse).find((item) => item.name === provisioningRouter.apiUsername);
    const currentGroup = records(groupsResponse).find((item) => item.name === currentUser?.group);
    const policies = new Set(String(currentGroup?.policy ?? "").split(",").map((item) => item.trim()).filter((item) => item && !item.startsWith("!")));
    const missingPolicies = ["read", "write", "policy", "test", "sensitive", "api", "rest-api"].filter((item) => !policies.has(item));
    if (missingPolicies.length) throw new Error(`The dedicated provisioning group is missing RouterOS ${missingPolicies.join(", ")} required for the mandatory binary backup.`);
    const ftpService = records(servicesResponse).find((item) => item.name === "ftp");
    if (ftpService && enabled(ftpService)) throw new Error("RouterOS FTP service is enabled. Disable the unused FTP login service before portal deployment; portal files are transferred through authenticated HTTPS REST.");
    await client.createBackup(backupName);
    const requiredHosts = [publicHost, "checkout.paystack.com", "js.paystack.co", "api.paystack.co", "paystack.com"];
    for (const host of requiredHosts) {
      const existingRule = records(walledGardenResponse).find((item) => String(item["dst-host"] ?? "").toLowerCase() === host && String(item.action ?? "allow") === "allow");
      if (!existingRule) {
        await client.request("ip/hotspot/walled-garden", { method: "PUT", body: { "dst-host": host, action: "allow", comment: host === publicHost ? "JayTech customer portal - exact host" : "JayTech Paystack checkout - exact host" } });
      } else if (!enabled(existingRule)) {
        await client.request(`ip/hotspot/walled-garden/${encodeURIComponent(String(existingRule[".id"]))}`, { method: "PATCH", body: { disabled: "false" } });
      }
    }
    const verifiedRules = records(await client.request("ip/hotspot/walled-garden"));
    const missingHosts = requiredHosts.filter((host) => !verifiedRules.some((item) => String(item["dst-host"] ?? "").toLowerCase() === host && String(item.action ?? "allow") === "allow" && enabled(item)));
    if (missingHosts.length) throw new Error(`RouterOS did not retain required walled-garden hosts: ${missingHosts.join(", ")}`);
    const inactiveRules = verifiedRules.filter((item) => requiredHosts.includes(String(item["dst-host"] ?? "").toLowerCase()) && /inactivated|not allowed by device-mode/i.test(String(item[".about"] ?? "")));
    if (inactiveRules.length && !trialGatedCheckout) throw new Error("RouterOS retained the walled-garden rules but device-mode proxy=false keeps them inactive. Enable proxy=yes with physical confirmation, or enable a verified HotSpot trial-first checkout workflow, before deployment.");
    const existingFiles = await client.listFiles();
    const directory = existingFiles.some((item) => item.name === "flash" && item.type === "directory") ? `flash/${directoryBase}` : directoryBase;
    await client.ensureDirectory(directory);
    for (const [name, contents] of Object.entries(files)) await client.writeTextFile(`${directory}/${name}`, contents);
    const md5Helper = await client.readTextFile("hotspot/md5.js");
    if (!md5Helper.includes("function hexMD5")) throw new Error("The standard RouterOS hotspot/md5.js CHAP helper is missing or invalid");
    await client.writeTextFile(`${directory}/md5.js`, md5Helper);
    for (const [name, contents] of Object.entries(files)) {
      const verified = await client.readTextFile(`${directory}/${name}`);
      if (verified !== contents) throw new Error(`RouterOS file verification failed for ${name}`);
    }
    if (await client.readTextFile(`${directory}/md5.js`) !== md5Helper) throw new Error("RouterOS file verification failed for md5.js");
    await client.request(`ip/hotspot/profile/${encodeURIComponent(String(profile[".id"]))}`, { method: "PATCH", body: { "html-directory": directory } });
    const deployment = { directory, previousHtmlDirectory: String(profile["html-directory"] ?? "hotspot"), profileId: String(profile[".id"]), profileName: String(profile.name), serverName: String(server.name), backupName, walledGardenHost: publicHost, walledGardenHosts: requiredHosts, inactiveWalledGardenHosts: inactiveRules.map((item) => String(item["dst-host"] ?? "")).filter(Boolean), accessMode: inactiveRules.length ? "TRIAL_GATED" : "WALLED_GARDEN", verifiedFiles: [...Object.keys(files), "md5.js"], deployedAt: new Date().toISOString() };
    await db.$transaction([
      db.captivePortalTemplateVersion.updateMany({ where: { templateId: version.templateId, status: "DEPLOYED" }, data: { status: "SUPERSEDED" } }),
      db.captivePortalTemplateVersion.update({ where: { id: version.id }, data: { status: "DEPLOYED", deployedAt: new Date(), deployment } }),
      db.captivePortalTemplate.update({ where: { id: version.templateId }, data: { activeVersionNumber: version.version, hotspotServerName: String(server.name) } }),
    ]);
    await audit({ tenantId: admin.tenantId, adminId: admin.id, actorType: "ADMIN", action: "CAPTIVE_PORTAL_DEPLOYED", resourceType: "CaptivePortalTemplateVersion", resourceId: version.id, metadata: { deviceId, directory, profileName: profile.name, backupName, filesVerified: true, accessMode: inactiveRules.length ? "TRIAL_GATED" : "WALLED_GARDEN" } });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await db.captivePortalTemplateVersion.update({ where: { id: version.id }, data: { status: "FAILED", deployment: { error: message.slice(0, 1000), failedAt: new Date().toISOString(), backupName } } });
    const advice = /not enough permissions/i.test(message) ? `${message}. RouterOS denied the binary-backup command after live permission preflight; verify the provisioning group membership and RouterOS audit log.` : message;
    redirect(`/admin/network/devices/${deviceId}/captive-portal?templateId=${version.templateId}&error=${encodeURIComponent(advice)}`);
  }
  revalidatePath(`/admin/network/devices/${deviceId}/captive-portal`);
  redirect(`/admin/network/devices/${deviceId}/captive-portal?templateId=${version.templateId}&notice=${encodeURIComponent(`Version ${version.version} uploaded, read back and activated after backup.`)}`);
}

export async function rollbackCaptivePortalTemplate(formData: FormData) {
  const admin = await requireAdmin(["SUPER_ADMIN", "NETWORK_ADMIN"]);
  const deviceId = String(formData.get("deviceId") ?? "");
  const versionId = String(formData.get("versionId") ?? "");
  if (formData.get("confirmation") !== "ROLLBACK") redirect(`/admin/network/devices/${deviceId}/captive-portal?error=Type+ROLLBACK+to+confirm`);
  const version = await db.captivePortalTemplateVersion.findFirst({ where: { id: versionId, tenantId: admin.tenantId, template: { deviceId } }, include: { template: { include: { device: { include: { router: true } } } } } });
  const deployment = objectValue(version?.deployment);
  if (!version?.template.device?.router || !deployment.directory || !deployment.profileId) redirect(`/admin/network/devices/${deviceId}/captive-portal?error=The+selected+version+has+no+verified+deployment+target`);
  const client = new RouterOsClient(await routerWithCredential(version.template.device.router.id, admin.tenantId, "PROVISIONING"));
  await client.createBackup(`jaytech-before-portal-rollback-${Date.now()}`);
  await client.request(`ip/hotspot/profile/${encodeURIComponent(String(deployment.profileId))}`, { method: "PATCH", body: { "html-directory": String(deployment.directory) } });
  await db.$transaction([
    db.captivePortalTemplateVersion.updateMany({ where: { templateId: version.templateId, status: "DEPLOYED" }, data: { status: "SUPERSEDED" } }),
    db.captivePortalTemplateVersion.update({ where: { id: version.id }, data: { status: "DEPLOYED", deployedAt: new Date() } }),
    db.captivePortalTemplate.update({ where: { id: version.templateId }, data: { activeVersionNumber: version.version } }),
  ]);
  await audit({ tenantId: admin.tenantId, adminId: admin.id, actorType: "ADMIN", action: "CAPTIVE_PORTAL_ROLLED_BACK", resourceType: "CaptivePortalTemplateVersion", resourceId: version.id, metadata: { deviceId, directory: deployment.directory } });
  revalidatePath(`/admin/network/devices/${deviceId}/captive-portal`);
}

async function imageDataUrl(value: FormDataEntryValue | null, previous: string, maximumBytes: number, kind: "logo" | "background") {
  let source: Buffer | null = null;
  if (value instanceof File && value.size > 0) {
    if (value.size > maximumBytes) throw new Error(`Image exceeds ${Math.round(maximumBytes / 1_000_000)} MB`);
    if (!new Set(["image/png", "image/jpeg", "image/webp", "image/gif"]).has(value.type)) throw new Error("Only PNG, JPEG, WebP or GIF images are accepted");
    source = Buffer.from(await value.arrayBuffer());
  } else if (previous) {
    const match = previous.match(/^data:image\/(?:png|jpeg|webp|gif);base64,([a-z0-9+/=]+)$/i);
    if (!match) throw new Error(`The saved ${kind} is invalid. Select a replacement image.`);
    source = Buffer.from(match[1], "base64");
  }
  if (!source) return "";
  return optimizePortalImage(source, kind);
}

async function optimizePortalImage(source: Buffer, kind: "logo" | "background") {
  const targetBytes = kind === "logo" ? 8 * 1024 : 24 * 1024;
  const maxWidth = kind === "logo" ? 240 : 720;
  const maxHeight = kind === "logo" ? 120 : 405;
  let smallest: Buffer | null = null;
  try {
    for (const scale of [1, 0.82, 0.66, 0.5, 0.38]) {
      for (const quality of [68, 52, 40, 30]) {
        const pipeline = sharp(source, { animated: false })
          .rotate()
          .resize({ width: Math.max(80, Math.round(maxWidth * scale)), height: Math.max(40, Math.round(maxHeight * scale)), fit: "inside", withoutEnlargement: true })
          .flatten({ background: kind === "logo" ? "#ffffff" : "#071b33" })
          .jpeg({ quality, progressive: true, mozjpeg: true });
        const output = await pipeline.toBuffer();
        if (!smallest || output.length < smallest.length) smallest = output;
        if (output.length <= targetBytes) return `data:image/jpeg;base64,${output.toString("base64")}`;
      }
    }
  } catch {
    throw new Error(`The ${kind} could not be processed. Select a valid PNG, JPEG, WebP or GIF image.`);
  }
  if (!smallest) throw new Error(`The ${kind} could not be optimized.`);
  return `data:image/jpeg;base64,${smallest.toString("base64")}`;
}
function oversizedPortalFiles(files: RouterOsPortalFiles) {
  return Object.entries(files)
    .filter(([, contents]) => Buffer.byteLength(contents, "utf8") >= 60 * 1024)
    .map(([name, contents]) => `${name} (${Math.ceil(Buffer.byteLength(contents, "utf8") / 1024)} KiB)`);
}
async function verifyCustomerPortalReachability(origin: string, routerId: string) {
  try {
    const [readyResponse, plansResponse] = await Promise.all([
      fetch(`${origin}/api/health/ready`, { cache: "no-store", signal: AbortSignal.timeout(10_000) }),
      fetch(`${origin}/api/public/hotspot-plans?routerId=${encodeURIComponent(routerId)}`, { cache: "no-store", signal: AbortSignal.timeout(10_000) }),
    ]);
    if (!readyResponse.ok) throw new Error(`/api/health/ready returned HTTP ${readyResponse.status}`);
    const readyBody = await readyResponse.json().catch(() => null) as { status?: string } | null;
    if (readyBody?.status !== "ready") throw new Error("readiness probe did not report ready");
    if (!plansResponse.ok) throw new Error(`/api/public/hotspot-plans returned HTTP ${plansResponse.status}`);
    const plansBody = await plansResponse.json().catch(() => null) as { plans?: unknown } | null;
    if (!plansBody || !Array.isArray(plansBody.plans)) throw new Error("public hotspot-plans feed returned an invalid payload");
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`The public customer portal ${origin} is not ready (${message}). Start or repair the HTTPS tunnel before deploying RouterOS files.`);
  }
}
function objectValue(value: unknown): Record<string, unknown> { return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {}; }
function records(value: unknown): Array<Record<string, unknown>> { return Array.isArray(value) ? value.filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === "object") : []; }
function truthy(value: unknown) { return value === true || ["true", "yes"].includes(String(value).toLowerCase()); }
function enabled(item: Record<string, unknown>) { return !truthy(item.disabled) && !truthy(item.invalid); }
