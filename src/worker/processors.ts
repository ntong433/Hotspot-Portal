import { createHash } from "node:crypto";
import { JobType, Prisma, RouterStatus, SubscriptionStatus, VoucherStatus, type Job } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { provisionAdminOrder, provisionOrder, revokeOrderAccess, verifyPaymentReference } from "@/lib/fulfillment";
import { RouterOsClient, type RouterOsRecord } from "@/lib/routeros";
import { routerWithCredential } from "@/lib/router-credentials";
import { deliverVoucherViaChannel } from "@/lib/adapters/notifications/registry";
import { prepareRouterOsSnapshotForStorage, routerOsFirstRecord, routerOsHealthRecord, routerOsRecords, sanitizeRouterOsJson } from "@/lib/routeros-normalize";
import { persistDeviceReconciliation, reconcileRouterOsCapabilities } from "@/lib/device-capabilities";
import { syncTenantSnmpDevices } from "@/lib/adapters/monitoring/snmp";
import { syncNetworkController } from "@/lib/adapters/controllers/registry";
import { shouldPollWirelessMetrics } from "@/lib/network/capabilities";
import { syncRouterDiscoveryAndPppoe } from "@/lib/network/discovery";
import { persistAutomaticActivationChecks } from "@/lib/operational-activation";
import { applyCompensationOperation } from "@/lib/compensation-processor";
import { recordOutageMonitoringObservation } from "@/lib/outage-monitoring";
import { firstLoginActivationWindow, hasObservedFirstLoginUsage, requiresCalendarActivation } from "@/lib/subscription-activation";

type Payload = Record<string, unknown>;

export async function processJob(job: Job) {
  const payload = job.payload as Payload;
  switch (job.type) {
    case JobType.PROVISION_VOUCHER:
      return provisionOrder(String(payload.orderId ?? job.orderId), job.tenantId);
    case JobType.PROVISION_ADMIN_VOUCHER:
      return provisionAdminOrder(String(payload.orderId ?? job.orderId), job.tenantId);
    case JobType.REVOKE_ORDER_ACCESS:
      return revokeOrderAccess({
        orderId: String(payload.orderId ?? job.orderId),
        tenantId: job.tenantId,
        mode: payload.mode === "SUSPENDED" ? "SUSPENDED" : "REVOKED",
        reason: String(payload.reason ?? "Payment reversed or refunded"),
      });
    case JobType.SEND_VOUCHER_EMAIL:
      return deliverVoucherViaChannel({ channel: "EMAIL", tenantId: job.tenantId, voucherId: String(payload.voucherId), uniqueKey: String(payload.uniqueKey ?? job.uniqueKey ?? job.id) });
    case JobType.SEND_VOUCHER_WHATSAPP:
      return deliverVoucherViaChannel({ channel: "WHATSAPP", tenantId: job.tenantId, voucherId: String(payload.voucherId), uniqueKey: String(payload.uniqueKey ?? job.uniqueKey ?? job.id) });
    case JobType.SEND_VOUCHER_SMS:
      return deliverVoucherViaChannel({ channel: "SMS", tenantId: job.tenantId, voucherId: String(payload.voucherId), uniqueKey: String(payload.uniqueKey ?? job.uniqueKey ?? job.id) });
    case JobType.VERIFY_PAYMENT:
      return verifyPayment(job.tenantId, String(payload.reference));
    case JobType.SYNC_ROUTER:
      return syncRouter(String(payload.routerId), job.tenantId);
    case JobType.SYNC_MONITORING:
      return syncMonitoring(String(payload.routerId), job.tenantId);
    case JobType.SYNC_USAGE:
      return syncUsage(String(payload.routerId), job.tenantId);
    case JobType.RECONCILE_EXPIRY:
      return reconcileExpiry(job.tenantId);
    case JobType.BACKUP_ROUTER:
      return backupRouter(String(payload.routerId), job.tenantId);
    case JobType.APPLY_CHANGE_PLAN:
      return applyChangePlan(String(payload.changePlanId), job.tenantId);
    case JobType.APPLY_COMPENSATION:
      return applyCompensationOperation(String(payload.operationId), job.tenantId);
    case JobType.SYNC_SNMP_DEVICES:
      return syncTenantSnmpDevices(job.tenantId, {
        deviceId: typeof payload.deviceId === "string" ? payload.deviceId : undefined,
      });
    case JobType.SYNC_CONTROLLER:
      return syncNetworkController(String(payload.controllerId), job.tenantId);
    default:
      throw new Error(`Unsupported job type: ${job.type}`);
  }
}

