"use server";

import { createHash, randomUUID } from "node:crypto";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { requireTenantPermission } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { calculateRecommendedCompensation, parsePolicy, secondsBetween } from "@/lib/compensation";

const OUTAGE_PATH = "/admin/operations/outages";
const allowedCategories = new Set(["POWER_FAILURE", "ROUTER_OFFLINE", "INTERNET_UPLINK_FAILURE", "HOTSPOT_SERVICE_FAILURE", "PLANNED_MAINTENANCE", "OTHER_SERVICE_INTERRUPTION"]);
const allowedClassifications = new Set(["ROUTER_UNAVAILABLE", "UPSTREAM_INTERNET_UNAVAILABLE", "HOTSPOT_UNAVAILABLE", "CONNECTOR_UNAVAILABLE", "UNKNOWN"]);

export async function createOutage(formData: FormData) {
  const admin = await requireTenantPermission("outages.manage");
  const siteId = String(formData.get("siteId") ?? "");
  const routerId = String(formData.get("routerId") ?? "") || null;
  const site = await db.site.findFirst({ where: { id: siteId, tenantId: admin.tenantId } });
  if (!site) redirect(`${OUTAGE_PATH}?error=${encodeURIComponent("Select an authorized site")}`);
  const router = routerId ? await db.router.findFirst({ where: { id: routerId, tenantId: admin.tenantId, siteId } }) : null;
  if (routerId && !router) redirect(`${OUTAGE_PATH}?error=${encodeURIComponent("The router does not belong to the selected site")}`);
  const startedAt = siteLocalDateTime(String(formData.get("startedAt") ?? ""), site.timezone);
  const restoredValue = String(formData.get("restoredAt") ?? "");
  const restoredAt = restoredValue ? siteLocalDateTime(restoredValue, site.timezone) : null;
  if (!startedAt || (restoredValue && !restoredAt)) redirect(`${OUTAGE_PATH}?error=${encodeURIComponent("Enter valid outage timestamps")}`);
  if (restoredAt && restoredAt <= startedAt) redirect(`${OUTAGE_PATH}?error=${encodeURIComponent("Restoration must occur after the outage starts")}`);
  const category = String(formData.get("category") ?? "");
  const classification = String(formData.get("classification") ?? "UNKNOWN");
  if (!allowedCategories.has(category) || !allowedClassifications.has(classification)) redirect(`${OUTAGE_PATH}?error=${encodeURIComponent("Select a valid outage category and classification")}`);
  const adjustedMinutes = positiveNumber(formData.get("adjustedMinutes"));
  const reason = String(formData.get("reason") ?? "").trim();
  const evidenceSource = String(formData.get("evidenceSource") ?? "").trim();
  if (reason.length < 5 || evidenceSource.length < 3) redirect(`${OUTAGE_PATH}?error=${encodeURIComponent("Reason and evidence source are required")}`);
  const durationSeconds = restoredAt ? secondsBetween(startedAt, restoredAt) : null;
  const incident = await db.outageIncident.create({
    data: {
      tenantId: admin.tenantId,
      siteId,
      routerId,
      hotspotServerName: String(formData.get("hotspotServerName") ?? "").trim() || router?.hotspotServerName || null,
      category: category as never,
      classification: classification as never,
      status: "AWAITING_APPROVAL",
      confidence: "HIGH",
      startedAt,
      restoredAt,
      durationSeconds,
      adjustedDurationSeconds: adjustedMinutes == null ? null : Math.round(adjustedMinutes * 60),
      reason,
      evidenceSource,
      evidence: { recordedManually: true, timezone: site.timezone },
      internalNotes: String(formData.get("internalNotes") ?? "").trim() || null,
      createdById: admin.id,
    },
  });
  await audit({ tenantId: admin.tenantId, adminId: admin.id, actorType: "ADMIN", action: "OUTAGE_RECORDED", resourceType: "OutageIncident", resourceId: incident.id, metadata: { siteId, routerId, category, startedAt: startedAt.toISOString(), restoredAt: restoredAt?.toISOString() } });
  revalidatePath(OUTAGE_PATH);
  redirect(`${OUTAGE_PATH}/${incident.id}?notice=${encodeURIComponent("Outage recorded and awaiting approval")}`);
}

