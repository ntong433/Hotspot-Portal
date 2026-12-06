import { JobType, OrderStatus, PaymentStatus, Prisma, SubscriptionStatus, VoucherStatus } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { coreEnv, n8nVoucherWebhookConfigured } from "@/lib/env";
import { decryptSecret, encryptSecret, generateVoucherPassword } from "@/lib/crypto";
import { slugifyName } from "@/lib/validation";
import { getNetworkAdapter } from "@/lib/adapters/network/registry";
import { hasCapability } from "@/lib/network/capabilities";
import { routerWithCredential } from "@/lib/router-credentials";
import { verifyPaystackTransaction } from "@/lib/paystack";
import { defersUntilFirstLogin } from "@/lib/subscription-activation";

export function computeRenewalTargets(input: {
  now: Date;
  previousExpiresAt: Date;
  previousQuotaBytes: bigint;
  existingUptimeLimitSeconds: number | null | undefined;
  planDataBytes: bigint;
  planValiditySeconds: number;
  planValidityDays: number;
  timeLimitType: "ELAPSED_VALIDITY" | "ACCUMULATED_ONLINE_TIME";
}) {
  const validitySecs = input.planValiditySeconds > 0
    ? input.planValiditySeconds
    : Math.max(1, input.planValidityDays) * 86400;
  const extensionBase = input.previousExpiresAt > input.now ? input.previousExpiresAt : input.now;
  const newExpiresAt = new Date(extensionBase.getTime() + validitySecs * 1000);
  const newQuotaBytes = input.previousQuotaBytes + input.planDataBytes;
  const limitUptimeSeconds = input.timeLimitType === "ACCUMULATED_ONLINE_TIME"
    ? (input.existingUptimeLimitSeconds ?? 0) + validitySecs
    : undefined;
  return { validitySecs, newExpiresAt, newQuotaBytes, limitUptimeSeconds };
}

export async function verifyPaymentReference(tenantId: string, reference: string) {
  const payment = await db.payment.findFirstOrThrow({ where: { tenantId, providerReference: reference } });
  const result = await verifyPaystackTransaction(tenantId, reference, payment.merchantCredentialId);
  return acceptVerifiedPayment({ tenantId, reference, providerId: String(result.id), amountKobo: result.amount, currency: result.currency, status: result.status, channel: result.channel, paidAt: result.paid_at ? new Date(result.paid_at) : undefined, raw: result });
}

export async function acceptVerifiedPayment(input: { tenantId: string; reference: string; providerId: string; amountKobo: number; currency: string; status: string; channel?: string; paidAt?: Date; raw: Prisma.InputJsonValue }) {
  return db.$transaction(async (transaction) => {
    const payment = await transaction.payment.findFirst({ where: { tenantId: input.tenantId, providerReference: input.reference }, include: { order: true } });
    if (!payment) throw new Error("Payment reference is not recognized");
    if (payment.amountKobo !== input.amountKobo || payment.order.amountKobo !== input.amountKobo) throw new Error("Paystack amount does not match the order");
    if (input.currency !== "NGN" || payment.currency !== input.currency) throw new Error("Paystack currency does not match the order");
    if (input.status !== "success") throw new Error(`Payment is not successful (${input.status})`);

    if (payment.status !== PaymentStatus.SUCCESS) await transaction.payment.update({
      where: { id: payment.id },
      data: { status: PaymentStatus.SUCCESS, providerId: input.providerId, channel: input.channel, paidAt: input.paidAt, verifiedAt: new Date(), rawVerification: input.raw },
    });
    if (payment.order.status !== OrderStatus.FULFILLED) {
      if (payment.order.status === OrderStatus.PENDING_PAYMENT || payment.order.status === OrderStatus.FAILED) await transaction.order.update({ where: { id: payment.orderId }, data: { status: OrderStatus.PAID_PENDING_PROVISIONING, failureReason: null } });
      const uniqueKey = `provision:${payment.orderId}`;
      const job = await transaction.job.findUnique({ where: { tenantId_uniqueKey: { tenantId: payment.tenantId, uniqueKey } } });
      if (!job) await transaction.job.create({ data: { tenantId: payment.tenantId, type: JobType.PROVISION_VOUCHER, orderId: payment.orderId, uniqueKey, payload: { orderId: payment.orderId } } });
      else if (["FAILED", "DEAD"].includes(job.status)) await transaction.job.update({ where: { id: job.id }, data: { status: "PENDING", runAt: new Date(), lastError: null, lockedAt: null, lockedBy: null, attempts: 0 } });
    }
    return payment.orderId;
  });
}

