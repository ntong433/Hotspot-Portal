import type { NotificationChannel, NotificationProvider } from "@/generated/prisma/client";
import { decryptSecret } from "@/lib/crypto";
import { db } from "@/lib/db";
import { coreEnv, n8nVoucherWebhookConfigured } from "@/lib/env";
import { MetaWhatsAppNotificationAdapter } from "./meta-whatsapp";
import { N8nWhatsAppNotificationAdapter, n8nWhatsAppNotificationAdapter } from "./n8n-whatsapp";
import { ResendNotificationAdapter } from "./resend";
import { smtpNotificationAdapter } from "./smtp";
import { TermiiSmsNotificationAdapter } from "./termii-sms";
import {
  NotificationAdapterError,
  type NotificationDeliveryAdapter,
  type NotificationDeliveryResult,
  type VoucherNotificationRequest,
} from "./types";

export { NotificationAdapterError } from "./types";
export type {
  NotificationDeliveryAdapter,
  NotificationDeliveryResult,
  VoucherNotificationRequest,
} from "./types";
export { buildResendEmailPayload, ResendNotificationAdapter } from "./resend";
export { buildMetaWhatsAppPayload, MetaWhatsAppNotificationAdapter } from "./meta-whatsapp";
export { buildTermiiSmsPayload, TermiiSmsNotificationAdapter } from "./termii-sms";
export { N8nWhatsAppNotificationAdapter, n8nWhatsAppNotificationAdapter } from "./n8n-whatsapp";
export { SmtpNotificationAdapter, smtpNotificationAdapter } from "./smtp";

function instantiateProviderAdapter(
  provider: NotificationProvider,
  decryptedConfig: unknown,
): NotificationDeliveryAdapter {
  switch (provider) {
    case "SMTP":
      return smtpNotificationAdapter;
    case "RESEND":
      return new ResendNotificationAdapter(decryptedConfig);
    case "N8N_WHATSAPP":
      return decryptedConfig && typeof decryptedConfig === "object" && "webhookUrl" in decryptedConfig
        ? new N8nWhatsAppNotificationAdapter(decryptedConfig)
        : n8nWhatsAppNotificationAdapter;
    case "META_CLOUD_API":
      return new MetaWhatsAppNotificationAdapter(decryptedConfig);
    case "TERMII_SMS":
      return new TermiiSmsNotificationAdapter(decryptedConfig);
    case "TWILIO_SMS":
      throw new NotificationAdapterError(
        "NOT_CONFIGURED",
        "Twilio SMS adapter is not implemented in this release; configure Termii SMS instead.",
      );
  }
}

/**
 * Resolve the active notification delivery adapter for a tenant and channel.
 *
 * Resolution priority:
 * 1. Explicit active `NotificationProviderConfig` row (default preferred, then most recently updated).
 * 2. Automatic backwards-compatible fallback:
 *    - EMAIL    -> legacy `TenantEmailCredential` (SMTP) when enabled
 *    - WHATSAPP -> legacy `N8N_VOUCHER_WEBHOOK_URL` env when configured
 *    - SMS      -> null (must be explicitly configured)
 */
export async function resolveTenantNotificationAdapter(
  tenantId: string,
  channel: NotificationChannel,
): Promise<NotificationDeliveryAdapter | null> {
  const configured = await db.notificationProviderConfig.findFirst({
    where: { tenantId, channel, isActive: true },
    orderBy: [{ isDefault: "desc" }, { updatedAt: "desc" }],
  });

  if (configured) {
    let parsedConfig: unknown = null;
    if (configured.encryptedConfig) {
      const plaintext = decryptSecret(configured.encryptedConfig, coreEnv().CREDENTIAL_ENCRYPTION_KEY);
      parsedConfig = plaintext ? JSON.parse(plaintext) : null;
    }
    return instantiateProviderAdapter(configured.provider, parsedConfig);
  }

  if (channel === "EMAIL") {
    const legacySmtp = await db.tenantEmailCredential.findUnique({
      where: { tenantId },
      select: { enabled: true },
    });
    if (legacySmtp?.enabled) {
      return smtpNotificationAdapter;
    }
    return null;
  }

  if (channel === "WHATSAPP") {
    if (n8nVoucherWebhookConfigured()) {
      return n8nWhatsAppNotificationAdapter;
    }
    return null;
  }

  return null;
}

export async function deliverVoucherViaChannel(
  input: VoucherNotificationRequest & { channel: NotificationChannel },
): Promise<NotificationDeliveryResult> {
  const adapter = await resolveTenantNotificationAdapter(input.tenantId, input.channel);
  if (!adapter) {
    throw new NotificationAdapterError(
      "NOT_CONFIGURED",
      `No active ${input.channel} notification provider is configured for this ISP tenant`,
    );
  }
  return adapter.deliverVoucher({
    tenantId: input.tenantId,
    voucherId: input.voucherId,
    uniqueKey: input.uniqueKey,
  });
}