export async function updateOutage(formData: FormData) {
  const admin = await requireTenantPermission("outages.manage");
  const outageId = String(formData.get("outageId") ?? "");
  const incident = await db.outageIncident.findFirst({ where: { id: outageId, tenantId: admin.tenantId }, include: { site: true } });
  if (!incident) redirect(`${OUTAGE_PATH}?error=${encodeURIComponent("Outage not found")}`);
  if (["CANCELLED", "VERIFIED"].includes(incident.status)) redirect(`${OUTAGE_PATH}/${outageId}?error=${encodeURIComponent("Verified or cancelled incidents cannot be edited")}`);
  const startedAt = siteLocalDateTime(String(formData.get("startedAt") ?? ""), incident.site.timezone);
  const restoredValue = String(formData.get("restoredAt") ?? "");
  const restoredAt = restoredValue ? siteLocalDateTime(restoredValue, incident.site.timezone) : null;
  if (!startedAt || (restoredValue && !restoredAt) || (restoredAt && restoredAt <= startedAt)) redirect(`${OUTAGE_PATH}/${outageId}?error=${encodeURIComponent("Enter a valid outage window")}`);
  const adjustedMinutes = positiveNumber(formData.get("adjustedMinutes"));
  await db.outageIncident.update({ where: { id: outageId }, data: { startedAt, restoredAt, durationSeconds: restoredAt ? secondsBetween(startedAt, restoredAt) : null, adjustedDurationSeconds: adjustedMinutes == null ? null : Math.round(adjustedMinutes * 60), reason: String(formData.get("reason") ?? incident.reason).trim(), evidenceSource: String(formData.get("evidenceSource") ?? incident.evidenceSource).trim(), internalNotes: String(formData.get("internalNotes") ?? "").trim() || null, status: "AWAITING_APPROVAL", approvedAt: null, approvedById: null } });
  await audit({ tenantId: admin.tenantId, adminId: admin.id, actorType: "ADMIN", action: "OUTAGE_UPDATED", resourceType: "OutageIncident", resourceId: outageId });
  revalidatePath(`${OUTAGE_PATH}/${outageId}`);
  redirect(`${OUTAGE_PATH}/${outageId}?notice=${encodeURIComponent("Outage changes saved")}`);
}

export async function approveOutage(formData: FormData) {
  const admin = await requireTenantPermission("compensation.approve");
  const outageId = String(formData.get("outageId") ?? "");
  const incident = await db.outageIncident.findFirst({ where: { id: outageId, tenantId: admin.tenantId } });
  if (!incident || !incident.restoredAt) redirect(`${OUTAGE_PATH}/${outageId}?error=${encodeURIComponent("A restoration time is required before approval")}`);
  await db.outageIncident.update({ where: { id: outageId }, data: { status: "VERIFIED", confidence: "VERIFIED", approvedById: admin.id, approvedAt: new Date(), verifiedAt: new Date() } });
  await audit({ tenantId: admin.tenantId, adminId: admin.id, actorType: "ADMIN", action: "OUTAGE_VERIFIED", resourceType: "OutageIncident", resourceId: outageId });
  revalidatePath(OUTAGE_PATH);
  redirect(`${OUTAGE_PATH}/${outageId}?notice=${encodeURIComponent("Outage verified; compensation preview is now available")}`);
}