export async function selectProvisioningRouter(tenantId: string, targetSiteId?: string | null) {
  return db.router.findFirst({
    where: {
      tenantId,
      status: { in: ["ONLINE", "DEGRADED"] },
      capabilities: { has: "HOTSPOT_GATEWAY" },
      ...(targetSiteId ? { siteId: targetSiteId } : {}),
    },
    orderBy: { lastSeenAt: "desc" },
  });
}

export async function provisionOrder(orderId: string, tenantId: string) {
  const order = await db.order.findFirst({
    where: { id: orderId, tenantId },
    include: { customer: true, plan: true, voucher: { include: { subscription: true } }, payments: true },
  });
  if (!order) throw new Error("Order not found");
  if (!order.payments.some((payment) => payment.status === PaymentStatus.SUCCESS)) throw new Error("Order has no independently verified successful payment");
  if (order.renewalOfId) return renewOrder(order.id, tenantId);
  if (order.status === OrderStatus.FULFILLED && order.voucher?.status === VoucherStatus.ACTIVE) return order.voucher;

  const targetSiteId = order.plan.siteId ?? order.customer.siteId ?? null;
  const router = order.voucher
    ? await db.router.findUnique({ where: { id: order.voucher.routerId } })
    : await selectProvisioningRouter(order.tenantId, targetSiteId);
  if (!router) throw new Error("No connected HotSpot gateway router is available; order remains Pending Provisioning");
  if (!hasCapability(router, "HOTSPOT_GATEWAY")) {
    throw new Error(`Router '${router.name}' does not have HOTSPOT_GATEWAY capability`);
  }

  return executeVoucherProvisioning(order, router.id, { notifyCustomer: true, auditAction: "VOUCHER_PROVISIONED" });
}

export async function provisionAdminOrder(orderId: string, tenantId: string) {
  const order = await db.order.findFirst({
    where: { id: orderId, tenantId },
    include: { customer: true, plan: true, voucher: { include: { subscription: true } }, payments: true },
  });
  if (!order) throw new Error("Admin voucher order not found");
  if (!order.reference.startsWith("ADMIN-VOUCH-") && !order.reference.startsWith("BATCH-ORD-")) {
    throw new Error("Order is not an authorized admin-issued voucher order");
  }
  if (order.status === OrderStatus.FULFILLED && order.voucher?.status === VoucherStatus.ACTIVE) return order.voucher;

  const targetSiteId = order.plan.siteId ?? order.customer.siteId ?? null;
  const router = order.voucher
    ? await db.router.findUnique({ where: { id: order.voucher.routerId } })
    : await selectProvisioningRouter(order.tenantId, targetSiteId);
  if (!router) throw new Error("No connected HotSpot gateway router is available for admin voucher provisioning");
  if (!hasCapability(router, "HOTSPOT_GATEWAY")) {
    throw new Error(`Router '${router.name}' does not have HOTSPOT_GATEWAY capability`);
  }
  if (router.status === "OFFLINE") throw new Error(router.lastError || "Target router is currently offline");

  const isWalkIn = order.customer.email.endsWith("@jaytech.internal") || order.customer.phone === "+2348000000000";
  return executeVoucherProvisioning(order, router.id, {
    notifyCustomer: !isWalkIn && !order.reference.startsWith("BATCH-ORD-"),
    auditAction: "ADMIN_VOUCHER_PROVISIONED",
  });
}

