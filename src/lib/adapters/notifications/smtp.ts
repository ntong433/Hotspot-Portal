import { deliverVoucherEmail } from "@/lib/email";
import type {
  NotificationDeliveryAdapter,
  NotificationDeliveryResult,
  VoucherNotificationRequest,
} from "./types";

export class SmtpNotificationAdapter implements NotificationDeliveryAdapter {
  readonly channel = "EMAIL" as const;
  readonly provider = "SMTP" as const;

  async deliverVoucher(input: VoucherNotificationRequest): Promise<NotificationDeliveryResult> {
    const delivery = await deliverVoucherEmail(input);
    return {
      channel: this.channel,
      provider: this.provider,
      recipient: delivery.recipient,
      providerMessageId: delivery.providerMessageId ?? null,
      status: "SENT",
      deliveryId: delivery.id,
    };
  }
}

export const smtpNotificationAdapter = new SmtpNotificationAdapter();