export async function syncMonitoring(routerId: string, tenantId?: string) {
  const router = await db.router.findFirstOrThrow({ where: { id: routerId, ...(tenantId ? { tenantId } : {}) } });
  const client = new RouterOsClient(await routerWithCredential(router.id, router.tenantId, "DISCOVERY"));
  const pollWireless = shouldPollWirelessMetrics(router);
  const startedAt = Date.now();
  try {
    const [resourceResult, healthResult, interfacesResult, radiosResult, clientsResult, hotspotResult] = await Promise.all([
      client.request<RouterOsRecord[]>("system/resource"),
      optionalRouterRequest(client, "system/health"),
      client.request<RouterOsRecord[]>("interface"),
      pollWireless ? optionalRouterRequest(client, "interface/wifi") : Promise.resolve([] as RouterOsRecord[]),
      pollWireless ? optionalRouterRequest(client, "interface/wifi/registration-table") : Promise.resolve([] as RouterOsRecord[]),
      optionalRouterObservation(client, "ip/hotspot"),
    ]);
    const resource = routerOsFirstRecord(resourceResult);
    const health = routerOsHealthRecord(healthResult);
    const interfaces = routerOsRecords(interfacesResult);
    const radios = routerOsRecords(radiosResult).map(normalizeRadioMetric);
    const wirelessClients = routerOsRecords(clientsResult).map(normalizeClientMetric);
    const rxBytes = interfaces.reduce((sum, item) => sum + bigIntValue(item["rx-byte"]), 0n);
    const txBytes = interfaces.reduce((sum, item) => sum + bigIntValue(item["tx-byte"]), 0n);
    const observedAt = new Date();
    const update = {
      status: RouterStatus.ONLINE,
      firmwareVersion: stringValue(resource.version),
      model: stringValue(resource["board-name"]),
      serialNumber: stringValue(resource["serial-number"]),
      uptimeSeconds: parseRouterDuration(stringValue(resource.uptime)),
      cpuLoadPercent: numberValue(resource["cpu-load"]),
      freeMemoryBytes: bigIntValue(resource["free-memory"]),
      temperatureC: numberValue(health.temperature ?? health["cpu-temperature"]),
      lastSeenAt: observedAt,
      lastError: null,
    };
    await db.$transaction(async (transaction) => {
      await transaction.router.update({ where: { id: router.id }, data: update });
      if (router.deviceId) await transaction.networkDevice.update({ where: { id: router.deviceId }, data: { operatingState: "ONLINE", firmwareVersion: update.firmwareVersion, model: update.model, serialNumber: update.serialNumber, lastSeenAt: observedAt } });
      await transaction.routerMetricSample.create({ data: {
        tenantId: router.tenantId,
        routerId: router.id,
        cpuLoadPercent: update.cpuLoadPercent,
        totalMemoryBytes: optionalBigInt(resource["total-memory"]),
        freeMemoryBytes: optionalBigInt(resource["free-memory"]),
        totalStorageBytes: optionalBigInt(resource["total-hdd-space"]),
        freeStorageBytes: optionalBigInt(resource["free-hdd-space"]),
        uptimeSeconds: update.uptimeSeconds,
        temperatureC: update.temperatureC,
        supplyVoltage: numberValue(health.voltage ?? health["supply-voltage"]),
        rxBytes,
        txBytes,
        wirelessClientCount: wirelessClients.length,
        apiLatencyMs: Date.now() - startedAt,
        radioMetrics: sanitizeRouterOsJson(radios) as Prisma.InputJsonValue,
        clientMetrics: sanitizeRouterOsJson(wirelessClients) as Prisma.InputJsonValue,
        healthMetrics: sanitizeRouterOsJson(health) as Prisma.InputJsonValue,
        capturedAt: observedAt,
      } });
      const wifiByName = new Map(routerOsRecords(radiosResult).map((item) => [String(item.name), item]));
      for (const item of interfaces) {
        const routerOsId = stringValue(item[".id"]);
        if (!routerOsId) continue;
        await transaction.routerInterface.upsert({ where: { routerId_routerOsId: { routerId: router.id, routerOsId } }, update: interfaceData(item, wifiByName.get(String(item.name))), create: { tenantId: router.tenantId, routerId: router.id, routerOsId, ...interfaceData(item, wifiByName.get(String(item.name))) } });
      }
    });
    const hotspotAvailable = hotspotResult.ok ? hotspotResult.records.some((item) => !boolValue(item.disabled) && !boolValue(item.invalid)) : null;
    // A verified payment is durable even if the private router path was down
    // long enough to exhaust its original retry window. Resume provisioning as
    // soon as monitoring proves that a router for this tenant is reachable.
    const staleLockBefore = new Date(Date.now() - 10 * 60_000);
    await db.job.updateMany({
      where: {
        tenantId: router.tenantId,
        type: { in: [JobType.PROVISION_VOUCHER, JobType.PROVISION_ADMIN_VOUCHER] },
        OR: [
          { status: { in: ["FAILED", "DEAD"] } },
          { status: "RUNNING", lockedAt: { lt: staleLockBefore } },
        ],
        order: { status: { in: ["PAID_PENDING_PROVISIONING", "PROVISIONING"] } },
      },
      data: { status: "PENDING", attempts: 0, runAt: new Date(), lastError: null, lockedAt: null, lockedBy: null },
    });
    await recordOutageMonitoringObservation({ tenantId: router.tenantId, routerId: router.id, observedAt, routerReachable: true, uptimeSeconds: update.uptimeSeconds, hotspotAvailable }).catch(() => undefined);
    return { observedAt, wirelessClientCount: wirelessClients.length, apiLatencyMs: Date.now() - startedAt };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await db.$transaction([
      db.router.update({ where: { id: router.id }, data: { status: RouterStatus.OFFLINE, lastError: message.slice(0, 2000) } }),
      ...(router.deviceId ? [db.networkDevice.update({ where: { id: router.deviceId }, data: { operatingState: "OFFLINE" } })] : []),
    ]);
    await recordOutageMonitoringObservation({ tenantId: router.tenantId, routerId: router.id, observedAt: new Date(), routerReachable: false, error: message }).catch(() => undefined);
    throw error;
  }
}

