import { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { RouterOsClient, parseRouterOsDurationSeconds } from "@/lib/routeros";
import { routerWithCredential } from "@/lib/router-credentials";
import { deliverCompensationEmail } from "@/lib/email";

export async function applyCompensationOperation(operationId: string, tenantId: string) {
  const operation = await db.compensationOperation.findFirst({ where: { id: operationId, tenantId }, include: { items: { orderBy: { createdAt: "asc" } } } });
  if (!operation) throw new Error("Compensation operation not found");
  if (operation.status === "APPLIED") return operation;
  if (!operation.approvedAt || !operation.approvedById || !["APPROVED", "PENDING_ROUTER_SYNCHRONIZATION", "APPLYING", "RETRY_REQUIRED", "VERIFICATION_FAILED"].includes(operation.status)) throw new Error("Compensation is not approved for application");
  await db.compensationOperation.update({ where: { id: operation.id }, data: { status: "APPLYING", lastError: null } });
  const failures: string[] = [];
  const selectionScope = operation.selectionScope && typeof operation.selectionScope === "object" && !Array.isArray(operation.selectionScope) ? operation.selectionScope as Record<string, unknown> : {};
  const exactExpiryOperation = Boolean(selectionScope.customExpiry);

  for (const listedItem of operation.items) {
    if (listedItem.status === "APPLIED") continue;
    await db.compensationItem.update({ where: { id: listedItem.id }, data: { status: "APPLYING", lastError: null } });
    try {
      const item = await db.compensationItem.findFirstOrThrow({
        where: { id: listedItem.id, tenantId },
        include: { subscription: { include: { plan: true } }, voucher: { include: { router: true } } },
      });
      const client = new RouterOsClient(await routerWithCredential(item.voucher.routerId, tenantId, "PROVISIONING"));
      let verification: Record<string, unknown>;
      let effectiveExpiry = item.proposedExpiresAt;
      let effectiveUptimeLimit = item.proposedUptimeLimitSeconds;

      if (item.entitlementModel === "ACCUMULATED_ONLINE_TIME") {
        const liveUser = await client.getManagedHotspotUser(item.voucher.username, item.voucherId);
        const liveLimit = parseRouterOsDurationSeconds(String(liveUser["limit-uptime"] ?? "")) || item.voucher.uptimeLimitSeconds || item.subscription.plan.validitySeconds;
        const compensationMarker = `comp:${item.id}`;
        effectiveUptimeLimit = String(liveUser.comment ?? "").includes(compensationMarker)
          ? liveLimit
          : liveLimit === item.originalUptimeLimitSeconds
            ? (item.proposedUptimeLimitSeconds ?? liveLimit + item.creditSeconds)
            : liveLimit + item.creditSeconds;
        const verified = await client.extendHotspotUserUptime({ username: item.voucher.username, voucherId: item.voucherId, limitUptimeSeconds: effectiveUptimeLimit, compensationKey: item.id });
        verification = { action: "SET_LIMIT_UPTIME", routerUserId: verified[".id"], previousLimitUptime: liveUser["limit-uptime"], existingUptime: liveUser.uptime, limitUptime: verified["limit-uptime"], verifiedAt: new Date().toISOString() };
      } else {
        if (!effectiveExpiry) throw new Error("Calendar compensation is missing its proposed expiry");
        const originalMatches = item.originalExpiresAt?.getTime() === item.subscription.expiresAt.getTime();
        if (!originalMatches) effectiveExpiry = exactExpiryOperation
          ? new Date(Math.max(item.subscription.expiresAt.getTime(), effectiveExpiry.getTime()))
          : new Date(item.subscription.expiresAt.getTime() + item.creditSeconds * 1000);
        const verified = await client.renewHotspotUser({ username: item.voucher.username, profile: item.subscription.plan.routerProfileName, sharedUsers: item.subscription.simultaneousDevices, downloadKbps: item.subscription.downloadKbps, uploadKbps: item.subscription.uploadKbps, totalQuotaBytes: item.subscription.quotaBytes, expiresAt: effectiveExpiry, voucherId: item.voucherId });
        verification = { action: "MOVE_EXPIRY_SCHEDULER", routerUserId: verified[".id"], disabled: verified.disabled, expiresAt: effectiveExpiry.toISOString(), quotaPreserved: item.subscription.quotaBytes.toString(), verifiedAt: new Date().toISOString() };
      }

      await db.$transaction([
        db.subscription.update({ where: { id: item.subscriptionId }, data: { status: "ACTIVE", ...(item.entitlementModel === "ACCUMULATED_ONLINE_TIME" ? {} : { expiresAt: effectiveExpiry! }) } }),
        db.voucher.update({ where: { id: item.voucherId }, data: { status: "ACTIVE", lastError: null, ...(item.entitlementModel === "ACCUMULATED_ONLINE_TIME" ? { uptimeLimitSeconds: effectiveUptimeLimit } : {}) } }),
        db.compensationItem.update({ where: { id: item.id }, data: { status: "APPLIED", proposedExpiresAt: effectiveExpiry, proposedUptimeLimitSeconds: effectiveUptimeLimit, verification: verification as Prisma.InputJsonValue, appliedAt: new Date(), lastError: null } }),
        db.auditLog.create({ data: { tenantId, actorType: "SYSTEM", action: "COMPENSATION_APPLIED", resourceType: "CompensationItem", resourceId: item.id, metadata: { operationId, subscriptionId: item.subscriptionId, voucherId: item.voucherId, creditSeconds: item.creditSeconds, verification } as Prisma.InputJsonValue } }),
      ]);

      try {
        await deliverCompensationEmail({ tenantId, compensationItemId: item.id });
        await db.compensationItem.update({ where: { id: item.id }, data: { notificationStatus: "SENT", notificationError: null } });
      } catch (error) {
        await db.compensationItem.update({ where: { id: item.id }, data: { notificationStatus: "FAILED", notificationError: messageOf(error) } });
      }
    } catch (error) {
      const message = messageOf(error);
      failures.push(`${listedItem.id}: ${message}`);
      await db.compensationItem.update({ where: { id: listedItem.id }, data: { status: "RETRY_REQUIRED", lastError: message } });
    }
  }

  if (failures.length) {
    const message = failures.join("; ").slice(0, 2000);
    await db.compensationOperation.update({ where: { id: operation.id }, data: { status: "RETRY_REQUIRED", lastError: message } });
    throw new Error(message);
  }
  await db.compensationOperation.update({ where: { id: operation.id }, data: { status: "APPLIED", appliedAt: new Date(), lastError: null } });
  return db.compensationOperation.findUniqueOrThrow({ where: { id: operation.id }, include: { items: true } });
}

function messageOf(error: unknown) {
  return (error instanceof Error ? error.message : String(error)).slice(0, 2000);
}
