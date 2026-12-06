import { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { secondsBetween } from "@/lib/compensation";

type Observation = {
  tenantId: string;
  routerId: string;
  observedAt: Date;
  routerReachable: boolean;
  uptimeSeconds?: bigint;
  hotspotAvailable?: boolean | null;
  wanReachable?: boolean | null;
  error?: string;
};

export async function recordOutageMonitoringObservation(observation: Observation) {
  const router = await db.router.findFirst({ where: { id: observation.routerId, tenantId: observation.tenantId }, include: { device: { include: { connector: true } } } });
  if (!router) return;
  const setting = await db.systemSetting.findUnique({ where: { tenantId_key: { tenantId: observation.tenantId, key: "outage.monitoring" } } });
  const config = objectValue(setting?.value);
  const enabled = config.enabled !== false;
  const failureThreshold = Math.max(2, numberValue(config.failureThreshold, 3));
  const recoveryThreshold = Math.max(1, numberValue(config.recoveryThreshold, 1));
  const connectorStale = Boolean(router.device?.connector && (!router.device.connector.lastHeartbeatAt || observation.observedAt.getTime() - router.device.connector.lastHeartbeatAt.getTime() > 5 * 60_000));
  const serviceFailure = !observation.routerReachable || observation.hotspotAvailable === false || observation.wanReachable === false;
  const previousState = await db.outageMonitorState.findUnique({ where: { routerId: router.id } });
  const state = await db.outageMonitorState.upsert({
    where: { routerId: router.id },
    update: serviceFailure ? { consecutiveFailures: { increment: 1 }, consecutiveSuccesses: 0, lastFailureAt: observation.observedAt, lastFailure: observation.error?.slice(0, 2000) ?? failureLabel(observation), ...(observation.uptimeSeconds == null ? {} : { lastObservedUptimeSeconds: observation.uptimeSeconds }) } : { consecutiveFailures: 0, consecutiveSuccesses: { increment: 1 }, firstFailureAt: null, lastSuccessAt: observation.observedAt, lastFailure: null, ...(observation.uptimeSeconds == null ? {} : { lastObservedUptimeSeconds: observation.uptimeSeconds }) },
    create: { tenantId: observation.tenantId, routerId: router.id, consecutiveFailures: serviceFailure ? 1 : 0, consecutiveSuccesses: serviceFailure ? 0 : 1, firstFailureAt: serviceFailure ? observation.observedAt : null, lastFailureAt: serviceFailure ? observation.observedAt : null, lastSuccessAt: serviceFailure ? null : observation.observedAt, lastObservedUptimeSeconds: observation.uptimeSeconds, lastFailure: serviceFailure ? observation.error?.slice(0, 2000) ?? failureLabel(observation) : null },
  });
  if (!enabled) return;

  if (serviceFailure) {
    if (!state.firstFailureAt) await db.outageMonitorState.update({ where: { id: state.id }, data: { firstFailureAt: observation.observedAt } });
    if (state.openOutageId || state.consecutiveFailures < failureThreshold) return;
    const classification = connectorStale ? "CONNECTOR_UNAVAILABLE" : observation.hotspotAvailable === false ? "HOTSPOT_UNAVAILABLE" : observation.wanReachable === false ? "UPSTREAM_INTERNET_UNAVAILABLE" : "UNKNOWN";
    const category = observation.hotspotAvailable === false ? "HOTSPOT_SERVICE_FAILURE" : observation.wanReachable === false ? "INTERNET_UPLINK_FAILURE" : "OTHER_SERVICE_INTERRUPTION";
    const startedAt = state.firstFailureAt ?? observation.observedAt;
    const lastSuccessfulPollBeforeFailure = previousState?.lastSuccessAt ?? router.lastSeenAt;
    const incident = await db.outageIncident.create({ data: { tenantId: observation.tenantId, siteId: router.siteId, routerId: router.id, hotspotServerName: router.hotspotServerName, category, classification, status: "OPEN", confidence: "LOW", startedAt, estimatedStart: true, reason: "Automatic monitoring detected service unavailability; cause requires administrator verification", evidenceSource: "JayTech monitoring and recovery audit log", evidence: { failureThreshold, consecutiveFailures: state.consecutiveFailures, connectorStale, lastSuccessfulPollBeforeFailure: lastSuccessfulPollBeforeFailure?.toISOString() ?? null, firstFailedPollAt: startedAt.toISOString(), outageDetectionConfirmedAt: observation.observedAt.toISOString(), measurementRule: "First failed router poll through first confirmed successful recovery poll", error: observation.error ?? failureLabel(observation) } as Prisma.InputJsonValue } });
    await db.outageMonitorState.update({ where: { id: state.id }, data: { openOutageId: incident.id } });
    await db.auditLog.create({ data: { tenantId: observation.tenantId, actorType: "SYSTEM", action: "OUTAGE_AUTOMATICALLY_DETECTED", resourceType: "OutageIncident", resourceId: incident.id, metadata: { routerId: router.id, classification, confidence: "LOW" } } });
    return;
  }

  if (!state.openOutageId || state.consecutiveSuccesses < recoveryThreshold) return;
  const incident = await db.outageIncident.findFirst({ where: { id: state.openOutageId, tenantId: observation.tenantId, status: "OPEN" } });
  if (!incident) {
    await db.outageMonitorState.update({ where: { id: state.id }, data: { openOutageId: null } });
    return;
  }
  const uptimeReset = observation.uptimeSeconds != null && previousState?.lastObservedUptimeSeconds != null && observation.uptimeSeconds < previousState.lastObservedUptimeSeconds;
  const routerBootEstimatedAt = observation.uptimeSeconds == null
    ? null
    : new Date(observation.observedAt.getTime() - Number(observation.uptimeSeconds) * 1000).toISOString();
  const evidence = {
    ...objectValue(incident.evidence),
    firstSuccessfulRecoveryPollAt: observation.observedAt.toISOString(),
    recoveryThreshold,
    uptimeResetObserved: uptimeReset,
    routerReportedUptimeSeconds: observation.uptimeSeconds?.toString() ?? null,
    routerBootEstimatedAt,
    recoveryAuditEvent: "OUTAGE_RECOVERY_OBSERVED",
  };
  await db.$transaction([
    db.outageIncident.update({ where: { id: incident.id }, data: { restoredAt: observation.observedAt, durationSeconds: secondsBetween(incident.startedAt, observation.observedAt), estimatedEnd: false, status: "RESTORED", classification: uptimeReset ? "ROUTER_UNAVAILABLE" : incident.classification, category: uptimeReset ? "ROUTER_OFFLINE" : incident.category, confidence: uptimeReset ? "MEDIUM" : incident.confidence, evidence } }),
    db.outageMonitorState.update({ where: { id: state.id }, data: { openOutageId: null, firstFailureAt: null } }),
    db.auditLog.create({ data: { tenantId: observation.tenantId, actorType: "SYSTEM", action: "OUTAGE_RECOVERY_OBSERVED", resourceType: "OutageIncident", resourceId: incident.id, metadata: { routerId: router.id, administratorReviewRequired: true, uptimeReset } } }),
  ]);
}

function failureLabel(input: Observation) {
  if (!input.routerReachable) return "Router management poll failed";
  if (input.hotspotAvailable === false) return "Router is reachable but no operational HotSpot server was observed";
  if (input.wanReachable === false) return "Router is reachable but the configured upstream probe failed";
  return "Unknown monitoring failure";
}

function objectValue(value: unknown) {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function numberValue(value: unknown, fallback: number) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}