export async function recommendOutageCompensation(formData: FormData) {
  const admin = await requireTenantPermission("outages.manage");
  const outageId = String(formData.get("outageId") ?? "");
  const incident = await db.outageIncident.findFirst({ where: { id: outageId, tenantId: admin.tenantId }, include: { site: true } });
  if (!incident?.restoredAt || !["VERIFIED", "APPROVED", "RESTORED"].includes(incident.status)) redirect(`${OUTAGE_PATH}/${outageId}?error=${encodeURIComponent("Verify the restored outage before calculating compensation")}`);

  const overlaps = await db.outageIncident.findMany({ where: { tenantId: admin.tenantId, siteId: incident.siteId, status: { in: ["VERIFIED", "APPROVED", "RESTORED"] }, restoredAt: { not: null, gte: incident.startedAt }, startedAt: { lte: incident.restoredAt } }, orderBy: { startedAt: "asc" } });
  const outageIds = overlaps.map((item) => item.id).sort();
  const operationKey = `outage-policy:${createHash("sha256").update(outageIds.join(":" )).digest("hex").slice(0, 32)}`;
  const existing = await db.compensationOperation.findUnique({ where: { tenantId_idempotencyKey: { tenantId: admin.tenantId, idempotencyKey: operationKey } } });
  if (existing) redirect(`${OUTAGE_PATH}/compensations/${existing.id}?notice=${encodeURIComponent("Existing idempotent compensation preview opened")}`);
  const setting = await db.systemSetting.findUnique({ where: { tenantId_key: { tenantId: admin.tenantId, key: "outage.compensationPolicy" } } });
  const policy = parsePolicy(setting?.value);
  const rawPolicy = setting?.value && typeof setting.value === "object" && !Array.isArray(setting.value) ? setting.value as Record<string, unknown> : {};
  const selectedPlanIds = Array.isArray(rawPolicy.selectedPlanIds) ? rawPolicy.selectedPlanIds.map(String) : [];
  const subscriptions = await db.subscription.findMany({
    where: { tenantId: admin.tenantId, voucher: { router: { siteId: incident.siteId } }, status: { in: ["ACTIVE", "EXPIRED", "SUSPENDED"] }, ...(selectedPlanIds.length ? { planId: { in: selectedPlanIds } } : {}) },
    include: { customer: true, plan: true, voucher: true, hotspotSessions: { orderBy: { observedAt: "desc" }, take: 1 } },
  });
  const windows = overlaps.map((item) => ({ startedAt: item.startedAt, restoredAt: item.restoredAt!, category: item.category, classification: item.classification }));
  const previews = subscriptions.map((subscription) => {
    const result = calculateRecommendedCompensation({ entitlement: { startsAt: subscription.startsAt, expiresAt: subscription.expiresAt, timeLimitType: subscription.plan.timeLimitType, category: subscription.plan.category, activated: subscription.plan.activationPolicy === "FIRST_LOGIN" ? Boolean(subscription.voucher.activatedAt) : Boolean(subscription.voucher.provisionedAt), uptimeLimitSeconds: subscription.voucher.uptimeLimitSeconds, uptimeUsedSeconds: subscription.hotspotSessions[0]?.sessionSeconds ?? 0 }, windows, policy });
    return { subscription, result };
  }).filter((item) => item.result.eligible);
  if (!previews.length) redirect(`${OUTAGE_PATH}/${outageId}?error=${encodeURIComponent("No paid subscriptions satisfy the current compensation policy")}`);

  const operation = await db.$transaction(async (transaction) => {
    const created = await transaction.compensationOperation.create({ data: { tenantId: admin.tenantId, outageId, siteId: incident.siteId, routerId: incident.routerId, source: "OUTAGE_POLICY", status: "AWAITING_APPROVAL", reason: `Service-time restoration for ${incident.reason}`, selectionScope: { outageIds, policy: rawPolicy } as Prisma.InputJsonValue, totalCreditSeconds: previews.reduce((sum, item) => sum + item.result.creditSeconds, 0), idempotencyKey: operationKey, initiatedById: admin.id } });
    for (const { subscription, result } of previews) await transaction.compensationItem.create({ data: { tenantId: admin.tenantId, operationId: created.id, outageId, customerId: subscription.customerId, subscriptionId: subscription.id, voucherId: subscription.voucherId, status: "AWAITING_APPROVAL", entitlementModel: subscription.plan.category === "DATA_ONLY" ? "DATA_ONLY" : subscription.plan.timeLimitType, creditSeconds: result.creditSeconds, originalExpiresAt: subscription.expiresAt, proposedExpiresAt: result.proposedExpiresAt, originalUptimeLimitSeconds: subscription.voucher.uptimeLimitSeconds, proposedUptimeLimitSeconds: result.proposedUptimeLimitSeconds, existingUptimeSeconds: subscription.hotspotSessions[0]?.sessionSeconds ?? 0, routerAction: routerAction(subscription.plan.timeLimitType, result.proposedExpiresAt, result.proposedUptimeLimitSeconds), idempotencyKey: `${operationKey}:${subscription.id}` } });
    return created;
  });
  await audit({ tenantId: admin.tenantId, adminId: admin.id, actorType: "ADMIN", action: "OUTAGE_COMPENSATION_CALCULATED", resourceType: "CompensationOperation", resourceId: operation.id, metadata: { outageIds, eligibleCustomers: previews.length } });
  redirect(`${OUTAGE_PATH}/compensations/${operation.id}?notice=${encodeURIComponent("Compensation preview created; review every customer before approval")}`);
}