async function executeVoucherProvisioning(
  order: Prisma.OrderGetPayload<{ include: { customer: true; plan: true; voucher: { include: { subscription: true } }; payments: true } }>,
  routerId: string,
  options: { notifyCustomer: boolean; auditAction: string },
) {
  const existingSubscription = order.voucher?.subscription;
  const voucher = order.voucher ?? await reserveVoucher(order, routerId);
  await db.$transaction([
    db.voucher.update({ where: { id: voucher.id }, data: { status: VoucherStatus.PROVISIONING, lastError: null } }),
    db.order.update({ where: { id: order.id }, data: { status: OrderStatus.PROVISIONING, failureReason: null } }),
  ]);

  const password = decryptSecret(voucher.encryptedPassword, coreEnv().CREDENTIAL_ENCRYPTION_KEY);
  const startsAt = existingSubscription?.startsAt ?? new Date();
  const validitySecs = (order.plan.validitySeconds && order.plan.validitySeconds > 0)
    ? order.plan.validitySeconds
    : Math.max(1, order.plan.validityDays) * 86400;
  const expiresAt = existingSubscription?.expiresAt ?? new Date(startsAt.getTime() + validitySecs * 1000);
  const limitUptimeSeconds = order.plan.timeLimitType === "ACCUMULATED_ONLINE_TIME" ? validitySecs : undefined;
  const deferredActivation = defersUntilFirstLogin(order.plan);
  const subscriptionStatus = deferredActivation ? SubscriptionStatus.PENDING : SubscriptionStatus.ACTIVE;
  const provisioningRouter = await routerWithCredential(routerId, order.tenantId, "PROVISIONING");
  const adapter = getNetworkAdapter(provisioningRouter.vendorType ?? provisioningRouter.manufacturer ?? "MIKROTIK");
  const created = await adapter.provisionHotspotUser(provisioningRouter, {
    username: voucher.username,
    password,
    profile: order.plan.routerProfileName,
    sharedUsers: order.plan.simultaneousDevices,
    downloadKbps: order.plan.downloadKbps,
    uploadKbps: order.plan.uploadKbps,
    quotaBytes: order.plan.dataBytes,
    expiresAt,
    limitUptimeSeconds,
    enforceCalendarExpiry: order.plan.timeLimitType === "ELAPSED_VALIDITY" && !deferredActivation,
    pendingFirstLogin: deferredActivation,
    voucherId: voucher.id,
  });
  const [emailEnabled, activeNotificationConfigs] = options.notifyCustomer
    ? await Promise.all([
        db.tenantEmailCredential.findUnique({ where: { tenantId: order.tenantId }, select: { enabled: true } }),
        db.notificationProviderConfig.findMany({
          where: { tenantId: order.tenantId, isActive: true },
          select: { channel: true },
        }),
      ])
    : [null, []];
  const configuredChannels = new Set(activeNotificationConfigs.map((item) => item.channel));
  const shouldSendEmail = Boolean(options.notifyCustomer && (configuredChannels.has("EMAIL") || emailEnabled?.enabled));
  const shouldSendWhatsApp = Boolean(
    options.notifyCustomer && (configuredChannels.has("WHATSAPP") || n8nVoucherWebhookConfigured()),
  );
  const shouldSendSms = Boolean(options.notifyCustomer && configuredChannels.has("SMS"));

  await db.$transaction(async (transaction) => {
    await transaction.subscription.upsert({
      where: { voucherId: voucher.id },
      update: { status: subscriptionStatus },
      create: {
        tenantId: order.tenantId,
        customerId: order.customerId,
        planId: order.planId,
        voucherId: voucher.id,
        status: subscriptionStatus,
        startsAt,
        expiresAt,
        quotaBytes: order.plan.dataBytes,
        downloadKbps: order.plan.downloadKbps,
        uploadKbps: order.plan.uploadKbps,
        simultaneousDevices: order.plan.simultaneousDevices,
      },
    });
    await transaction.voucher.update({ where: { id: voucher.id }, data: { status: VoucherStatus.ACTIVE, routerUserId: created.externalId, provisionedAt: new Date(), activatedAt: deferredActivation ? null : startsAt, lastError: null, uptimeLimitSeconds: limitUptimeSeconds } });
    await transaction.order.update({ where: { id: order.id }, data: { status: OrderStatus.FULFILLED, fulfilledAt: new Date(), failureReason: null } });
    if (shouldSendEmail) {
      await transaction.job.upsert({
        where: { tenantId_uniqueKey: { tenantId: order.tenantId, uniqueKey: `voucher-email:${voucher.id}:initial` } },
        update: {},
        create: { tenantId: order.tenantId, type: JobType.SEND_VOUCHER_EMAIL, uniqueKey: `voucher-email:${voucher.id}:initial`, payload: { voucherId: voucher.id, uniqueKey: `voucher-email:${voucher.id}:initial` } },
      });
    }
    if (shouldSendWhatsApp) {
      const uniqueKey = `voucher-whatsapp:${voucher.id}:initial`;
      await transaction.job.upsert({
        where: { tenantId_uniqueKey: { tenantId: order.tenantId, uniqueKey } },
        update: {},
        create: { tenantId: order.tenantId, type: JobType.SEND_VOUCHER_WHATSAPP, uniqueKey, payload: { voucherId: voucher.id, uniqueKey } },
      });
    }
    if (shouldSendSms) {
      const uniqueKey = `voucher-sms:${voucher.id}:initial`;
      await transaction.job.upsert({
        where: { tenantId_uniqueKey: { tenantId: order.tenantId, uniqueKey } },
        update: {},
        create: { tenantId: order.tenantId, type: JobType.SEND_VOUCHER_SMS, uniqueKey, payload: { voucherId: voucher.id, uniqueKey } },
      });
    }
    await transaction.auditLog.create({ data: { tenantId: order.tenantId, actorType: "SYSTEM", action: options.auditAction, resourceType: "Voucher", resourceId: voucher.id, metadata: { orderId: order.id, username: voucher.username } } });
  });
  return db.voucher.findUniqueOrThrow({ where: { id: voucher.id } });
}