async function verifyPayment(tenantId: string, reference: string) {
  return verifyPaymentReference(tenantId, reference);
}

export async function syncRouter(routerId: string, tenantId?: string) {
  const router = await db.router.findFirstOrThrow({ where: { id: routerId, ...(tenantId ? { tenantId } : {}) } });
  const client = new RouterOsClient(await routerWithCredential(router.id, router.tenantId, "DISCOVERY"));
  const pollWireless = shouldPollWirelessMetrics(router);
  try {
    const snapshot = prepareRouterOsSnapshotForStorage(await client.discover({ includeWireless: pollWireless }));
    const resource = routerOsFirstRecord(snapshot.resource);
    const identity = routerOsFirstRecord(snapshot.identity);
    const health = routerOsHealthRecord(snapshot.health);
    const routerboard = routerOsFirstRecord(snapshot.routerboard);
    const serialized = JSON.stringify(snapshot);
    const monitoringAvailable = await db.routerMetricSample.count({ where: { routerId: router.id } }).then((count) => count > 0);
    const reconciliation = router.deviceId ? reconcileRouterOsCapabilities({ snapshot, model: stringValue(resource["board-name"] ?? router.model), routerOnline: true, monitoringAvailable }) : null;
    const observedAt = new Date();
    const hotspotServers = routerOsRecords(snapshot.hotspotServers);
    const hotspotProfiles = routerOsRecords(snapshot.hotspotProfiles);
    const hotspotServer = hotspotServers.find((item) => !boolValue(item.disabled) && !boolValue(item.invalid));
    const hotspotProfile = hotspotProfiles.find((item) => item.name === hotspotServer?.profile);
    const portalHostname = validHostname(stringValue(hotspotProfile?.["dns-name"]));
    const portalHttpsVerified = Boolean(portalHostname && hotspotProfile?.["ssl-certificate"] && boolValue(hotspotServer?.HTTPS));
    const portalOrigin = portalHttpsVerified ? `https://${portalHostname}` : null;
    // Preserve the last verified customer portal during a connector/router
    // outage or partial discovery response. Only replace it when the live
    // snapshot contains both the operational HotSpot server and its profile.
    const portalFields = hotspotServer && hotspotProfile ? {
      hotspotServerName: stringValue(hotspotServer.name),
      hotspotProfileName: stringValue(hotspotProfile.name),
      hotspotPortalHostname: portalHostname,
      hotspotLoginUrl: portalOrigin ? `${portalOrigin}/login` : null,
      hotspotStatusUrl: portalOrigin ? `${portalOrigin}/status` : null,
      hotspotLogoutUrl: portalOrigin ? `${portalOrigin}/logout` : null,
      hotspotSslCertificate: stringValue(hotspotProfile["ssl-certificate"]),
      hotspotPortalVerifiedAt: portalHttpsVerified ? observedAt : null,
    } : {};
    await db.$transaction(async (transaction) => {
      await transaction.router.update({
        where: { id: routerId },
        data: {
          status: RouterStatus.ONLINE,
          identity: stringValue(identity.name),
          firmwareVersion: stringValue(resource.version),
          model: stringValue(resource["board-name"]),
          serialNumber: stringValue(routerboard["serial-number"] ?? resource["serial-number"]),
          uptimeSeconds: parseRouterDuration(stringValue(resource.uptime)),
          cpuLoadPercent: numberValue(resource["cpu-load"]),
          freeMemoryBytes: bigIntValue(resource["free-memory"]),
          temperatureC: numberValue(health.temperature ?? health["cpu-temperature"]),
          lastSeenAt: observedAt,
          lastError: null,
          ...portalFields,
        },
      });
      if (router.deviceId) {
        await transaction.networkDevice.update({ where: { id: router.deviceId }, data: { operatingState: "ONLINE", firmwareVersion: stringValue(resource.version), model: stringValue(resource["board-name"]), serialNumber: stringValue(routerboard["serial-number"] ?? resource["serial-number"]), lastSeenAt: observedAt } });
        if (reconciliation) {
          await persistDeviceReconciliation(transaction, { tenantId: router.tenantId, deviceId: router.deviceId, reconciliation, checkedAt: observedAt });
          await persistAutomaticActivationChecks(transaction, { tenantId: router.tenantId, deviceId: router.deviceId, routerId: router.id, snapshot, reconciliation, checkedAt: observedAt });
        }
      }
      await transaction.routerSnapshot.create({ data: { tenantId: router.tenantId, routerId, kind: "FULL_DISCOVERY", data: snapshot as Prisma.InputJsonValue, checksum: createHash("sha256").update(serialized).digest("hex") } });
      const wifiByName = new Map(routerOsRecords(snapshot.wifi).map((item) => [String(item.name), item]));
      for (const item of routerOsRecords(snapshot.interfaces)) {
        const routerOsId = stringValue(item[".id"]);
        if (!routerOsId) continue;
        await transaction.routerInterface.upsert({
          where: { routerId_routerOsId: { routerId, routerOsId } },
          update: interfaceData(item, wifiByName.get(String(item.name))),
          create: { tenantId: router.tenantId, routerId, routerOsId, ...interfaceData(item, wifiByName.get(String(item.name))) },
        });
      }
    });
    await syncRouterDiscoveryAndPppoe(router, client, { includeSecrets: true }).catch((discoveryError) => {
      console.warn(`Discovery/PPPoE sync skipped for router ${router.id}:`, discoveryError instanceof Error ? discoveryError.message : discoveryError);
    });
    return snapshot;
  } catch (error) {
    const message = error instanceof Error ? error.message.slice(0, 2000) : String(error);
    await db.$transaction([
      db.router.update({ where: { id: routerId }, data: { status: RouterStatus.OFFLINE, lastError: message } }),
      ...(router.deviceId ? [
        db.networkDevice.update({ where: { id: router.deviceId }, data: { operatingState: "OFFLINE" } }),
        db.deviceRoleAssignment.updateMany({ where: { deviceId: router.deviceId, status: "OPERATIONAL" }, data: { status: "TEMPORARILY_UNREACHABLE" } }),
        db.deviceCapabilityState.updateMany({ where: { deviceId: router.deviceId, operational: true }, data: { status: "TEMPORARILY_UNREACHABLE", operational: false, lastError: message } }),
      ] : []),
    ]);
    throw error;
  }
}

