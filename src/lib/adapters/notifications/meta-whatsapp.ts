import { z } from "zod";
import { db } from "@/lib/db";
import {
  buildVoucherTextMessage,
  loadConfirmedVoucherForNotification,
  normalizeNigerianPhone,
  NotificationAdapterError,
  type NotificationDeliveryAdapter,
  type NotificationDeliveryResult,
  type VoucherNotificationRequest,
} from "./types";

export const metaWhatsAppConfigSchema = z.object({
  accessToken: z.string().min(10),
  phoneNumberId: z.string().min(4),
  apiVersion: z.string().regex(/^v\d+\.\d+$/).optional().default("v21.0"),
  templateName: z.string().min(1).max(120).optional(),
  languageCode: z.string().min(2).max(16).optional().default("en"),
  apiBaseUrl: z.string().url().optional().default("https://graph.facebook.com"),
});

export type MetaWhatsAppConfig = z.infer<typeof metaWhatsAppConfigSchema>;

export function buildMetaWhatsAppPayload(input: {
  recipientPhone: string;
  messageText: string;
  templateName?: string;
  languageCode?: string;
  templateParams?: string[];
}) {
  const to = input.recipientPhone.replace(/^\+/, "");
  if (input.templateName) {
    return {
      messaging_product: "whatsapp" as const,
      recipient_type: "individual" as const,
      to,
      type: "template" as const,
      template: {
        name: input.templateName,
        language: { code: input.languageCode ?? "en" },
        ...(input.templateParams?.length
          ? {
              components: [
                {
                  type: "body",
                  parameters: input.templateParams.map((text) => ({ type: "text", text })),
                },
              ],
            }
          : {}),
      },
    };
  }
  return {
    messaging_product: "whatsapp" as const,
    recipient_type: "individual" as const,
    to,
    type: "text" as const,
    text: {
      preview_url: false,
      body: input.messageText,
    },
  };
}

export class MetaWhatsAppNotificationAdapter implements NotificationDeliveryAdapter {
  readonly channel = "WHATSAPP" as const;
  readonly provider = "META_CLOUD_API" as const;
  private readonly config: MetaWhatsAppConfig;

  constructor(rawConfig: unknown) {
    const parsed = metaWhatsAppConfigSchema.safeParse(rawConfig);
    if (!parsed.success) {
      throw new NotificationAdapterError("INVALID_CONFIG", "Meta WhatsApp Cloud API configuration is invalid");
    }
    this.config = parsed.data;
  }

  async deliverVoucher(input: VoucherNotificationRequest): Promise<NotificationDeliveryResult> {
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

    const messageText = buildVoucherTextMessage(voucher);
    const payload = buildMetaWhatsAppPayload({
      recipientPhone: phone,
      messageText,
      templateName: this.config.templateName,
      languageCode: this.config.languageCode,
      templateParams: this.config.templateName
        ? [voucher.customer.firstName, voucher.plan.name, voucher.username]
        : undefined,
    });

    await db.whatsAppDelivery.update({ where: { id: delivery.id }, data: { status: "SENDING", lastError: null } });
    try {
      const endpoint = `${this.config.apiBaseUrl.replace(/\/$/, "")}/${this.config.apiVersion}/${encodeURIComponent(this.config.phoneNumberId)}/messages`;
      const response = await fetch(endpoint, {
        method: "POST",
        headers: {
          authorization: `Bearer ${this.config.accessToken}`,
          "content-type": "application/json",
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(15_000),
      });
      if (!response.ok) {
        const bodyText = await response.text().catch(() => "");
        throw new Error(`Meta Cloud API returned HTTP ${response.status}${bodyText ? `: ${bodyText.slice(0, 300)}` : ""}`);
      }
      const data = (await response.json().catch(() => ({}))) as { messages?: Array<{ id?: string }> };
      const messageId = data.messages?.[0]?.id ?? null;
      const updated = await db.whatsAppDelivery.update({
        where: { id: delivery.id },
        data: { status: "SENT", providerMessageId: messageId, sentAt: new Date(), lastError: null },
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
      const safeError = error instanceof Error ? error.message.slice(0, 2000) : "Meta WhatsApp delivery failed";
      await db.whatsAppDelivery.update({ where: { id: delivery.id }, data: { status: "FAILED", lastError: safeError } });
      throw new NotificationAdapterError("DELIVERY_FAILED", safeError);
    }
  }
}
