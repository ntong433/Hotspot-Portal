import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const hoisted = vi.hoisted(() => {
  const dbMock = {
    notificationProviderConfig: {
      findFirst: vi.fn(),
    },
    tenantEmailCredential: {
      findUnique: vi.fn(),
    },
    voucher: {
      findFirst: vi.fn(),
    },
    emailDelivery: {
      upsert: vi.fn(),
      update: vi.fn(),
    },
    whatsAppDelivery: {
      upsert: vi.fn(),
      update: vi.fn(),
    },
    smsDelivery: {
      upsert: vi.fn(),
      update: vi.fn(),
    },
  };

  return { dbMock };
});

vi.mock("@/lib/db", () => ({ db: hoisted.dbMock }));

import { encryptSecret } from "./crypto";
import {
  buildMetaWhatsAppPayload,
  buildResendEmailPayload,
  buildTermiiSmsPayload,
  deliverVoucherViaChannel,
  MetaWhatsAppNotificationAdapter,
  N8nWhatsAppNotificationAdapter,
  NotificationAdapterError,
  ResendNotificationAdapter,
  resolveTenantNotificationAdapter,
  SmtpNotificationAdapter,
  TermiiSmsNotificationAdapter,
} from "./adapters/notifications/registry";

const TEST_ENC_KEY = "unit-test-encryption-key-that-is-at-least-32-characters";

function makeConfirmedVoucher(overrides: Partial<{ phone: string; email: string }> = {}) {
  return {
    id: "vouch-1",
    tenantId: "tenant-1",
    customerId: "cust-1",
    username: "bonny-7712",
    encryptedPassword: encryptSecret("Pass9876", TEST_ENC_KEY),
    status: "ACTIVE",
    activatedAt: new Date("2026-12-06T12:00:00.000Z"),
    customer: {
      id: "cust-1",
      firstName: "Chidi",
      email: overrides.email ?? "chidi@example.com",
      phone: overrides.phone ?? "+2348091234567",
    },
    plan: {
      name: "Daily 5GB",
      dataBytes: 5n * 1024n ** 3n,
      downloadKbps: 10_000,
      uploadKbps: 5_000,
      durationValue: 24,
      durationUnit: "HOURS",
      activationPolicy: "ON_PURCHASE",
    },
    subscription: {
      expiresAt: new Date("2026-12-07T12:00:00.000Z"),
    },
    tenant: {
      id: "tenant-1",
      name: "JayTech Bonny",
      supportEmail: "support@jaytech.ng",
      supportPhone: "+2348011112222",
    },
    order: {
      status: "FULFILLED",
      amountKobo: 150_000,
      reference: "JT-ORD-2026-001",
      payments: [{ status: "SUCCESS", paidAt: new Date("2026-12-06T11:59:00.000Z") }],
    },
  };
}

beforeAll(() => {
  process.env.DATABASE_URL = "postgresql://test:test@127.0.0.1:5432/test";
  process.env.APP_URL = "https://portal.example.com";
  process.env.SESSION_SECRET = "unit-test-session-secret-that-is-at-least-32-characters";
  process.env.CREDENTIAL_ENCRYPTION_KEY = TEST_ENC_KEY;
  Object.assign(process.env, { NODE_ENV: "test" });
});