export async function syncUsage(
  routerId: string,
  tenantId?: string,
  options: { recordSnapshot?: boolean } = {},
) {
  const router = await db.router.findFirstOrThrow({ where: { id: routerId, ...(tenantId ? { tenantId } : {}) } });
  const client = new RouterOsClient(await routerWithCredential(router.id, router.tenantId, "DISCOVERY"));
  const [active, users] = await Promise.all([
    client.request<RouterOsRecord[]>("ip/hotspot/active"),
    client.request<RouterOsRecord[]>("ip/hotspot/user"),
  ]);
  const activeUsernames = [...new Set(active.map((item) => String(item.user ?? "")).filter(Boolean))];
  const vouchers = await db.voucher.findMany({
    where: {
      routerId,
      OR: [
        { status: { in: ["ACTIVE", "PENDING", "SUSPENDED"] } },
        ...(activeUsernames.length ? [{ username: { in: activeUsernames } }] : []),
      ],
    },
    include: { subscription: true, plan: true },
  });
  const subscriptionIds = vouchers.flatMap((v) => (v.subscription ? [v.subscription.id] : []));
  const latestSnapshots = options.recordSnapshot === false || !subscriptionIds.length
    ? []
    : await db.usageSnapshot.findMany({
        where: { subscriptionId: { in: subscriptionIds } },
        distinct: ["subscriptionId"],
        orderBy: { capturedAt: "desc" },
        select: { subscriptionId: true, bytesUsed: true, activeSessions: true, capturedAt: true },
      });
  const latestSnapshotBySub = new Map(
    latestSnapshots.map((snap) => [snap.subscriptionId!, snap]),
  );
  const trialSetting = await db.systemSetting.findUnique({ where: { tenantId_key: { tenantId: router.tenantId, key: "trial.policy" } } });
  const trialPolicy = trialSetting?.value && typeof trialSetting.value === "object" && !Array.isArray(trialSetting.value) ? trialSetting.value as Record<string, unknown> : {};
  const trialDurationMinutes = Math.max(1, Number(trialPolicy.durationMinutes ?? 20));
  const activeIds = active.map((item) => String(item[".id"] ?? "")).filter(Boolean);
  await db.hotspotSession.updateMany({ where: { routerId, active: true, ...(activeIds.length ? { routerOsId: { notIn: activeIds } } : {}) }, data: { active: false, endedAt: new Date() } });
  for (const item of active.filter((session) => String(session.user ?? "").startsWith("T-") || session["login-by"] === "trial")) {
    const username = String(item.user ?? "");
    const macAddress = stringValue(item["mac-address"]);
    const uptime = parseRouterDuration(stringValue(item.uptime));
    const startedAt = new Date(Date.now() - Number(uptime) * 1000);
    const reportedTimeLeft = stringValue(item["session-time-left"]);
    const sessionTimeLeftSeconds = reportedTimeLeft ? Number(parseRouterDuration(reportedTimeLeft)) : Math.max(0, trialDurationMinutes * 60 - Number(uptime));
    const expiresAt = new Date(Date.now() + sessionTimeLeftSeconds * 1000);
    if (username) {
      await db.$transaction([
        db.trialAccount.upsert({ where: { tenantId_username: { tenantId: router.tenantId, username } }, update: { status: expiresAt <= new Date() ? "EXPIRED" : "ACTIVE", macAddress, startedAt, expiresAt }, create: { tenantId: router.tenantId, username, fingerprint: createHash("sha256").update(`${routerId}:${macAddress ?? username}`).digest("hex"), macAddress, status: expiresAt <= new Date() ? "EXPIRED" : "ACTIVE", startedAt, expiresAt } }),
        ...(item[".id"] ? [db.hotspotSession.upsert({ where: { routerId_routerOsId: { routerId, routerOsId: String(item[".id"]) } }, update: { active: true, observedAt: new Date(), sessionSeconds: Number(uptime), sessionTimeLeftSeconds, loginBy: stringValue(item["login-by"]), serverName: stringValue(item.server), macAddress, ipAddress: stringValue(item.address), bytesIn: bigIntValue(item["bytes-in"]), bytesOut: bigIntValue(item["bytes-out"]) }, create: { tenantId: router.tenantId, routerId, routerOsId: String(item[".id"]), username, loginBy: stringValue(item["login-by"]), serverName: stringValue(item.server), macAddress, ipAddress: stringValue(item.address), startedAt, sessionSeconds: Number(uptime), sessionTimeLeftSeconds, bytesIn: bigIntValue(item["bytes-in"]), bytesOut: bigIntValue(item["bytes-out"]) } })] : []),
      ]);
    }
  }
  let activationClient: RouterOsClient | null = null;
  for (const voucher of vouchers) {
    if (!voucher.subscription) continue;
    const user = users.find((item) => item.name === voucher.username);
    const sessions = active.filter((item) => item.user === voucher.username);
    const userBytesIn = bigIntValue(user?.["bytes-in"]);
    const userBytesOut = bigIntValue(user?.["bytes-out"]);
    const userUptime = parseRouterDuration(stringValue(user?.uptime));
    if (
      !voucher.activatedAt &&
      voucher.plan.activationPolicy === "FIRST_LOGIN" &&
      hasObservedFirstLoginUsage({
        activeSessionCount: sessions.length,
        bytesIn: userBytesIn,
        bytesOut: userBytesOut,
        uptimeSeconds: userUptime,
      })
    ) {
      const observedAt = new Date();
      const validitySeconds = voucher.plan.validitySeconds > 0 ? voucher.plan.validitySeconds : Math.max(1, voucher.plan.validityDays) * 86400;
      const activation = firstLoginActivationWindow({
        observedAt,
        sessionUptimeSeconds: [
          ...sessions.map((item) => Number(parseRouterDuration(stringValue(item.uptime)))),
          Number(userUptime),
        ],
        validitySeconds,
      });
      if (requiresCalendarActivation(voucher.plan)) {
        activationClient ??= new RouterOsClient(await routerWithCredential(router.id, router.tenantId, "PROVISIONING"));
        await activationClient.activateHotspotUserCalendar(voucher.username, activation.expiresAt, voucher.id);
      }
      await db.$transaction(async (transaction) => {
        const claimed = await transaction.voucher.updateMany({
          where: { id: voucher.id, activatedAt: null },
          data: { activatedAt: activation.startsAt, status: VoucherStatus.ACTIVE, lastError: null },
        });
        if (!claimed.count) return;
        await transaction.subscription.update({
          where: { id: voucher.subscription!.id },
          data: { status: SubscriptionStatus.ACTIVE, startsAt: activation.startsAt, expiresAt: activation.expiresAt },
        });
        await transaction.auditLog.create({
          data: {
            tenantId: router.tenantId,
            actorType: "SYSTEM",
            action: "VOUCHER_FIRST_LOGIN_ACTIVATED",
            resourceType: "Voucher",
            resourceId: voucher.id,
            metadata: {
              routerId,
              username: voucher.username,
              startsAt: activation.startsAt.toISOString(),
              expiresAt: activation.expiresAt.toISOString(),
              source: "ROUTEROS_ACTIVE_SESSION",
              longestObservedSessionSeconds: activation.longestObservedSession,
            },
          },
        });
      });
    }
    // RouterOS can leave the persistent HotSpot user counters at zero until an
    // active session closes.  Include the live session counters so the customer
    // does not see zero usage while connected.  Use max rather than addition:
    // some RouterOS builds already include active traffic in the user totals.
    const persistedBytes = userBytesIn + userBytesOut;
    const activeBytes = sessions.reduce(
      (total, session) => total + bigIntValue(session["bytes-in"]) + bigIntValue(session["bytes-out"]),
      0n,
    );
    const usedBytes = persistedBytes > activeBytes ? persistedBytes : activeBytes;
    const lastSnapshot = latestSnapshotBySub.get(voucher.subscription.id);
    const shouldWriteSnapshot =
      options.recordSnapshot !== false &&
      (!lastSnapshot ||
        lastSnapshot.bytesUsed !== usedBytes ||
        lastSnapshot.activeSessions !== sessions.length ||
        (sessions.length > 0 && Date.now() - lastSnapshot.capturedAt.getTime() >= 15 * 60_000));
    const shouldUpdateSubscriptionBytes = voucher.subscription.usedBytes !== usedBytes;
    const sessionUpserts = sessions.filter((item) => item[".id"]).map((item) => db.hotspotSession.upsert({
      where: { routerId_routerOsId: { routerId, routerOsId: String(item[".id"]) } },
      update: { active: true, observedAt: new Date(), sessionSeconds: Number(parseRouterDuration(stringValue(item.uptime))), sessionTimeLeftSeconds: stringValue(item["session-time-left"]) ? Number(parseRouterDuration(stringValue(item["session-time-left"]))) : null, loginBy: stringValue(item["login-by"]), serverName: stringValue(item.server), macAddress: stringValue(item["mac-address"]), ipAddress: stringValue(item.address), bytesIn: bigIntValue(item["bytes-in"]), bytesOut: bigIntValue(item["bytes-out"]) },
      create: { tenantId: router.tenantId, routerId, subscriptionId: voucher.subscription!.id, routerOsId: String(item[".id"]), username: voucher.username, loginBy: stringValue(item["login-by"]), serverName: stringValue(item.server), macAddress: stringValue(item["mac-address"]), ipAddress: stringValue(item.address), startedAt: new Date(Date.now() - Number(parseRouterDuration(stringValue(item.uptime))) * 1000), sessionSeconds: Number(parseRouterDuration(stringValue(item.uptime))), sessionTimeLeftSeconds: stringValue(item["session-time-left"]) ? Number(parseRouterDuration(stringValue(item["session-time-left"]))) : null, bytesIn: bigIntValue(item["bytes-in"]), bytesOut: bigIntValue(item["bytes-out"]) },
    }));
    const writes = [
      ...(shouldUpdateSubscriptionBytes ? [db.subscription.update({ where: { id: voucher.subscription.id }, data: { usedBytes } })] : []),
      ...(shouldWriteSnapshot ? [db.usageSnapshot.create({ data: { tenantId: router.tenantId, routerId, subscriptionId: voucher.subscription.id, bytesUsed: usedBytes, activeSessions: sessions.length } })] : []),
      ...sessionUpserts,
    ];
    if (writes.length) {
      await db.$transaction(writes);
    }
  }
  await syncRouterDiscoveryAndPppoe(router, client, { includeSecrets: false }).catch(() => undefined);
  return active;
}