export async function createManualCompensation(formData: FormData) {
  const admin = await requireTenantPermission("outages.manage");
  const selections = formData.getAll("scopeSelection").map(String).filter(Boolean);
  const [selectedType, ...selectedId] = String(selections[0] ?? "").split(":");
  const scopeType = selectedType || String(formData.get("scopeType") ?? "SUBSCRIPTION");
  const scopeId = selectedId.join(":") || String(formData.get("scopeId") ?? "");
  const reason = String(formData.get("reason") ?? "").trim();
  const presetMinutes = positiveNumber(formData.get("presetMinutes")) ?? 0;
  const customMinutes = (positiveNumber(formData.get("customHours")) ?? 0) * 60 + (positiveNumber(formData.get("customMinutes")) ?? 0);
  const creditSeconds = Math.round((customMinutes || presetMinutes) * 60);
  const customExpiryValue = String(formData.get("customExpiry") ?? "").trim();
  if (reason.length < 5 || (creditSeconds <= 0 && !customExpiryValue)) redirect(`${OUTAGE_PATH}?error=${encodeURIComponent("A reason and positive compensation duration or expiry are required")}`);
  const selectedSubscriptions = selections.length
    ? (await Promise.all(selections.map((selection) => { const [type, ...id] = selection.split(":"); return findScopedSubscriptions(admin.tenantId, type, id.join(":")); }))).flat()
    : await findScopedSubscriptions(admin.tenantId, scopeType, scopeId);
  const subscriptions = [...new Map(selectedSubscriptions.map((item) => [item.id, item])).values()];
  if (!subscriptions.length) redirect(`${OUTAGE_PATH}?error=${encodeURIComponent("No provisioned paid subscriptions match that selection")}`);
  const siteId = subscriptions[0].voucher.router.siteId;
  if (subscriptions.some((item) => item.voucher.router.siteId !== siteId)) redirect(`${OUTAGE_PATH}?error=${encodeURIComponent("Create separate operations for subscriptions at different sites")}`);
  const site = await db.site.findFirstOrThrow({ where: { id: siteId, tenantId: admin.tenantId } });
  const customExpiry = customExpiryValue ? siteLocalDateTime(customExpiryValue, site.timezone) : null;
  if (customExpiryValue && !customExpiry) redirect(`${OUTAGE_PATH}?error=${encodeURIComponent("Enter a valid custom expiry in the site timezone")}`);
  const operationKey = `manual:${randomUUID()}`;
  const now = new Date();
  const previews = subscriptions.map((subscription) => {
    const accumulated = subscription.plan.timeLimitType === "ACCUMULATED_ONLINE_TIME";
    if (accumulated && customExpiry && creditSeconds <= 0) return null;
    const proposedExpiresAt = accumulated ? subscription.expiresAt : customExpiry ?? new Date(Math.max(subscription.expiresAt.getTime(), now.getTime()) + creditSeconds * 1000);
    const itemCreditSeconds = accumulated ? creditSeconds : customExpiry ? secondsBetween(subscription.expiresAt, customExpiry) : creditSeconds;
    if (itemCreditSeconds <= 0) return null;
    const proposedUptimeLimitSeconds = accumulated ? (subscription.voucher.uptimeLimitSeconds ?? subscription.plan.validitySeconds) + itemCreditSeconds : subscription.voucher.uptimeLimitSeconds;
    return { subscription, proposedExpiresAt, proposedUptimeLimitSeconds, itemCreditSeconds };
  }).filter((item): item is NonNullable<typeof item> => Boolean(item));
  if (!previews.length) redirect(`${OUTAGE_PATH}?error=${encodeURIComponent("The proposed expiry must extend the selected entitlements; online-time plans require a duration credit")}`);
  const operation = await db.$transaction(async (transaction) => {
    const created = await transaction.compensationOperation.create({ data: { tenantId: admin.tenantId, siteId, routerId: selections.length === 1 && scopeType === "ROUTER" ? scopeId : null, source: "MANUAL", status: "AWAITING_APPROVAL", reason, selectionScope: { selections: selections.length ? selections : [`${scopeType}:${scopeId}`], customExpiry: customExpiry?.toISOString() ?? null } as Prisma.InputJsonValue, totalCreditSeconds: previews.reduce((sum, item) => sum + item.itemCreditSeconds, 0), idempotencyKey: operationKey, initiatedById: admin.id } });
    for (const { subscription, proposedExpiresAt, proposedUptimeLimitSeconds, itemCreditSeconds } of previews) {
      await transaction.compensationItem.create({ data: { tenantId: admin.tenantId, operationId: created.id, customerId: subscription.customerId, subscriptionId: subscription.id, voucherId: subscription.voucherId, status: "AWAITING_APPROVAL", entitlementModel: subscription.plan.timeLimitType, creditSeconds: itemCreditSeconds, originalExpiresAt: subscription.expiresAt, proposedExpiresAt, originalUptimeLimitSeconds: subscription.voucher.uptimeLimitSeconds, proposedUptimeLimitSeconds, existingUptimeSeconds: subscription.hotspotSessions[0]?.sessionSeconds ?? 0, routerAction: routerAction(subscription.plan.timeLimitType, proposedExpiresAt, proposedUptimeLimitSeconds), idempotencyKey: `${operationKey}:${subscription.id}` } });
    }
    return created;
  });
  await audit({ tenantId: admin.tenantId, adminId: admin.id, actorType: "ADMIN", action: "MANUAL_COMPENSATION_PREVIEW_CREATED", resourceType: "CompensationOperation", resourceId: operation.id, metadata: { scopeType, scopeId, creditSeconds, customExpiry: customExpiry?.toISOString(), count: previews.length, reason } });
  redirect(`${OUTAGE_PATH}/compensations/${operation.id}?notice=${encodeURIComponent("Manual compensation preview created; approval is still required")}`);
}