beforeEach(() => {
  vi.clearAllMocks();
  delete process.env.N8N_VOUCHER_WEBHOOK_URL;
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("Stage 2 — Pluggable notification provider registry & adapters", () => {
  describe("Tenant provider resolution and legacy fallbacks", () => {
    it("resolves encrypted RESEND config for EMAIL channel", async () => {
      hoisted.dbMock.notificationProviderConfig.findFirst.mockResolvedValue({
        id: "cfg-resend",
        tenantId: "tenant-1",
        channel: "EMAIL",
        provider: "RESEND",
        isActive: true,
        isDefault: true,
        encryptedConfig: encryptSecret(
          JSON.stringify({ apiKey: "re_test_123456789", fromEmail: "vouchers@jaytech.ng", fromName: "JayTech" }),
          TEST_ENC_KEY,
        ),
      });

      const adapter = await resolveTenantNotificationAdapter("tenant-1", "EMAIL");
      expect(adapter).toBeInstanceOf(ResendNotificationAdapter);
      expect(adapter?.provider).toBe("RESEND");
    });

    it("resolves encrypted META_CLOUD_API for WHATSAPP and TERMII_SMS for SMS", async () => {
      hoisted.dbMock.notificationProviderConfig.findFirst
        .mockResolvedValueOnce({
          id: "cfg-meta",
          channel: "WHATSAPP",
          provider: "META_CLOUD_API",
          isActive: true,
          encryptedConfig: encryptSecret(
            JSON.stringify({ accessToken: "EAAGm0PX4ZCpsBA_test_token", phoneNumberId: "1234567890" }),
            TEST_ENC_KEY,
          ),
        })
        .mockResolvedValueOnce({
          id: "cfg-termii",
          channel: "SMS",
          provider: "TERMII_SMS",
          isActive: true,
          encryptedConfig: encryptSecret(
            JSON.stringify({ apiKey: "TL_test_api_key_999", senderId: "JayTechISP" }),
            TEST_ENC_KEY,
          ),
        });

      const waAdapter = await resolveTenantNotificationAdapter("tenant-1", "WHATSAPP");
      expect(waAdapter).toBeInstanceOf(MetaWhatsAppNotificationAdapter);

      const smsAdapter = await resolveTenantNotificationAdapter("tenant-1", "SMS");
      expect(smsAdapter).toBeInstanceOf(TermiiSmsNotificationAdapter);
    });

    it("falls back automatically to legacy SMTP when TenantEmailCredential is enabled", async () => {
      hoisted.dbMock.notificationProviderConfig.findFirst.mockResolvedValue(null);
      hoisted.dbMock.tenantEmailCredential.findUnique.mockResolvedValue({ enabled: true });

      const adapter = await resolveTenantNotificationAdapter("tenant-1", "EMAIL");
      expect(adapter).toBeInstanceOf(SmtpNotificationAdapter);
      expect(adapter?.provider).toBe("SMTP");
    });

    it("falls back automatically to legacy N8N_WHATSAPP when N8N_VOUCHER_WEBHOOK_URL is set", async () => {
      process.env.N8N_VOUCHER_WEBHOOK_URL = "https://n8n.internal/webhook/voucher";
      hoisted.dbMock.notificationProviderConfig.findFirst.mockResolvedValue(null);

      const adapter = await resolveTenantNotificationAdapter("tenant-1", "WHATSAPP");
      expect(adapter).toBeInstanceOf(N8nWhatsAppNotificationAdapter);
      expect(adapter?.provider).toBe("N8N_WHATSAPP");
    });

    it("returns null for unconfigured SMS and throws NOT_CONFIGURED via deliverVoucherViaChannel", async () => {
      hoisted.dbMock.notificationProviderConfig.findFirst.mockResolvedValue(null);

      const adapter = await resolveTenantNotificationAdapter("tenant-1", "SMS");
      expect(adapter).toBeNull();

      await expect(
        deliverVoucherViaChannel({
          channel: "SMS",
          tenantId: "tenant-1",
          voucherId: "vouch-1",
          uniqueKey: "sms:vouch-1",
        }),
      ).rejects.toMatchObject({
        name: "NotificationAdapterError",
        code: "NOT_CONFIGURED",
      });
    });

    it("throws truthful NOT_CONFIGURED for unimplemented TWILIO_SMS", async () => {
      hoisted.dbMock.notificationProviderConfig.findFirst.mockResolvedValue({
        id: "cfg-twilio",
        channel: "SMS",
        provider: "TWILIO_SMS",
        isActive: true,
        encryptedConfig: null,
      });

      await expect(resolveTenantNotificationAdapter("tenant-1", "SMS")).rejects.toMatchObject({
        name: "NotificationAdapterError",
        code: "NOT_CONFIGURED",
      });
    });
  });

  describe("Payload builders and HTTP delivery execution", () => {
    it("formats Resend payload and delivers email with idempotency tracking", async () => {
      const payload = buildResendEmailPayload({
        fromEmail: "vouchers@jaytech.ng",
        fromName: "JayTech Bonny",
        to: "chidi@example.com",
        subject: "Your Voucher",
        text: "Hello",
        html: "<p>Hello</p>",
        idempotencyKey: "email:vouch-1",
      });
      expect(payload).toEqual({
        from: "JayTech Bonny <vouchers@jaytech.ng>",
        to: ["chidi@example.com"],
        subject: "Your Voucher",
        text: "Hello",
        html: "<p>Hello</p>",
        headers: { "X-Entity-Ref-ID": "email:vouch-1" },
      });

      hoisted.dbMock.voucher.findFirst.mockResolvedValue(makeConfirmedVoucher());
      hoisted.dbMock.emailDelivery.upsert.mockResolvedValue({
        id: "ed-1",
        status: "PENDING",
        recipient: "chidi@example.com",
      });
      hoisted.dbMock.emailDelivery.update
        .mockResolvedValueOnce({ id: "ed-1", status: "SENDING" })
        .mockResolvedValueOnce({
          id: "ed-1",
          status: "SENT",
          recipient: "chidi@example.com",
          providerMessageId: "re_msg_42",
        });

      const fetchMock = vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ id: "re_msg_42" }), { status: 200 }),
      );
      vi.stubGlobal("fetch", fetchMock);

      const adapter = new ResendNotificationAdapter({
        apiKey: "re_live_12345678",
        fromEmail: "vouchers@jaytech.ng",
      });

      const result = await adapter.deliverVoucher({
        tenantId: "tenant-1",
        voucherId: "vouch-1",
        uniqueKey: "email:vouch-1",
      });

      expect(result).toEqual({
        channel: "EMAIL",
        provider: "RESEND",
        recipient: "chidi@example.com",
        providerMessageId: "re_msg_42",
        status: "SENT",
        deliveryId: "ed-1",
      });
      expect(fetchMock).toHaveBeenCalledWith(
        "https://api.resend.com/emails",
        expect.objectContaining({
          method: "POST",
          headers: expect.objectContaining({
            authorization: "Bearer re_live_12345678",
            "idempotency-key": "email:vouch-1",
          }),
        }),
      );
    });

    it("formats Meta WhatsApp text and template payloads and sends via Graph API", async () => {
      const textPayload = buildMetaWhatsAppPayload({
        recipientPhone: "+2348091234567",
        messageText: "Your voucher is ready",
      });
      expect(textPayload).toEqual({
        messaging_product: "whatsapp",
        recipient_type: "individual",
        to: "2348091234567",
        type: "text",
        text: { preview_url: false, body: "Your voucher is ready" },
      });

      const templatePayload = buildMetaWhatsAppPayload({
        recipientPhone: "+2348091234567",
        messageText: "ignored",
        templateName: "voucher_ready_v1",
        languageCode: "en",
        templateParams: ["Chidi", "Daily 5GB", "bonny-7712"],
      });
      expect(templatePayload).toEqual({
        messaging_product: "whatsapp",
        recipient_type: "individual",
        to: "2348091234567",
        type: "template",
        template: {
          name: "voucher_ready_v1",
          language: { code: "en" },
          components: [
            {
              type: "body",
              parameters: [
                { type: "text", text: "Chidi" },
                { type: "text", text: "Daily 5GB" },
                { type: "text", text: "bonny-7712" },
              ],
            },
          ],
        },
      });

      hoisted.dbMock.voucher.findFirst.mockResolvedValue(makeConfirmedVoucher());
      hoisted.dbMock.whatsAppDelivery.upsert.mockResolvedValue({
        id: "wa-1",
        status: "PENDING",
        recipient: "+2348091234567",
      });
      hoisted.dbMock.whatsAppDelivery.update
        .mockResolvedValueOnce({ id: "wa-1", status: "SENDING" })
        .mockResolvedValueOnce({
          id: "wa-1",
          status: "SENT",
          recipient: "+2348091234567",
          providerMessageId: "wamid.HBgNMjM0ODA5",
        });

      const fetchMock = vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ messages: [{ id: "wamid.HBgNMjM0ODA5" }] }), { status: 200 }),
      );
      vi.stubGlobal("fetch", fetchMock);

      const adapter = new MetaWhatsAppNotificationAdapter({
        accessToken: "EAAGm0PX4ZCpsBA_meta_token",
        phoneNumberId: "9988776655",
      });

      const result = await adapter.deliverVoucher({
        tenantId: "tenant-1",
        voucherId: "vouch-1",
        uniqueKey: "wa:vouch-1",
      });

      expect(result.provider).toBe("META_CLOUD_API");
      expect(result.providerMessageId).toBe("wamid.HBgNMjM0ODA5");
      expect(fetchMock).toHaveBeenCalledWith(
        "https://graph.facebook.com/v21.0/9988776655/messages",
        expect.objectContaining({
          method: "POST",
          headers: expect.objectContaining({
            authorization: "Bearer EAAGm0PX4ZCpsBA_meta_token",
          }),
        }),
      );
    });

    it("formats Termii SMS payload, sends SMS, and rejects placeholder/invalid phones", async () => {
      const smsPayload = buildTermiiSmsPayload({
        apiKey: "TL_live_12345678",
        senderId: "JayTech",
        recipientPhone: "+2348091234567",
        message: "Voucher ready",
        channel: "dnd",
      });
      expect(smsPayload).toEqual({
        api_key: "TL_live_12345678",
        to: "2348091234567",
        from: "JayTech",
        sms: "Voucher ready",
        type: "plain",
        channel: "dnd",
      });

      hoisted.dbMock.voucher.findFirst.mockResolvedValueOnce(makeConfirmedVoucher());
      hoisted.dbMock.smsDelivery.upsert.mockResolvedValue({
        id: "sms-1",
        status: "PENDING",
        recipient: "+2348091234567",
      });
      hoisted.dbMock.smsDelivery.update
        .mockResolvedValueOnce({ id: "sms-1", status: "SENDING" })
        .mockResolvedValueOnce({
          id: "sms-1",
          status: "SENT",
          recipient: "+2348091234567",
          providerMessageId: "termii-msg-88",
        });

      const fetchMock = vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ message_id_str: "termii-msg-88" }), { status: 200 }),
      );
      vi.stubGlobal("fetch", fetchMock);

      const adapter = new TermiiSmsNotificationAdapter({
        apiKey: "TL_live_12345678",
        senderId: "JayTech",
      });

      const result = await adapter.deliverVoucher({
        tenantId: "tenant-1",
        voucherId: "vouch-1",
        uniqueKey: "sms:vouch-1",
      });

      expect(result).toEqual({
        channel: "SMS",
        provider: "TERMII_SMS",
        recipient: "+2348091234567",
        providerMessageId: "termii-msg-88",
        status: "SENT",
        deliveryId: "sms-1",
      });
      expect(fetchMock).toHaveBeenCalledWith(
        "https://api.ng.termii.com/api/sms/send",
        expect.objectContaining({ method: "POST" }),
      );

      // Walk-in placeholder phone must be rejected cleanly with INVALID_RECIPIENT
      hoisted.dbMock.voucher.findFirst.mockResolvedValueOnce(
        makeConfirmedVoucher({ phone: "+2348000000000" }),
      );
      await expect(
        adapter.deliverVoucher({
          tenantId: "tenant-1",
          voucherId: "vouch-1",
          uniqueKey: "sms:vouch-walkin",
        }),
      ).rejects.toThrow(NotificationAdapterError);
    });
  });
});