async function renewOrder(orderId: string, tenantId: string) {
  const order = await db.order.findFirstOrThrow({
    where: { id: orderId, tenantId },
    include: { plan: true, payments: true, renewalRecord: true, renewalOf: { include: { voucher: { include: { router: true } } } } },
  });
  if (!order.renewalOf || !order.renewalOfId) throw new Error("Renewal subscription is missing");
  const subscriptionId = order.renewalOfId;
  if (!order.payments.some((payment) => payment.status === PaymentStatus.SUCCESS)) throw new Error("Renewal has no verified payment");
  if (order.renewalRecord && order.status === OrderStatus.FULFILLED) return order.renewalOf.voucher;

  // Phase 1: Short DB transaction to serialize concurrent renewals and freeze
  // exact renewal targets BEFORE performing any external RouterOS HTTP I/O.
  const intent = await db.$transaction(async (transaction) => {
    await transaction.$queryRaw`SELECT "id" FROM "Subscription" WHERE "id" = ${subscriptionId} FOR UPDATE`;
    const otherInFlight = await transaction.order.findFirst({
      where: { renewalOfId: subscriptionId, id: { not: orderId }, status: OrderStatus.PROVISIONING },
      select: { id: true },
    });
    if (otherInFlight) {
      throw new Error("Another renewal for this subscription is currently synchronizing with RouterOS; retrying shortly");
    }

    const currentOrder = await transaction.order.findUniqueOrThrow({ where: { id: orderId } });
    const existingRecord = await transaction.subscriptionRenewal.findUnique({ where: { orderId } });
    const subscription = await transaction.subscription.findUniqueOrThrow({ where: { id: subscriptionId }, include: { voucher: true } });

    if (existingRecord && currentOrder.status === OrderStatus.FULFILLED) {
      return { alreadyFulfilled: true as const, voucher: subscription.voucher };
    }

    const computed = computeRenewalTargets({
      now: new Date(),
      previousExpiresAt: existingRecord ? existingRecord.previousExpiresAt : subscription.expiresAt,
      previousQuotaBytes: existingRecord ? existingRecord.previousQuotaBytes : subscription.quotaBytes,
      existingUptimeLimitSeconds: subscription.voucher.uptimeLimitSeconds,
      planDataBytes: existingRecord ? existingRecord.addedQuotaBytes : order.plan.dataBytes,
      planValiditySeconds: order.plan.validitySeconds,
      planValidityDays: order.plan.validityDays,
      timeLimitType: order.plan.timeLimitType,
    });

    const newExpiresAt = existingRecord ? existingRecord.newExpiresAt : computed.newExpiresAt;
    const newQuotaBytes = existingRecord
      ? existingRecord.previousQuotaBytes + existingRecord.addedQuotaBytes
      : computed.newQuotaBytes;

    if (!existingRecord) {
      await transaction.subscriptionRenewal.create({
        data: {
          tenantId: order.tenantId,
          subscriptionId: subscription.id,
          orderId,
          previousExpiresAt: subscription.expiresAt,
          newExpiresAt,
          previousQuotaBytes: subscription.quotaBytes,
          addedQuotaBytes: order.plan.dataBytes,
        },
      });
    }

    await transaction.order.update({
      where: { id: orderId },
      data: { status: OrderStatus.PROVISIONING, failureReason: null },
    });

    return {
      alreadyFulfilled: false as const,
      subscriptionId: subscription.id,
      voucherId: subscription.voucherId,
      username: subscription.voucher.username,
      routerId: subscription.voucher.routerId,
      previousExpiresAt: existingRecord ? existingRecord.previousExpiresAt : subscription.expiresAt,
      newExpiresAt,
      newQuotaBytes,
      limitUptimeSeconds: computed.limitUptimeSeconds,
    };
  });

  if (intent.alreadyFulfilled) return intent.voucher;

  // Phase 2: Execute network enforcement provisioning OUTSIDE any database lock.
  const renewalRouter = await routerWithCredential(intent.routerId, order.tenantId, "PROVISIONING");
  const renewalAdapter = getNetworkAdapter(renewalRouter.vendorType ?? renewalRouter.manufacturer ?? "MIKROTIK");
  await renewalAdapter.renewHotspotUser(renewalRouter, {
    username: intent.username,
    profile: order.plan.routerProfileName,
    sharedUsers: order.plan.simultaneousDevices,
    downloadKbps: order.plan.downloadKbps,
    uploadKbps: order.plan.uploadKbps,
    totalQuotaBytes: intent.newQuotaBytes,
    expiresAt: intent.newExpiresAt,
    limitUptimeSeconds: intent.limitUptimeSeconds,
    enforceCalendarExpiry: order.plan.timeLimitType === "ELAPSED_VALIDITY",
    voucherId: intent.voucherId,
    renewalKey: `renew:${orderId}`,
  });

  // Phase 3: Finalize subscription, voucher, and order in a second short DB transaction.
  return db.$transaction(async (transaction) => {
    await transaction.subscription.update({
      where: { id: intent.subscriptionId },
      data: { status: SubscriptionStatus.ACTIVE, expiresAt: intent.newExpiresAt, quotaBytes: intent.newQuotaBytes },
    });
    const voucher = await transaction.voucher.update({
      where: { id: intent.voucherId },
      data: {
        status: VoucherStatus.ACTIVE,
        lastError: null,
        ...(intent.limitUptimeSeconds !== undefined ? { uptimeLimitSeconds: intent.limitUptimeSeconds } : {}),
      },
    });
    await transaction.order.update({
      where: { id: orderId },
      data: { status: OrderStatus.FULFILLED, fulfilledAt: new Date(), failureReason: null },
    });
    await transaction.auditLog.create({
      data: {
        tenantId: order.tenantId,
        actorType: "SYSTEM",
        action: "SUBSCRIPTION_RENEWED",
        resourceType: "Subscription",
        resourceId: intent.subscriptionId,
        metadata: {
          orderId,
          policy: "PRESERVE_UNUSED_AND_ADD_QUOTA",
          addedQuotaBytes: order.plan.dataBytes.toString(),
          previousExpiresAt: intent.previousExpiresAt.toISOString(),
          newExpiresAt: intent.newExpiresAt.toISOString(),
          ...(intent.limitUptimeSeconds !== undefined ? { newUptimeLimitSeconds: intent.limitUptimeSeconds } : {}),
        },
      },
    });
    return voucher;
  });
}