export async function approveCompensation(formData: FormData) {
  const admin = await requireTenantPermission("compensation.approve");
  const operationId = String(formData.get("operationId") ?? "");
  const operation = await db.compensationOperation.findFirst({ where: { id: operationId, tenantId: admin.tenantId }, include: { items: true } });
  if (!operation || !["DRAFT", "AWAITING_APPROVAL", "RETRY_REQUIRED", "VERIFICATION_FAILED"].includes(operation.status)) redirect(`${OUTAGE_PATH}/compensations/${operationId}?error=${encodeURIComponent("This compensation cannot be approved in its current state")}`);
  const setting = await db.systemSetting.findUnique({ where: { tenantId_key: { tenantId: admin.tenantId, key: "outage.compensationPolicy" } } });
  const approvalPolicy = setting?.value && typeof setting.value === "object" && !Array.isArray(setting.value) ? setting.value as Record<string, unknown> : {};
  if (approvalPolicy.requireSeparateApprover === true && operation.initiatedById === admin.id) redirect(`${OUTAGE_PATH}/compensations/${operationId}?error=${encodeURIComponent("Policy requires a different administrator to approve this compensation")}`);
  const thresholdSeconds = Number(approvalPolicy.ownerApprovalThresholdMinutes ?? 0) * 60;
  if (thresholdSeconds > 0 && operation.items.some((item) => item.creditSeconds > thresholdSeconds) && !["OWNER", "ADMINISTRATOR"].includes(admin.tenantRole) && admin.platformRole !== "SUPER_ADMIN") redirect(`${OUTAGE_PATH}/compensations/${operationId}?error=${encodeURIComponent("This credit exceeds the configured threshold and requires an ISP owner or administrator")}`);
  await db.$transaction(async (transaction) => {
    await transaction.compensationOperation.update({ where: { id: operationId }, data: { status: "PENDING_ROUTER_SYNCHRONIZATION", approvedById: admin.id, approvedAt: new Date(), lastError: null } });
    await transaction.compensationItem.updateMany({ where: { operationId, status: { not: "APPLIED" } }, data: { status: "PENDING_ROUTER_SYNCHRONIZATION", lastError: null } });
    await transaction.job.upsert({ where: { tenantId_uniqueKey: { tenantId: admin.tenantId, uniqueKey: `apply-compensation:${operationId}` } }, update: { status: "PENDING", runAt: new Date(), attempts: 0, lastError: null, lockedAt: null, lockedBy: null }, create: { tenantId: admin.tenantId, type: "APPLY_COMPENSATION", uniqueKey: `apply-compensation:${operationId}`, payload: { operationId } } });
  });
  await audit({ tenantId: admin.tenantId, adminId: admin.id, actorType: "ADMIN", action: "COMPENSATION_APPROVED", resourceType: "CompensationOperation", resourceId: operationId, metadata: { items: operation.items.length } });
  revalidatePath(`${OUTAGE_PATH}/compensations/${operationId}`);
  redirect(`${OUTAGE_PATH}/compensations/${operationId}?notice=${encodeURIComponent("Approved compensation queued for RouterOS synchronization")}`);
}

