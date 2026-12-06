"use server";

import { randomUUID } from "node:crypto";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireAdmin } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { coreEnv } from "@/lib/env";
import { encryptSecret } from "@/lib/crypto";
import { verifyPaystackCredentials } from "@/lib/paystack";
import { sendTestEmail, verifyEmailConfiguration } from "@/lib/email";

const paystackSchema = z.object({
  mode: z.enum(["test", "live"]),
  publicKey: z.string().trim().regex(/^pk_(test|live)_[A-Za-z0-9]+$/, "Enter a valid Paystack public key"),
  secretKey: z.string().trim().optional().default(""),
  enabled: z.boolean(),
});

const emailSchema = z.object({
  enabled: z.boolean(),
  host: z.string().trim().min(1).max(255),
  port: z.coerce.number().int().min(1).max(65535),
  security: z.enum(["TLS", "STARTTLS", "NONE"]),
  senderEmail: z.email().transform((value) => value.trim().toLowerCase()),
  senderName: z.string().trim().min(2).max(120),
  username: z.string().trim().max(255).optional().default(""),
  password: z.string().max(1024).optional().default(""),
  sendCredentials: z.boolean(),
});

export async function savePaystackConfiguration(formData: FormData) {
  const admin = await requireAdmin(["SUPER_ADMIN", "BILLING_ADMIN"]);
  const parsed = paystackSchema.safeParse({ mode: formData.get("mode"), publicKey: formData.get("publicKey"), secretKey: formData.get("secretKey"), enabled: formData.get("enabled") === "on" });
  if (!parsed.success) redirect(`/admin/settings/integrations/payment-gateways/paystack?error=${encodeURIComponent(parsed.error.issues[0]?.message ?? "Invalid configuration")}`);
  const input = parsed.data;
  if (!input.publicKey.startsWith(`pk_${input.mode}_`)) redirect("/admin/settings/integrations/payment-gateways/paystack?error=The+public+key+does+not+match+the+selected+mode");
  const existing = await db.tenantPaymentCredential.findFirst({ where: { tenantId: admin.tenantId, provider: "PAYSTACK", mode: input.mode }, orderBy: { webhookSecretVersion: "desc" } });
  if (!input.secretKey && !existing) redirect("/admin/settings/integrations/payment-gateways/paystack?error=A+secret+key+is+required+for+the+first+save");
  if (input.secretKey && !input.secretKey.startsWith(`sk_${input.mode}_`)) redirect("/admin/settings/integrations/payment-gateways/paystack?error=The+secret+key+does+not+match+the+selected+mode");
  await db.$transaction(async (transaction) => {
    if (input.enabled) await transaction.tenantPaymentCredential.updateMany({ where: { tenantId: admin.tenantId, provider: "PAYSTACK" }, data: { active: false } });
    if (input.secretKey || !existing) {
      await transaction.tenantPaymentCredential.create({ data: { tenantId: admin.tenantId, provider: "PAYSTACK", mode: input.mode, publicKey: input.publicKey, encryptedSecretKey: encryptSecret(input.secretKey, coreEnv().CREDENTIAL_ENCRYPTION_KEY), active: input.enabled, webhookSecretVersion: (existing?.webhookSecretVersion ?? 0) + 1 } });
    } else {
      await transaction.tenantPaymentCredential.update({ where: { id: existing.id }, data: { publicKey: input.publicKey, active: input.enabled, healthStatus: "NOT_TESTED", lastError: null } });
    }
  });
  await audit({ tenantId: admin.tenantId, adminId: admin.id, actorType: "ADMIN", action: "PAYSTACK_CONFIGURATION_UPDATED", resourceType: "TenantPaymentCredential", metadata: { mode: input.mode, enabled: input.enabled, secretRotated: Boolean(input.secretKey) } });
  redirect("/admin/settings/integrations/payment-gateways/paystack?notice=Paystack+configuration+saved.+Verify+credentials+before+checkout.");
}

export async function verifyPaystackConfiguration() {
  const admin = await requireAdmin(["SUPER_ADMIN", "BILLING_ADMIN"]);
  const credential = await db.tenantPaymentCredential.findFirst({ where: { tenantId: admin.tenantId, provider: "PAYSTACK", active: true }, orderBy: { updatedAt: "desc" } });
  if (!credential) redirect("/admin/settings/integrations/payment-gateways/paystack?error=Enable+a+Paystack+configuration+first");
  try {
    await verifyPaystackCredentials(admin.tenantId, credential.id);
    await db.tenantPaymentCredential.update({ where: { id: credential.id }, data: { healthStatus: "HEALTHY", lastValidatedAt: new Date(), lastError: null } });
    await audit({ tenantId: admin.tenantId, adminId: admin.id, actorType: "ADMIN", action: "PAYSTACK_CREDENTIALS_VERIFIED", resourceType: "TenantPaymentCredential", resourceId: credential.id, metadata: { mode: credential.mode } });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await db.tenantPaymentCredential.update({ where: { id: credential.id }, data: { healthStatus: "UNHEALTHY", lastValidatedAt: new Date(), lastError: message.slice(0, 2000) } });
    redirect(`/admin/settings/integrations/payment-gateways/paystack?error=${encodeURIComponent(message)}`);
  }
  redirect("/admin/settings/integrations/payment-gateways/paystack?notice=Paystack+accepted+the+configured+credentials.");
}