export async function reconcileExpiry(tenantId: string) {
  const expired = await db.subscription.findMany({ where: { tenantId, status: SubscriptionStatus.ACTIVE, expiresAt: { lte: new Date() }, plan: { timeLimitType: "ELAPSED_VALIDITY" } }, include: { voucher: true } });
  const failures: string[] = [];
  for (const item of expired) {
    try {
      const client = new RouterOsClient(await routerWithCredential(item.voucher.routerId, tenantId, "PROVISIONING"));
      await client.expireManagedHotspotUser(item.voucher.username, item.voucher.id);
      await db.$transaction([
        db.subscription.update({ where: { id: item.id }, data: { status: SubscriptionStatus.EXPIRED } }),
        db.voucher.update({ where: { id: item.voucherId }, data: { status: VoucherStatus.EXPIRED, lastError: null } }),
        db.hotspotSession.updateMany({ where: { subscriptionId: item.id, active: true }, data: { active: false, endedAt: new Date() } }),
      ]);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      failures.push(`${item.voucher.username}: ${message}`);
      await db.voucher.update({ where: { id: item.voucherId }, data: { lastError: `Expiry enforcement pending: ${message}`.slice(0, 2000) } });
    }
  }
  if (failures.length) throw new Error(`Expiry enforcement failed for ${failures.join("; ")}`);
  return expired.length;
}