export async function cancelCompensation(formData: FormData) {
  const admin = await requireTenantPermission("compensation.approve");
  const operationId = String(formData.get("operationId") ?? "");
  const operation = await db.compensationOperation.findFirst({ where: { id: operationId, tenantId: admin.tenantId } });
  if (!operation || ["APPLIED", "CANCELLED", "REVERSED"].includes(operation.status)) redirect(`${OUTAGE_PATH}/compensations/${operationId}?error=${encodeURIComponent("Applied compensation cannot be silently cancelled")}`);
  await db.$transaction([db.compensationOperation.update({ where: { id: operationId }, data: { status: "CANCELLED", cancelledAt: new Date() } }), db.compensationItem.updateMany({ where: { operationId, status: { not: "APPLIED" } }, data: { status: "CANCELLED" } }), db.job.updateMany({ where: { tenantId: admin.tenantId, uniqueKey: `apply-compensation:${operationId}`, status: { in: ["PENDING", "FAILED"] } }, data: { status: "DEAD", lastError: "Cancelled by administrator" } })]);
  await audit({ tenantId: admin.tenantId, adminId: admin.id, actorType: "ADMIN", action: "COMPENSATION_CANCELLED", resourceType: "CompensationOperation", resourceId: operationId });
  redirect(`${OUTAGE_PATH}/compensations/${operationId}?notice=${encodeURIComponent("Unapplied compensation cancelled")}`);
}

