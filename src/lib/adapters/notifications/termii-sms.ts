import { z } from "zod";
import { decryptSecret } from "@/lib/crypto";
import { db } from "@/lib/db";
import { coreEnv } from "@/lib/env";
import { formatVoucherValiditySummary } from "@/lib/format";
import {
  buildVoucherSmsMessage,
  loadConfirmedVoucherForNotification,
  normalizeNigerianPhone,
  NotificationAdapterError,
  type NotificationDeliveryAdapter,
  type NotificationDeliveryResult,
  type VoucherNotificationRequest,
} from "./types";

export const termiiSmsConfigSchema = z.object({
  apiKey: z.string().min(8),
  senderId: z.string().min(2).max(11),
  channel: z.enum(["generic", "dnd", "whatsapp"]).optional().default("dnd"),
  apiBaseUrl: z.string().url().optional().default("https://api.ng.termii.com"),
});

export type TermiiSmsConfig = z.infer<typeof termiiSmsConfigSchema>;

export function buildTermiiSmsPayload(input: {
  apiKey: string;
  senderId: string;
  recipientPhone: string;
  message: string;
  channel?: "generic" | "dnd" | "whatsapp";
}) {
  return {
    api_key: input.apiKey,
    to: input.recipientPhone.replace(/^\+/, ""),
    from: input.senderId,
    sms: input.message,
    type: "plain" as const,
    channel: input.channel ?? "dnd",
  };
}

export class TermiiSmsNotificationAdapter implements NotificationDeliveryAdapter {
  readonly channel = "SMS" as const;
  readonly provider = "TERMII_SMS" as const;
  private readonly config: TermiiSmsConfig;

  constructor(rawConfig: unknown) {
    const parsed = termiiSmsConfigSchema.safeParse(rawConfig);
    if (!parsed.success) {
      throw new NotificationAdapterError("INVALID_CONFIG", "Termii SMS provider configuration is invalid");
    }
    this.config = parsed.data;
  }

  async deliverVoucher(input: VoucherNotificationRequest): Promise<NotificationDeliveryResult> {
    const voucher = await loadConfirmedVoucherForNotification(input.tenantId, input.voucherId);
    const phone = normalizeNigerianPhone(voucher.customer.phone);
    if (!phone) {
      throw new NotificationAdapterError("INVALID_RECIPIENT", "Voucher customer does not have a deliverable SMS phone number");
    }

    const delivery = await db.smsDelivery.upsert({
      where: { tenantId_uniqueKey: { tenantId: input.tenantId, uniqueKey: input.uniqueKey } },
      update: {},
      create: {
        tenantId: input.tenantId,
        voucherId: voucher.id,
        recipient: phone,
        uniqueKey: input.uniqueKey,
        provider: this.provider,
      },
    });
    if (delivery.status === "SENT") {
      return {
        channel: this.channel,
        provider: this.provider,
        recipient: delivery.recipient,
        providerMessageId: delivery.providerMessageId ?? null,
        status: "SENT",
        deliveryId: delivery.id,
      };
    }

    const password = decryptSecret(voucher.encryptedPassword, coreEnv().CREDENTIAL_ENCRYPTION_KEY);
    const validity = formatVoucherValiditySummary({
      durationValue: voucher.plan.durationValue,
      durationUnit: voucher.plan.durationUnit,
      activationPolicy: voucher.plan.activationPolicy,
      activatedAt: voucher.activatedAt,
      expiresAt: voucher.subscription?.expiresAt,
    });
    const smsText = buildVoucherSmsMessage({
      tenantName: voucher.tenant.name,
      planName: voucher.plan.name,
      username: voucher.username,
      password,
      dataBytes: voucher.plan.dataBytes,
      durationLabel: validity.durationLabel,
    });
    const payload = buildTermiiSmsPayload({
      apiKey: this.config.apiKey,
      senderId: this.config.senderId,
      recipientPhone: phone,
      message: smsText,
      channel: this.config.channel,
    });

    await db.smsDelivery.update({ where: { id: delivery.id }, data: { status: "SENDING", lastError: null } });
    try {
      const endpoint = `${this.config.apiBaseUrl.replace(/\/$/, "")}/api/sms/send`;
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(15_000),
      });
      if (!response.ok) {
        const bodyText = await response.text().catch(() => "");
        throw new Error(`Termii SMS API returned HTTP ${response.status}${bodyText ? `: ${bodyText.slice(0, 300)}` : ""}`);
      }
      const data = (await response.json().catch(() => ({}))) as { message_id?: string; message_id_str?: string };
      const messageId = data.message_id_str ?? data.message_id ?? null;
      const updated = await db.smsDelivery.update({
        where: { id: delivery.id },
        data: {
          status: "SENT",
          provider: this.provider,
          providerMessageId: messageId,
          sentAt: new Date(),
          lastError: null,
        },
      });
      return {
        channel: this.channel,
        provider: this.provider,
        recipient: updated.recipient,
        providerMessageId: updated.providerMessageId ?? null,
        status: "SENT",
        deliveryId: updated.id,
      };
    } catch (error) {
      const safeError = error instanceof Error ? error.message.slice(0, 2000) : "Termii SMS delivery failed";
      await db.smsDelivery.update({ where: { id: delivery.id }, data: { status: "FAILED", lastError: safeError } });
      throw new NotificationAdapterError("DELIVERY_FAILED", safeError);
    }
  }
}