export async function pruneHistoricalRecords(now = new Date()) {
  const succeededJobsDays = Math.max(1, Number(process.env.RETENTION_SUCCEEDED_JOBS_DAYS ?? 14));
  const usageSnapshotsDays = Math.max(1, Number(process.env.RETENTION_USAGE_SNAPSHOTS_DAYS ?? 30));
  const metricSamplesDays = Math.max(1, Number(process.env.RETENTION_METRIC_SAMPLES_DAYS ?? 14));
  const routerSnapshotsDays = Math.max(7, Number(process.env.RETENTION_ROUTER_SNAPSHOTS_DAYS ?? 30));

  const cutoff = (days: number) => new Date(now.getTime() - days * 86_400_000);

  const [adminSessions, customerSessions, succeededJobs, usageSnapshots, metricSamples, deviceTelemetrySamples] = await db.$transaction([
    db.adminSession.deleteMany({ where: { expiresAt: { lt: now } } }),
    db.customerSession.deleteMany({ where: { expiresAt: { lt: now } } }),
    db.job.deleteMany({ where: { status: "SUCCEEDED", completedAt: { lt: cutoff(succeededJobsDays) } } }),
    db.usageSnapshot.deleteMany({ where: { capturedAt: { lt: cutoff(usageSnapshotsDays) } } }),
    db.routerMetricSample.deleteMany({ where: { capturedAt: { lt: cutoff(metricSamplesDays) } } }),
    db.deviceTelemetrySample.deleteMany({ where: { capturedAt: { lt: cutoff(metricSamplesDays) } } }),
  ]);

  // Preserve at least the 5 latest FULL_DISCOVERY snapshots per router while pruning aged snapshots.
  const routers = await db.router.findMany({ select: { id: true } });
  let routerSnapshotsDeleted = 0;
  const snapshotCutoff = cutoff(routerSnapshotsDays);
  for (const router of routers) {
    const keep = await db.routerSnapshot.findMany({
      where: { routerId: router.id, kind: "FULL_DISCOVERY" },
      orderBy: { collectedAt: "desc" },
      take: 5,
      select: { id: true },
    });
    const purged = await db.routerSnapshot.deleteMany({
      where: {
        routerId: router.id,
        collectedAt: { lt: snapshotCutoff },
        ...(keep.length ? { id: { notIn: keep.map((item) => item.id) } } : {}),
      },
    });
    routerSnapshotsDeleted += purged.count;
  }

  return {
    adminSessions: adminSessions.count,
    customerSessions: customerSessions.count,
    succeededJobs: succeededJobs.count,
    usageSnapshots: usageSnapshots.count,
    metricSamples: metricSamples.count,
    deviceTelemetrySamples: deviceTelemetrySamples.count,
    routerSnapshots: routerSnapshotsDeleted,
  };
}