export async function saveEmailConfiguration(formData: FormData) {
  const admin = await requireAdmin(["SUPER_ADMIN", "BILLING_ADMIN"]);
  const parsed = emailSchema.safeParse({ enabled: formData.get("enabled") === "on", host: formData.get("host"), port: formData.get("port"), security: formData.get("security"), senderEmail: formData.get("senderEmail"), senderName: formData.get("senderName"), username: formData.get("username"), password: formData.get("password"), sendCredentials: formData.get("sendCredentials") === "on" });
  if (!parsed.success) redirect(`/admin/settings/integrations/email-delivery?error=${encodeURIComponent(parsed.error.issues[0]?.message ?? "Invalid email configuration")}`);
  const input = parsed.data;
  const existing = await db.tenantEmailCredential.findUnique({ where: { tenantId: admin.tenantId } });
  if (input.username && !input.password && !existing?.encryptedPassword) redirect("/admin/settings/integrations/email-delivery?error=An+SMTP+password+is+required+with+the+username");
  const encryptedPassword = input.password ? encryptSecret(input.password, coreEnv().CREDENTIAL_ENCRYPTION_KEY) : existing?.encryptedPassword;
  await db.tenantEmailCredential.upsert({
    where: { tenantId: admin.tenantId },
    update: { enabled: input.enabled, host: input.host, port: input.port, security: input.security, senderEmail: input.senderEmail, senderName: input.senderName, username: input.username || null, encryptedPassword: encryptedPassword ?? null, sendCredentials: input.sendCredentials, healthStatus: "NOT_TESTED", lastError: null },
    create: { tenantId: admin.tenantId, enabled: input.enabled, host: input.host, port: input.port, security: input.security, senderEmail: input.senderEmail, senderName: input.senderName, username: input.username || null, encryptedPassword: encryptedPassword ?? null, sendCredentials: input.sendCredentials },
  });
  await audit({ tenantId: admin.tenantId, adminId: admin.id, actorType: "ADMIN", action: "EMAIL_CONFIGURATION_UPDATED", resourceType: "TenantEmailCredential", metadata: { enabled: input.enabled, host: input.host, port: input.port, security: input.security, sendCredentials: input.sendCredentials, passwordRotated: Boolean(input.password) } });
  redirect("/admin/settings/integrations/email-delivery?notice=Email+configuration+saved.+Send+a+test+before+customer+delivery.");
}

export async function testEmailConfiguration(formData: FormData) {
  const admin = await requireAdmin(["SUPER_ADMIN", "BILLING_ADMIN"]);
  const parsedRecipient = z.email().safeParse(String(formData.get("recipient") ?? "").trim().toLowerCase());
  if (!parsedRecipient.success) redirect("/admin/settings/integrations/email-delivery?error=Enter+a+valid+test+recipient");
  const recipient = parsedRecipient.data;
  try {
    await verifyEmailConfiguration(admin.tenantId);
    await sendTestEmail(admin.tenantId, recipient);
    await db.tenantEmailCredential.update({ where: { tenantId: admin.tenantId }, data: { healthStatus: "HEALTHY", lastValidatedAt: new Date(), lastError: null } });
    await audit({ tenantId: admin.tenantId, adminId: admin.id, actorType: "ADMIN", action: "EMAIL_CONFIGURATION_TESTED", resourceType: "TenantEmailCredential", metadata: { success: true, recipient } });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await db.tenantEmailCredential.updateMany({ where: { tenantId: admin.tenantId }, data: { healthStatus: "UNHEALTHY", lastValidatedAt: new Date(), lastError: message.slice(0, 2000) } });
    redirect(`/admin/settings/integrations/email-delivery?error=${encodeURIComponent(message)}`);
  }
  redirect("/admin/settings/integrations/email-delivery?notice=SMTP+verification+and+test+delivery+succeeded.");
}

export async function resendVoucherEmail(formData: FormData) {
  const admin = await requireAdmin(["SUPER_ADMIN", "BILLING_ADMIN", "SUPPORT_AGENT"]);
  const voucherId = String(formData.get("voucherId") ?? "");
  const voucher = await db.voucher.findFirst({ where: { id: voucherId, tenantId: admin.tenantId, status: "ACTIVE" } });
  if (!voucher) redirect("/admin/orders?error=Only+active+tenant+vouchers+can+be+emailed");
  const uniqueKey = `voucher-email:${voucher.id}:manual:${randomUUID()}`;
  await db.job.create({ data: { tenantId: admin.tenantId, type: "SEND_VOUCHER_EMAIL", payload: { voucherId: voucher.id, uniqueKey }, uniqueKey } });
  await audit({ tenantId: admin.tenantId, adminId: admin.id, actorType: "ADMIN", action: "VOUCHER_EMAIL_REQUEUED", resourceType: "Voucher", resourceId: voucher.id });
  revalidatePath("/admin/orders");
}