export async function saveOutageSettings(formData: FormData) {
  const admin = await requireTenantPermission("outages.manage");
  const policy = { activatedBeforeOutageOnly: formData.get("activatedBeforeOutageOnly") === "on", includeNeverActivated: formData.get("includeNeverActivated") === "on", includePlannedMaintenance: formData.get("includePlannedMaintenance") === "on", compensateExpiredDuringOutage: formData.get("compensateExpiredDuringOutage") === "on", requireSeparateApprover: formData.get("requireSeparateApprover") === "on", ownerApprovalThresholdMinutes: positiveNumber(formData.get("ownerApprovalThresholdMinutes")) ?? 0, minimumOutageMinutes: positiveNumber(formData.get("minimumOutageMinutes")) ?? 30, goodwillMinutes: positiveNumber(formData.get("goodwillMinutes")) ?? 0, selectedPlanIds: formData.getAll("selectedPlanIds").map(String).filter(Boolean) };
  const monitoring = { enabled: formData.get("monitoringEnabled") === "on", failureThreshold: Math.max(2, positiveNumber(formData.get("failureThreshold")) ?? 3), recoveryThreshold: Math.max(1, positiveNumber(formData.get("recoveryThreshold")) ?? 1), externalHeartbeatEnabled: false, approvalRequired: true };
  await db.$transaction([db.systemSetting.upsert({ where: { tenantId_key: { tenantId: admin.tenantId, key: "outage.compensationPolicy" } }, update: { value: policy }, create: { tenantId: admin.tenantId, key: "outage.compensationPolicy", value: policy } }), db.systemSetting.upsert({ where: { tenantId_key: { tenantId: admin.tenantId, key: "outage.monitoring" } }, update: { value: monitoring }, create: { tenantId: admin.tenantId, key: "outage.monitoring", value: monitoring } })]);
  await audit({ tenantId: admin.tenantId, adminId: admin.id, actorType: "ADMIN", action: "OUTAGE_SETTINGS_UPDATED", resourceType: "SystemSetting", metadata: { policy, monitoring } });
  revalidatePath(OUTAGE_PATH);
  redirect(`${OUTAGE_PATH}?notice=${encodeURIComponent("Outage monitoring and compensation policy saved")}`);
}

async function findScopedSubscriptions(tenantId: string, scopeType: string, scopeId: string) {
  const where: Prisma.SubscriptionWhereInput = { tenantId, status: { in: ["ACTIVE", "EXPIRED", "SUSPENDED"] }, voucher: { provisionedAt: { not: null } } };
  if (scopeType === "SUBSCRIPTION") where.id = scopeId;
  else if (scopeType === "CUSTOMER") where.customerId = scopeId;
  else if (scopeType === "PLAN") where.planId = scopeId;
  else if (scopeType === "ROUTER") where.voucher = { provisionedAt: { not: null }, routerId: scopeId };
  else if (scopeType === "SITE") where.voucher = { provisionedAt: { not: null }, router: { siteId: scopeId } };
  else if (scopeType === "HOTSPOT") where.voucher = { provisionedAt: { not: null }, router: { hotspotServerName: scopeId } };
  else return [];
  return db.subscription.findMany({ where, include: { customer: true, plan: true, voucher: { include: { router: true } }, hotspotSessions: { orderBy: { observedAt: "desc" }, take: 1 } }, orderBy: { createdAt: "desc" }, take: 1000 });
}

function routerAction(timeLimitType: string, proposedExpiresAt: Date, proposedUptimeLimitSeconds: number | null | undefined) {
  return timeLimitType === "ACCUMULATED_ONLINE_TIME" ? { action: "SET_LIMIT_UPTIME", proposedUptimeLimitSeconds } : { action: "MOVE_EXPIRY_SCHEDULER", proposedExpiresAt: proposedExpiresAt.toISOString() };
}

function positiveNumber(value: FormDataEntryValue | null) {
  if (value == null || String(value).trim() === "") return null;
  const number = Number(value ?? "");
  return Number.isFinite(number) && number >= 0 ? number : null;
}

function siteLocalDateTime(value: string, timeZone: string) {
  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/);
  if (!match) return null;
  const wanted = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]), Number(match[4]), Number(match[5]), Number(match[6] ?? 0));
  let candidate = wanted;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const parts = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }).formatToParts(new Date(candidate));
    const part = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find((item) => item.type === type)?.value ?? 0);
    const observed = Date.UTC(part("year"), part("month") - 1, part("day"), part("hour"), part("minute"), part("second"));
    candidate += wanted - observed;
  }
  const result = new Date(candidate);
  return Number.isNaN(result.getTime()) ? null : result;
}
