import { db } from "@/lib/db";
import { coreEnv, n8nVoucherWebhookEnv } from "@/lib/env";
import { decryptSecret } from "@/lib/crypto";
import { formatBytes, formatNaira, formatVoucherValiditySummary } from "@/lib/format";

type VoucherMessageInput = {
  tenantName: string;
  supportPhone?: string | null;
  customerFirstName: string;
  phone: string;
  planName: string;
  amountKobo: number;
  orderReference: string;
  username: string;
  password: string;
  dataBytes: bigint;
  downloadKbps: number;
  uploadKbps: number;
  durationValue: number;
  durationUnit: string;
  activationPolicy?: string | null;
  activatedAt?: Date | null;
  expiresAt?: Date | null;
};

export function buildVoucherWhatsAppMessage(input: VoucherMessageInput) {
  const validity = formatVoucherValiditySummary({
    durationValue: input.durationValue,
    durationUnit: input.durationUnit,
    activationPolicy: input.activationPolicy,
    activatedAt: input.activatedAt,
    expiresAt: input.expiresAt,
  });
  const lines = [
    `Hello ${input.customerFirstName},`,
    "",
    `Your ${input.tenantName} internet voucher is ready.`,
    "",
    `Package: ${input.planName}`,
    `Amount: ${formatNaira(input.amountKobo)}`,
    `Reference: ${input.orderReference}`,
    `Username: ${input.username}`,
    `Password: ${input.password}`,
    `Data: ${formatBytes(input.dataBytes)}`,
    `Speed: ${input.downloadKbps / 1000} Mbps download / ${input.uploadKbps / 1000} Mbps upload`,
    `Validity: ${validity.durationLabel}`,
    ...(validity.expiryLabel ? [`Expected expiry: ${validity.expiryLabel}`] : []),
    "",
    "Connect to the customer Wi-Fi, open the HotSpot login page, and enter the username and password above.",
    ...(input.supportPhone ? ["", `Support: ${input.supportPhone}`] : []),
  ];
  return lines.join("\n");
}

export async function deliverVoucherWhatsApp(input: { tenantId: string; voucherId: string; uniqueKey: string }) {
  const voucher = await db.voucher.findFirst({
    where: { id: input.voucherId, tenantId: input.tenantId },
    include: { customer: true, plan: true, order: true, subscription: true, tenant: true },
  });
  if (!voucher || voucher.status !== "ACTIVE" || voucher.order.status !== "FULFILLED") {
    throw new Error("Voucher activation has not been confirmed");
  }
  if (!/^\+234[789][01]\d{8}$/.test(voucher.customer.phone) || voucher.customer.phone === "+2348000000000") {
    throw new Error("Voucher customer does not have a deliverable WhatsApp number");
  }

  const delivery = await db.whatsAppDelivery.upsert({
    where: { tenantId_uniqueKey: { tenantId: input.tenantId, uniqueKey: input.uniqueKey } },
    update: {},
    create: {
      tenantId: input.tenantId,
      voucherId: voucher.id,
      recipient: voucher.customer.phone,
      uniqueKey: input.uniqueKey,
    },
  });
  if (delivery.status === "SENT") return delivery;

  const password = decryptSecret(voucher.encryptedPassword, coreEnv().CREDENTIAL_ENCRYPTION_KEY);
  const payload = {
    eventType: "voucher.ready",
    deliveryKey: input.uniqueKey,
    voucherId: voucher.id,
    recipientPhone: voucher.customer.phone.replace(/^\+/, ""),
    customerName: voucher.customer.firstName,
    messageText: buildVoucherWhatsAppMessage({
      tenantName: voucher.tenant.name,
      supportPhone: voucher.tenant.supportPhone,
      customerFirstName: voucher.customer.firstName,
      phone: voucher.customer.phone,
      planName: voucher.plan.name,
      amountKobo: voucher.order.amountKobo,
      orderReference: voucher.order.reference,
      username: voucher.username,
      password,
      dataBytes: voucher.plan.dataBytes,
      downloadKbps: voucher.plan.downloadKbps,
      uploadKbps: voucher.plan.uploadKbps,
      durationValue: voucher.plan.durationValue,
      durationUnit: voucher.plan.durationUnit,
      activationPolicy: voucher.plan.activationPolicy,
      activatedAt: voucher.activatedAt,
      expiresAt: voucher.subscription?.expiresAt,
    }),
  };
  const config = n8nVoucherWebhookEnv();

  await db.whatsAppDelivery.update({ where: { id: delivery.id }, data: { status: "SENDING", lastError: null } });
  try {
    const response = await fetch(config.N8N_VOUCHER_WEBHOOK_URL, {
      method: "POST",
      headers: { "content-type": "application/json", "user-agent": "jaytech-voucher-worker/1.0" },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(config.N8N_VOUCHER_WEBHOOK_TIMEOUT_MS),
    });
    if (!response.ok) throw new Error(`n8n voucher webhook returned HTTP ${response.status}`);
    const result = await response.json().catch(() => null) as { ok?: boolean; messageId?: string | null } | null;
    if (!result?.ok) throw new Error("n8n voucher webhook did not confirm delivery");
    return await db.whatsAppDelivery.update({
      where: { id: delivery.id },
      data: { status: "SENT", providerMessageId: result.messageId ?? null, sentAt: new Date(), lastError: null },
    });
  } catch (error) {
    const safeError = error instanceof Error ? error.message.slice(0, 2000) : "WhatsApp delivery failed";
    await db.whatsAppDelivery.update({ where: { id: delivery.id }, data: { status: "FAILED", lastError: safeError } });
    throw new Error(safeError);
  }
}
