import { z } from "zod";
import { db } from "@/lib/db";
import {
  buildVoucherEmailContent,
  loadConfirmedVoucherForNotification,
  NotificationAdapterError,
  type NotificationDeliveryAdapter,
  type NotificationDeliveryResult,
  type VoucherNotificationRequest,
} from "./types";

export const resendConfigSchema = z.object({
  apiKey: z.string().min(8),
  fromEmail: z.string().email(),
  fromName: z.string().min(1).max(120).optional(),
  sendCredentials: z.boolean().optional().default(true),
  apiBaseUrl: z.string().url().optional().default("https://api.resend.com"),
});

export type ResendConfig = z.infer<typeof resendConfigSchema>;

export function buildResendEmailPayload(input: {
  fromEmail: string;
  fromName?: string;
  to: string;
  subject: string;
  text: string;
  html: string;
  idempotencyKey?: string;
}) {
  return {
    from: input.fromName ? `${input.fromName} <${input.fromEmail}>` : input.fromEmail,
    to: [input.to],
    subject: input.subject,
    text: input.text,
    html: input.html,
    ...(input.idempotencyKey ? { headers: { "X-Entity-Ref-ID": input.idempotencyKey } } : {}),
  };
}

export class ResendNotificationAdapter implements NotificationDeliveryAdapter {
  readonly channel = "EMAIL" as const;
  readonly provider = "RESEND" as const;
  private readonly config: ResendConfig;

  constructor(rawConfig: unknown) {
    const parsed = resendConfigSchema.safeParse(rawConfig);
    if (!parsed.success) {
      throw new NotificationAdapterError("INVALID_CONFIG", "Resend provider configuration is invalid");
    }
    this.config = parsed.data;
  }

  async deliverVoucher(input: VoucherNotificationRequest): Promise<NotificationDeliveryResult> {
    const voucher = await loadConfirmedVoucherForNotification(input.tenantId, input.voucherId);
    const content = await buildVoucherEmailContent(voucher, {
      supportEmail: voucher.tenant.supportEmail ?? this.config.fromEmail,
      sendCredentials: this.config.sendCredentials,
    });

    const delivery = await db.emailDelivery.upsert({
      where: { tenantId_uniqueKey: { tenantId: input.tenantId, uniqueKey: input.uniqueKey } },
      update: {},
      create: {
        tenantId: input.tenantId,
        voucherId: voucher.id,
        recipient: voucher.customer.email,
        subject: content.subject,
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

    const payload = buildResendEmailPayload({
      fromEmail: this.config.fromEmail,
      fromName: this.config.fromName ?? voucher.tenant.name,
      to: voucher.customer.email,
      subject: content.subject,
      text: content.text,
      html: content.html,
      idempotencyKey: input.uniqueKey,
    });

    await db.emailDelivery.update({ where: { id: delivery.id }, data: { status: "SENDING", lastError: null } });
    try {
      const endpoint = `${this.config.apiBaseUrl.replace(/\/$/, "")}/emails`;
      const response = await fetch(endpoint, {
        method: "POST",
        headers: {
          authorization: `Bearer ${this.config.apiKey}`,
          "content-type": "application/json",
          "idempotency-key": input.uniqueKey,
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(15_000),
      });
      if (!response.ok) {
        const bodyText = await response.text().catch(() => "");
        throw new Error(`Resend API returned HTTP ${response.status}${bodyText ? `: ${bodyText.slice(0, 300)}` : ""}`);
      }
      const data = (await response.json().catch(() => ({}))) as { id?: string };
      const updated = await db.emailDelivery.update({
        where: { id: delivery.id },
        data: {
          status: "SENT",
          providerMessageId: data.id ?? null,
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
      const safeError = error instanceof Error ? error.message.slice(0, 2000) : "Resend email delivery failed";
      await db.emailDelivery.update({ where: { id: delivery.id }, data: { status: "FAILED", lastError: safeError } });
      throw new NotificationAdapterError("DELIVERY_FAILED", safeError);
    }
  }
}
