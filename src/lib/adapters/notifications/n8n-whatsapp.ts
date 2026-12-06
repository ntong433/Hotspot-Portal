import { z } from "zod";
import { db } from "@/lib/db";
import { deliverVoucherWhatsApp } from "@/lib/whatsapp";
import {
  buildVoucherTextMessage,
  loadConfirmedVoucherForNotification,
  normalizeNigerianPhone,
  NotificationAdapterError,
  type NotificationDeliveryAdapter,
  type NotificationDeliveryResult,
  type VoucherNotificationRequest,
} from "./types";

export const n8nWhatsAppConfigSchema = z.object({
  webhookUrl: z.string().url(),
  timeoutMs: z.number().int().min(1000).max(60_000).optional().default(15_000),
});

export type N8nWhatsAppConfig = z.infer<typeof n8nWhatsAppConfigSchema>;

export class N8nWhatsAppNotificationAdapter implements NotificationDeliveryAdapter {
  readonly channel = "WHATSAPP" as const;
  readonly provider = "N8N_WHATSAPP" as const;
  private readonly customConfig: N8nWhatsAppConfig | null;

  constructor(rawConfig?: unknown) {
    if (rawConfig === undefined || rawConfig === null) {
      this.customConfig = null;
      return;
    }
    const parsed = n8nWhatsAppConfigSchema.safeParse(rawConfig);
    if (!parsed.success) {
      throw new NotificationAdapterError("INVALID_CONFIG", "n8n WhatsApp webhook configuration is invalid");
    }
    this.customConfig = parsed.data;
  }

  async deliverVoucher(input: VoucherNotificationRequest): Promise<NotificationDeliveryResult> {
    if (!this.customConfig) {
      const delivery = await deliverVoucherWhatsApp(input);
      return {
        channel: this.channel,
        provider: this.provider,
        recipient: delivery.recipient,
        providerMessageId: delivery.providerMessageId ?? null,
        status: "SENT",
        deliveryId: delivery.id,
      };
    }

    const voucher = await loadConfirmedVoucherForNotification(input.tenantId, input.voucherId);
    const phone = normalizeNigerianPhone(voucher.customer.phone);
    if (!phone) {
      throw new NotificationAdapterError("INVALID_RECIPIENT", "Voucher customer does not have a deliverable WhatsApp number");
    }

    const delivery = await db.whatsAppDelivery.upsert({
      where: { tenantId_uniqueKey: { tenantId: input.tenantId, uniqueKey: input.uniqueKey } },
      update: {},
      create: {
        tenantId: input.tenantId,
        voucherId: voucher.id,
        recipient: phone,
        uniqueKey: input.uniqueKey,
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

    const payload = {
      eventType: "voucher.ready",
      deliveryKey: input.uniqueKey,
      voucherId: voucher.id,
      recipientPhone: phone.replace(/^\+/, ""),
      customerName: voucher.customer.firstName,
      messageText: buildVoucherTextMessage(voucher),
    };

    await db.whatsAppDelivery.update({ where: { id: delivery.id }, data: { status: "SENDING", lastError: null } });
    try {
      const response = await fetch(this.customConfig.webhookUrl, {
        method: "POST",
        headers: { "content-type": "application/json", "user-agent": "jaytech-voucher-worker/1.0" },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(this.customConfig.timeoutMs),
      });
      if (!response.ok) throw new Error(`n8n voucher webhook returned HTTP ${response.status}`);
      const result = (await response.json().catch(() => null)) as { ok?: boolean; messageId?: string | null } | null;
      if (!result?.ok) throw new Error("n8n voucher webhook did not confirm delivery");
      const updated = await db.whatsAppDelivery.update({
        where: { id: delivery.id },
        data: { status: "SENT", providerMessageId: result.messageId ?? null, sentAt: new Date(), lastError: null },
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
      const safeError = error instanceof Error ? error.message.slice(0, 2000) : "WhatsApp delivery failed";
      await db.whatsAppDelivery.update({ where: { id: delivery.id }, data: { status: "FAILED", lastError: safeError } });
      throw new NotificationAdapterError("DELIVERY_FAILED", safeError);
    }
  }
}

export const n8nWhatsAppNotificationAdapter = new N8nWhatsAppNotificationAdapter();