async function backupRouter(routerId: string, tenantId?: string) {
  const router = await db.router.findFirstOrThrow({ where: { id: routerId, ...(tenantId ? { tenantId } : {}) } });
  const name = `jaytech-${new Date().toISOString().replace(/[:.]/g, "-")}`;
  await new RouterOsClient(await routerWithCredential(router.id, router.tenantId, "PROVISIONING")).createBackup(name);
  return db.routerBackup.create({ data: { tenantId: router.tenantId, routerId, routerFilename: `${name}.backup`, verifiedAt: new Date() } });
}

async function applyChangePlan(changePlanId: string, tenantId: string) {
  const plan = await db.routerChangePlan.findFirstOrThrow({ where: { id: changePlanId, tenantId }, include: { router: true, items: { orderBy: { position: "asc" } } } });
  if (plan.status !== "APPROVED" || !plan.approvedAt || !plan.approvedById) throw new Error("Change plan is not explicitly approved");
  if (plan.items.some((item) => item.destructive) && !plan.alternateAccess) throw new Error("Destructive network changes require a verified alternate management path");
  const unresolvedBlocker = plan.items.find((item) => String((item.command as Record<string, unknown>).method) === "MANUAL_BLOCKER");
  if (unresolvedBlocker) throw new Error(`Change plan contains unresolved blocker '${unresolvedBlocker.resource}'; generate a fresh plan after completing the prerequisite`);
  const client = new RouterOsClient(await routerWithCredential(plan.routerId, tenantId, "PROVISIONING"));
  if (plan.requiresBackup) {
    try {
      await backupRouter(plan.routerId, tenantId);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      await db.routerChangePlan.update({ where: { id: plan.id }, data: { error: `Pre-change backup failed: ${message}`.slice(0, 2000) } });
      throw error;
    }
  }
  await db.routerChangePlan.update({ where: { id: plan.id }, data: { status: "APPLYING", error: null } });
  try {
    for (const item of plan.items) {
      const command = item.command as Record<string, unknown>;
      if (command.method === "MANUAL_APPROVAL") continue;
      if (command.method === "MANUAL_BLOCKER") throw new Error(String(command.reason ?? `Plan item ${item.position} requires manual completion before apply`));
      const path = String(command.path ?? "");
      if (!SAFE_CHANGE_PATHS.has(path)) throw new Error(`Change path '${path}' is not allow-listed`);
      const method = String(command.method) as "PUT" | "PATCH";
      const endpoint = method === "PATCH" ? `${path}/${encodeURIComponent(String(command.id ?? ""))}` : path;
      if (method === "PATCH" && !command.id) throw new Error(`Change item ${item.position} is missing its RouterOS record id`);
      await client.request(endpoint, { method, body: item.desiredData });
    }
    await db.routerChangePlan.update({ where: { id: plan.id }, data: { status: "APPLIED", appliedAt: new Date(), error: null } });
    if (plan.items.some((item) => item.resource === "ip/hotspot/user/profile")) {
      await db.job.updateMany({
        where: {
          tenantId,
          type: JobType.PROVISION_VOUCHER,
          status: "PENDING",
          order: { voucher: { routerId: plan.routerId } },
        },
        data: { runAt: new Date(), lastError: null, lockedAt: null, lockedBy: null },
      });
    }
  } catch (error) {
    await db.routerChangePlan.update({ where: { id: plan.id }, data: { status: "FAILED", error: error instanceof Error ? error.message : String(error) } });
    throw error;
  }
}

