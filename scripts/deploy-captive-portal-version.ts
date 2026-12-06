import { setTimeout as delay } from "node:timers/promises";
import { db } from "../src/lib/db";
import { audit } from "../src/lib/audit";
import { coreEnv } from "../src/lib/env";
import { routerWithCredential } from "../src/lib/router-credentials";
import { RouterOsClient, type RouterOsRecord } from "../src/lib/routeros";
import { validateRouterOsPortalFiles, type RouterOsPortalFiles } from "../src/lib/captive-portal/templates";

const [deviceId, rawVersion, confirmation] = process.argv.slice(2);
const requestedVersion = Number(rawVersion);

if (!deviceId || !Number.isInteger(requestedVersion) || confirmation !== "DEPLOY") {
  throw new Error("Usage: deploy-captive-portal-version <deviceId> <version> DEPLOY");
}

const publicOrigin = coreEnv().APP_URL;
const publicHost = new URL(publicOrigin).hostname.toLowerCase();
let versionId = "";
let templateId = "";
let tenantId = "";
let previousVersion = 0;
let previousDirectory = "";
let profileId = "";
let activated = false;
let backupName = "";
let client: RouterOsClient | null = null;

try {
  const version = await db.captivePortalTemplateVersion.findFirst({
    where: { version: requestedVersion, template: { deviceId } },
    include: {
      template: {
        include: {
          device: {
            include: {
              router: true,
            },
          },
          versions: {
            where: { status: "DEPLOYED" },
            orderBy: { version: "desc" },
            take: 1,
          },
        },
      },
    },
  });

  const router = version?.template.device?.router;
  if (!version || !router) throw new Error("The requested portal version or RouterOS device was not found");
  if (version.status !== "VALIDATED") throw new Error(`Portal version ${requestedVersion} is ${version.status}, not VALIDATED`);

  versionId = version.id;
  templateId = version.templateId;
  tenantId = version.tenantId;
  previousVersion = version.template.versions[0]?.version ?? version.template.activeVersionNumber ?? 0;
  const files = version.files as unknown as RouterOsPortalFiles;
  const validation = validateRouterOsPortalFiles(files);
  if (!validation.valid) throw new Error(`Portal validation failed: ${validation.missing.join(", ")}`);
  const oversized = Object.entries(files).filter(([, contents]) => Buffer.byteLength(contents, "utf8") >= 60 * 1024);
  if (oversized.length) throw new Error(`Portal files exceed 60 KiB: ${oversized.map(([name]) => name).join(", ")}`);
  if (!Object.values(files).some((contents) => contents.includes(publicHost))) throw new Error(`Portal version does not reference ${publicHost}`);
  if (Object.values(files).some((contents) => contents.includes("trycloudflare.com"))) throw new Error("Portal version still contains a temporary TryCloudflare hostname");
  if (Object.values(files).some((contents) => /[?&](?:password|pass)=/i.test(contents))) throw new Error("Portal version exposes a password in a URL");

  await verifyPublicCustomerApplication(publicOrigin);

  const provisioningRouter = await routerWithCredential(router.id, router.tenantId, "PROVISIONING");
  client = new RouterOsClient(provisioningRouter);
  const connection = await client.testConnection();
  const identity = String(connection.identity?.name ?? "");
  const board = String(connection.routerboard?.model ?? connection.resource?.["board-name"] ?? "");
  const routerOsVersion = String(connection.resource?.version ?? "");
  if (identity !== "L22UGS" || !board.startsWith("L22UGS-5HaxD2HaxD")) {
    throw new Error(`Router identity mismatch: ${identity || "unknown"} / ${board || "unknown"}`);
  }

  const [usersResult, groupsResult, servicesResult, serversResult, profilesResult, walledGardenResult] = await Promise.all([
    client.request("user"),
    client.request("user/group"),
    client.request("ip/service"),
    client.request("ip/hotspot"),
    client.request("ip/hotspot/profile"),
    client.request("ip/hotspot/walled-garden"),
  ]);
  const users = records(usersResult);
  const groups = records(groupsResult);
  const services = records(servicesResult);
  const servers = records(serversResult);
  const profiles = records(profilesResult);
  const currentUser = users.find((item) => item.name === provisioningRouter.apiUsername);
  const currentGroup = groups.find((item) => item.name === currentUser?.group);
  const policies = new Set(String(currentGroup?.policy ?? "").split(",").map((item) => item.trim()).filter((item) => item && !item.startsWith("!")));
  const missingPolicies = ["read", "write", "policy", "test", "sensitive", "api", "rest-api"].filter((item) => !policies.has(item));
  if (missingPolicies.length) throw new Error(`Provisioning account is missing: ${missingPolicies.join(", ")}`);
  const ftpService = services.find((item) => item.name === "ftp");
  if (ftpService && enabled(ftpService)) throw new Error("RouterOS FTP login service must remain disabled");

  const server = servers.find((item) => item.name === "WaterwellHotspot" && enabled(item));
  if (!server) throw new Error("The active WaterwellHotspot server was not found");
  const profile = profiles.find((item) => item.name === server.profile);
  if (!profile?.[".id"]) throw new Error("The WaterwellHotspot profile could not be resolved");
  if (String(server.interface) !== "bridgeLocal") throw new Error(`Unexpected HotSpot interface: ${String(server.interface)}`);
  if (String(profile["dns-name"]) !== "hme0b5kawww.sn.mynetname.net") throw new Error("The working HotSpot DNS name changed unexpectedly");
  if (String(profile["ssl-certificate"]) !== "waterwell-hotspot-ssl") throw new Error("The working HotSpot certificate changed unexpectedly");

  profileId = String(profile[".id"]);
  previousDirectory = String(profile["html-directory"] ?? "");
  if (previousDirectory !== "jaytech-portal-uu33gnxs-v15") {
    throw new Error(`Expected v15 to be active, found ${previousDirectory || "no directory"}`);
  }

  const previousPortal = version.template.versions[0];
  if (!previousPortal || previousPortal.version !== 15) throw new Error("The deployed v15 database record was not found");
  const previousFiles = previousPortal.files as unknown as RouterOsPortalFiles;
  for (const [name, expected] of Object.entries(previousFiles)) {
    const actual = await client.readTextFile(`${previousDirectory}/${name}`);
    if (actual !== expected) throw new Error(`Live v15 backup verification failed for ${name}`);
  }
  const md5Helper = await client.readTextFile(`${previousDirectory}/md5.js`);
  if (!md5Helper.includes("function hexMD5")) throw new Error("The active v15 CHAP helper is invalid");

  backupName = `jaytech-before-portal-v${requestedVersion}-${Date.now()}`;
  await client.createBackup(backupName);
  const backupFile = await waitForBackup(client, `${backupName}.backup`);
  if (Number(backupFile.size ?? 0) <= 0) throw new Error("RouterOS created an empty configuration backup");

  let portalRule = records(walledGardenResult).find((item) => String(item["dst-host"] ?? "").toLowerCase() === publicHost && String(item.action ?? "allow") === "allow");
  if (!portalRule) {
    await client.request("ip/hotspot/walled-garden", {
      method: "PUT",
      body: { "dst-host": publicHost, action: "allow", comment: "JayTech customer portal - exact host" },
    });
  } else if (!enabled(portalRule)) {
    await client.request(`ip/hotspot/walled-garden/${encodeURIComponent(String(portalRule[".id"]))}`, { method: "PATCH", body: { disabled: "false" } });
  }
  portalRule = records(await client.request("ip/hotspot/walled-garden")).find((item) => String(item["dst-host"] ?? "").toLowerCase() === publicHost && String(item.action ?? "allow") === "allow" && enabled(item));
  if (!portalRule) throw new Error(`RouterOS did not retain the walled-garden rule for ${publicHost}`);

  const paymentHosts = ["checkout.paystack.com", "js.paystack.co", "api.paystack.co", "paystack.com"];
  const finalRules = records(await client.request("ip/hotspot/walled-garden"));
  const missingPaymentHosts = paymentHosts.filter((host) => !finalRules.some((item) => String(item["dst-host"] ?? "").toLowerCase() === host && String(item.action ?? "allow") === "allow" && enabled(item)));
  if (missingPaymentHosts.length) throw new Error(`Required Paystack walled-garden hosts are missing: ${missingPaymentHosts.join(", ")}`);
  const inactiveHosts = [publicHost, ...paymentHosts].filter((host) => finalRules.some((item) => String(item["dst-host"] ?? "").toLowerCase() === host && /inactivated|not allowed by device-mode/i.test(String(item[".about"] ?? ""))));
  if (inactiveHosts.length) throw new Error(`RouterOS device-mode keeps walled-garden rules inactive: ${inactiveHosts.join(", ")}. Enable proxy=yes with physical confirmation first.`);

  const rootFiles = await client.listFiles();
  const directoryBase = `jaytech-portal-${templateId.slice(-8)}-v${requestedVersion}`;
  const directory = rootFiles.some((item) => item.name === "flash" && item.type === "directory") ? `flash/${directoryBase}` : directoryBase;
  await client.ensureDirectory(directory);
  for (const [name, contents] of Object.entries(files)) await client.writeTextFile(`${directory}/${name}`, contents);
  await client.writeTextFile(`${directory}/md5.js`, md5Helper);
  for (const [name, expected] of Object.entries(files)) {
    const actual = await client.readTextFile(`${directory}/${name}`);
    if (actual !== expected) throw new Error(`RouterOS read-back verification failed for ${name}`);
  }
  if (await client.readTextFile(`${directory}/md5.js`) !== md5Helper) throw new Error("RouterOS read-back verification failed for md5.js");

  await client.request(`ip/hotspot/profile/${encodeURIComponent(profileId)}`, { method: "PATCH", body: { "html-directory": directory } });
  activated = true;
  const activeProfile = records(await client.request("ip/hotspot/profile")).find((item) => item[".id"] === profileId);
  if (String(activeProfile?.["html-directory"] ?? "") !== directory) throw new Error("RouterOS did not activate the v16 HTML directory");
  await verifyPublicCustomerApplication(publicOrigin);

  const deployment = {
    directory,
    previousHtmlDirectory: previousDirectory,
    profileId,
    profileName: String(profile.name),
    serverName: String(server.name),
    backupName,
    backupFile: String(backupFile.name),
    backupSize: Number(backupFile.size),
    walledGardenHost: publicHost,
    paymentHosts,
    verifiedFiles: [...Object.keys(files), "md5.js"],
    identity,
    board,
    routerOsVersion,
    deployedAt: new Date().toISOString(),
    rollbackDirectory: previousDirectory,
    smokeTests: ["router_identity", "v15_readback", "configuration_backup", "v16_readback", "profile_activation", "public_health", "public_packages", "public_registration"],
  };

  await db.$transaction([
    db.captivePortalTemplateVersion.updateMany({ where: { templateId, status: "DEPLOYED" }, data: { status: "SUPERSEDED" } }),
    db.captivePortalTemplateVersion.update({ where: { id: versionId }, data: { status: "DEPLOYED", deployedAt: new Date(), deployment } }),
    db.captivePortalTemplate.update({ where: { id: templateId }, data: { activeVersionNumber: requestedVersion, hotspotServerName: String(server.name) } }),
  ]);
  await audit({ tenantId, adminId: version.createdById, actorType: "ADMIN", action: "CAPTIVE_PORTAL_DEPLOYED", resourceType: "CaptivePortalTemplateVersion", resourceId: versionId, metadata: { deviceId, ...deployment, filesVerified: true } });

  console.log(JSON.stringify({ ok: true, version: requestedVersion, activeDirectory: directory, previousDirectory, backupName, backupFile: backupFile.name, backupSize: Number(backupFile.size), identity, board, routerOsVersion, verifiedFiles: [...Object.keys(files), "md5.js"], walledGardenHost: publicHost, paymentHosts, smokeTests: deployment.smokeTests }, null, 2));
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  let rollback = { attempted: false, succeeded: false, error: "" };
  if (activated && client && profileId && previousDirectory) {
    rollback = { attempted: true, succeeded: false, error: "" };
    try {
      await client.request(`ip/hotspot/profile/${encodeURIComponent(profileId)}`, { method: "PATCH", body: { "html-directory": previousDirectory } });
      const profiles = records(await client.request("ip/hotspot/profile"));
      rollback.succeeded = String(profiles.find((item) => item[".id"] === profileId)?.["html-directory"] ?? "") === previousDirectory;
      if (!rollback.succeeded) rollback.error = "RouterOS did not confirm the restored directory";
    } catch (rollbackError) {
      rollback.error = rollbackError instanceof Error ? rollbackError.message : String(rollbackError);
    }
  }

  if (versionId) {
    if (rollback.succeeded && templateId && previousVersion) {
      const previous = await db.captivePortalTemplateVersion.findFirst({ where: { templateId, version: previousVersion } });
      await db.$transaction([
        db.captivePortalTemplateVersion.update({ where: { id: versionId }, data: { status: "FAILED", deployment: { error: message.slice(0, 1000), failedAt: new Date().toISOString(), backupName, rollback } } }),
        ...(previous ? [db.captivePortalTemplateVersion.update({ where: { id: previous.id }, data: { status: "DEPLOYED" } })] : []),
        db.captivePortalTemplate.update({ where: { id: templateId }, data: { activeVersionNumber: previousVersion } }),
      ]);
    } else {
      await db.captivePortalTemplateVersion.update({ where: { id: versionId }, data: { status: "FAILED", deployment: { error: message.slice(0, 1000), failedAt: new Date().toISOString(), backupName, rollback } } });
    }
  }
  console.error(JSON.stringify({ ok: false, error: message, rollback }, null, 2));
  process.exitCode = 1;
} finally {
  await db.$disconnect();
}