export async function revokeOrderAccess(input: { orderId: string; tenantId: string; mode: "REVOKED" | "SUSPENDED"; reason: string }) {
  const order = await db.order.findFirst({
    where: { id: input.orderId, tenantId: input.tenantId },
    include: { voucher: { include: { subscription: true } } },
  });
  if (!order) return null;

  await db.job.updateMany({
    where: {
      tenantId: input.tenantId,
      orderId: order.id,
      type: JobType.PROVISION_VOUCHER,
      status: { in: ["PENDING", "FAILED"] },
    },
    data: { status: "DEAD", lastError: `Cancelled due to payment event: ${input.reason}` },
  });

  if (!order.voucher) return order;
  const voucher = order.voucher;
  const now = new Date();
  const nextVoucherStatus = input.mode === "REVOKED" ? VoucherStatus.REVOKED : VoucherStatus.SUSPENDED;
  const nextSubscriptionStatus = input.mode === "REVOKED" ? SubscriptionStatus.CANCELLED : SubscriptionStatus.SUSPENDED;

  await db.$transaction([
    db.voucher.update({
      where: { id: voucher.id },
      data: {
        status: nextVoucherStatus,
        ...(input.mode === "REVOKED" ? { revokedAt: voucher.revokedAt ?? now, revocationReason: input.reason } : {}),
        notes: voucher.notes ? `${voucher.notes}\n[${input.mode}: ${input.reason} on ${now.toISOString()}]` : `[${input.mode}: ${input.reason}]`,
      },
    }),
    ...(voucher.subscription
      ? [db.subscription.update({ where: { id: voucher.subscription.id }, data: { status: nextSubscriptionStatus } })]
      : []),
    db.hotspotSession.updateMany({
      where: { tenantId: input.tenantId, username: voucher.username, active: true },
      data: { active: false, endedAt: now },
    }),
    db.auditLog.create({
      data: {
        tenantId: input.tenantId,
        actorType: "SYSTEM",
        action: "ORDER_ACCESS_REVOKED_PAYMENT_EVENT",
        resourceType: "Voucher",
        resourceId: voucher.id,
        metadata: { orderId: order.id, mode: input.mode, reason: input.reason },
      },
    }),
  ]);

  // Enforce disablement on gateway (if unreachable, allow error to propagate so
  // the worker retries until the gateway disables the user and drops active sessions).
  const revokeRouter = await routerWithCredential(voucher.routerId, input.tenantId, "PROVISIONING");
  const revokeAdapter = getNetworkAdapter(revokeRouter.vendorType ?? revokeRouter.manufacturer ?? "MIKROTIK");
  await revokeAdapter.revokeHotspotUser(revokeRouter, {
    username: voucher.username,
    voucherId: voucher.id,
    routerUserId: voucher.routerUserId,
    removeScheduler: input.mode === "REVOKED",
    reason: input.reason,
  });

  return voucher;
}

async function reserveVoucher(order: Prisma.OrderGetPayload<{ include: { customer: true; plan: true } }>, routerId: string) {
  const base = slugifyName(`${order.customer.firstName}-${order.customer.lastName}`) || "customer";
  for (let suffix = 1; suffix <= 1000; suffix += 1) {
    const username = suffix === 1 ? base : `${base}-${suffix}`;
    const password = generateVoucherPassword();
    try {
      return await db.voucher.create({
        data: {
          tenantId: order.tenantId,
          orderId: order.id,
          customerId: order.customerId,
          planId: order.planId,
          routerId,
          username,
          encryptedPassword: encryptSecret(password, coreEnv().CREDENTIAL_ENCRYPTION_KEY),
          provisionIdempotencyKey: `order:${order.id}`,
        },
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        const existing = await db.voucher.findUnique({ where: { orderId: order.id } });
        if (existing) return existing;
        continue;
      }
      throw error;
    }
  }
  throw new Error("Could not reserve a unique HotSpot username");
}
