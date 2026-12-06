import type { NotificationChannel, NotificationProvider } from "@/generated/prisma/client";
import { decryptSecret } from "@/lib/crypto";
import { db } from "@/lib/db";
import { coreEnv } from "@/lib/env";
import { formatBytes, formatNaira, formatVoucherValiditySummary } from "@/lib/format";
import { createVoucherAccessToken } from "@/lib/voucher-access-token";
import { buildVoucherWhatsAppMessage } from "@/lib/whatsapp";

export type NotificationAdapterErrorCode =
  | "NOT_CONFIGURED"
  | "INVALID_CONFIG"
  | "INVALID_RECIPIENT"
  | "DELIVERY_FAILED";

export class NotificationAdapterError extends Error {
  constructor(
    public readonly code: NotificationAdapterErrorCode,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = "NotificationAdapterError";
  }
}

export type VoucherNotificationRequest = {
  tenantId: string;
  voucherId: string;
  uniqueKey: string;
};

export type NotificationDeliveryResult = {
  channel: NotificationChannel;
  provider: NotificationProvider;
  recipient: string;
  providerMessageId: string | null;
  status: "SENT";
  deliveryId?: string;
};

export interface NotificationDeliveryAdapter {
  readonly channel: NotificationChannel;
  readonly provider: NotificationProvider;
  deliverVoucher(input: VoucherNotificationRequest): Promise<NotificationDeliveryResult>;
}

export async function loadConfirmedVoucherForNotification(tenantId: string, voucherId: string) {
  const voucher = await db.voucher.findFirst({
    where: { id: voucherId, tenantId },
    include: {
      customer: true,
      plan: true,
      subscription: true,
      tenant: true,
      order: {
        include: {
          payments: {
            where: { status: "SUCCESS" },
            orderBy: { paidAt: "desc" },
            take: 1,
          },
        },
      },
    },
  });
  if (!voucher || voucher.status !== "ACTIVE" || voucher.order.status !== "FULFILLED") {
    throw new NotificationAdapterError("DELIVERY_FAILED", "Voucher activation has not been confirmed");
  }
  return voucher;
}

export function normalizeNigerianPhone(phone: string): string | null {
  const trimmed = phone.trim();
  if (!/^\+234[789][01]\d{8}$/.test(trimmed) || trimmed === "+2348000000000") {
    return null;
  }
  return trimmed;
}

export async function buildVoucherEmailContent(
  voucher: Awaited<ReturnType<typeof loadConfirmedVoucherForNotification>>,
  options: { supportEmail: string; sendCredentials: boolean },
) {
  const subject = `Your ${voucher.tenant.name} Internet Voucher Is Ready`;
  const accessToken = await createVoucherAccessToken({
    tenantId: voucher.tenantId,
    voucherId: voucher.id,
    customerId: voucher.customerId,
  });
  const voucherUrl = `${coreEnv().APP_URL}/voucher-access/${encodeURIComponent(accessToken)}`;
  const password = options.sendCredentials
    ? decryptSecret(voucher.encryptedPassword, coreEnv().CREDENTIAL_ENCRYPTION_KEY)
    : null;
  const payment = voucher.order.payments[0];
  const validity = formatVoucherValiditySummary({
    durationValue: voucher.plan.durationValue,
    durationUnit: voucher.plan.durationUnit,
    activationPolicy: voucher.plan.activationPolicy,
    activatedAt: voucher.activatedAt,
    expiresAt: voucher.subscription?.expiresAt,
  });
  const details = [
    `Package: ${voucher.plan.name}`,
    `Amount Paid: ${formatNaira(voucher.order.amountKobo)}`,
    `Payment Reference: ${voucher.order.reference}`,
    `Username: ${voucher.username}`,
    ...(password ? [`Password: ${password}`] : [`Secure voucher link (expires in 30 minutes): ${voucherUrl}`]),
    `Data: ${formatBytes(voucher.plan.dataBytes)}`,
    `Download Speed: ${voucher.plan.downloadKbps / 1000} Mbps`,
    `Upload Speed: ${voucher.plan.uploadKbps / 1000} Mbps`,
    `Validity: ${validity.combinedLabel}`,
  ];
  const text = `Hello ${voucher.customer.firstName},\n\nThank you for purchasing internet access from ${voucher.tenant.name}. Your payment has been verified and your voucher is active.\n\n${details.join("\n")}\n\nTo connect:\n1. Connect to the ISP customer Wi-Fi network.\n2. Open the HotSpot login page.\n3. Enter the voucher username and password.\n4. Select Login.\n\nTransaction status: ${payment ? "verified" : "verified payment record unavailable"}.\nSupport: ${options.supportEmail}\n\n${voucher.tenant.name} Support Team`;
  const html = `<p>Hello ${escapeHtml(voucher.customer.firstName)},</p><p>Thank you for purchasing internet access from ${escapeHtml(voucher.tenant.name)}. Your payment has been verified and your voucher is active.</p><table cellpadding="6" cellspacing="0" border="0">${details
    .map((line) => {
      const [label, ...rest] = line.split(": ");
      return `<tr><th align="left">${escapeHtml(label)}</th><td>${escapeHtml(rest.join(": "))}</td></tr>`;
    })
    .join("")}</table><p><strong>To connect</strong></p><ol><li>Connect to the ISP customer Wi-Fi network.</li><li>Open the HotSpot login page.</li><li>Enter the voucher username and password.</li><li>Select Login.</li></ol><p>${escapeHtml(voucher.tenant.name)} Support Team</p>`;

  return { subject, text, html };
}

export function buildVoucherTextMessage(
  voucher: Awaited<ReturnType<typeof loadConfirmedVoucherForNotification>>,
): string {
  const password = decryptSecret(voucher.encryptedPassword, coreEnv().CREDENTIAL_ENCRYPTION_KEY);
  return buildVoucherWhatsAppMessage({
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
  });
}

export function buildVoucherSmsMessage(input: {
  tenantName: string;
  planName: string;
  username: string;
  password: string;
  dataBytes: bigint;
  durationLabel: string;
}): string {
  return `${input.tenantName}: Your ${input.planName} voucher is ready. User: ${input.username} Pass: ${input.password} (${formatBytes(input.dataBytes)}, ${input.durationLabel}). Login on Wi-Fi portal.`;
}

function escapeHtml(value: string) {
  return value.replace(/[&<>'"]/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;" })[character] ?? character);
}