async function verifyPublicCustomerApplication(origin: string) {
  const checks = [
    { path: "/api/health/ready", marker: '"status":"ready"' },
    { path: "/packages?source=trial", marker: "Choose Your WaterWell Wifi Pass" },
    { path: "/register", marker: "Create" },
  ];
  for (const check of checks) {
    const response = await fetch(`${origin}${check.path}`, { cache: "no-store", redirect: "follow", signal: AbortSignal.timeout(10_000) });
    const text = await response.text();
    if (!response.ok || !text.includes(check.marker)) throw new Error(`Public smoke test failed for ${check.path}: HTTP ${response.status}`);
  }
}

async function waitForBackup(router: RouterOsClient, fileName: string) {
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const file = (await router.listFiles()).find((item) => item.name === fileName);
    if (file && Number(file.size ?? 0) > 0) return file;
    await delay(300);
  }
  throw new Error(`RouterOS backup ${fileName} was not found after creation`);
}

function records(value: unknown): RouterOsRecord[] {
  return Array.isArray(value) ? value.filter((item): item is RouterOsRecord => Boolean(item) && typeof item === "object") : [];
}

function enabled(item: RouterOsRecord) {
  const truthy = (value: unknown) => value === true || ["true", "yes"].includes(String(value).toLowerCase());
  return !truthy(item.disabled) && !truthy(item.invalid);
}