const SAFE_CHANGE_PATHS = new Set(["interface/bridge", "interface/bridge/port", "ip/address", "ip/firewall/nat", "ip/firewall/filter", "ip/pool", "ip/dhcp-server", "ip/dhcp-server/network", "ip/hotspot", "ip/hotspot/profile", "ip/hotspot/user/profile", "ip/hotspot/walled-garden", "queue/simple"]);

function stringValue(value: unknown) { return value === undefined || value === null ? undefined : String(value).replaceAll("\u0000", ""); }
function numberValue(value: unknown) { const valueNumber = Number(value); return Number.isFinite(valueNumber) ? valueNumber : undefined; }
function bigIntValue(value: unknown) { try { return BigInt(String(value ?? 0)); } catch { return 0n; } }
function optionalBigInt(value: unknown) { return value === undefined || value === null || value === "" ? undefined : bigIntValue(value); }
function boolValue(value: unknown) { return value === true || value === "true" || value === "yes"; }
function validHostname(value?: string) {
  if (!value || value.length > 253 || !/^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(value)) return null;
  return value.toLowerCase();
}
function interfaceData(item: RouterOsRecord, wifi?: RouterOsRecord) {
  return { name: stringValue(item.name) ?? "unknown", type: stringValue(item.type) ?? "unknown", macAddress: stringValue(item["mac-address"]), running: boolValue(item.running), disabled: boolValue(item.disabled), rxBytes: bigIntValue(item["rx-byte"]), txBytes: bigIntValue(item["tx-byte"]), ssid: stringValue(wifi?.ssid ?? wifi?.["configuration.ssid"]), band: stringValue(wifi?.band ?? wifi?.["channel.band"]), channel: stringValue(wifi?.channel ?? wifi?.["current-channel"]), raw: sanitizeRouterOsJson({ ...item, wifi }) as Prisma.InputJsonValue, observedAt: new Date() };
}
function parseRouterDuration(value?: string) {
  if (!value) return 0n;
  const units: Record<string, bigint> = { w: 604800n, d: 86400n, h: 3600n, m: 60n, s: 1n };
  let total = 0n;
  for (const match of value.matchAll(/(\d+)(w|d|h|m|s)/g)) total += BigInt(match[1]) * units[match[2]];
  return total;
}

async function optionalRouterRequest(client: RouterOsClient, path: string) {
  try { return await client.request<RouterOsRecord[]>(path); } catch { return [] as RouterOsRecord[]; }
}

async function optionalRouterObservation(client: RouterOsClient, path: string) {
  try { return { ok: true as const, records: await client.request<RouterOsRecord[]>(path) }; }
  catch { return { ok: false as const, records: [] as RouterOsRecord[] }; }
}

function normalizeRadioMetric(item: RouterOsRecord) {
  return {
    id: stringValue(item[".id"]), name: stringValue(item.name), ssid: stringValue(item.ssid ?? item["configuration.ssid"]),
    disabled: boolValue(item.disabled), running: boolValue(item.running), bound: boolValue(item.bound), mode: stringValue(item.mode ?? item["configuration.mode"]),
    country: stringValue(item.country ?? item["configuration.country"]), band: stringValue(item.band ?? item["channel.band"]), frequency: stringValue(item.frequency ?? item["current-frequency"]),
    channel: stringValue(item.channel ?? item["current-channel"]), channelWidth: stringValue(item["channel-width"] ?? item["current-channel-width"]),
    txPower: numberValue(item["tx-power"] ?? item["current-tx-power"]), rxBytes: stringValue(item["rx-byte"]), txBytes: stringValue(item["tx-byte"]),
    lastLinkDownTime: stringValue(item["last-link-down-time"]), dfsState: stringValue(item["dfs-state"]),
  };
}

function normalizeClientMetric(item: RouterOsRecord) {
  return {
    id: stringValue(item[".id"]), interface: stringValue(item.interface), ssid: stringValue(item.ssid), macAddress: stringValue(item["mac-address"]),
    authorized: boolValue(item.authorized), uptime: stringValue(item.uptime), lastActivity: stringValue(item["last-activity"]), signal: numberValue(item.signal ?? item["signal-strength"]),
    txRate: stringValue(item["tx-rate"]), rxRate: stringValue(item["rx-rate"]), txBytes: stringValue(item["tx-bytes"]), rxBytes: stringValue(item["rx-bytes"]),
    band: stringValue(item.band), authType: stringValue(item["auth-type"] ?? item["authentication-type"]),
  };
}
