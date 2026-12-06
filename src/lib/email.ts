import nodemailer from "nodemailer";
import { db } from "@/lib/db";
import { coreEnv } from "@/lib/env";
import { decryptSecret } from "@/lib/crypto";
import { formatBytes, formatNaira, formatVoucherValiditySummary } from "@/lib/format";
import { createVoucherAccessToken } from "@/lib/voucher-access-token";

async function emailCredential(tenantId: string, requireEnabled = true) {
  const credential = await db.tenantEmailCredential.findUnique({ where: { tenantId } });
  if (!credential) throw new Error("SMTP configuration has not been saved for this ISP");
  if (requireEnabled && !credential.enabled) throw new Error("Email delivery is not enabled for this ISP");
  return credential;
}

async function transportForTenant(tenantId: string, requireEnabled = true) {
  const credential = await emailCredential(tenantId, requireEnabled);
  const password = credential.encryptedPassword ? decryptSecret(credential.encryptedPassword, coreEnv().CREDENTIAL_ENCRYPTION_KEY) : undefined;
  const transport = nodemailer.createTransport({
    host: credential.host,
    port: credential.port,
    secure: credential.security === "TLS",
    requireTLS: credential.security === "STARTTLS",
    ...(credential.username ? { auth: { user: credential.username, pass: password ?? "" } } : {}),
    tls: { minVersion: "TLSv1.2", rejectUnauthorized: true },
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 20_000,
  });
  return { credential, transport };
}

export async function verifyEmailConfiguration(tenantId: string) {
  const { transport } = await transportForTenant(tenantId, false);
  await transport.verify();
}

export async function sendTestEmail(tenantId: string, recipient: string) {
  const { credential, transport } = await transportForTenant(tenantId, false);
  return transport.sendMail({
    from: { name: credential.senderName, address: credential.senderEmail },
    to: recipient,
    subject: "JayTech email delivery test",
    text: "This message confirms that SMTP delivery is configured for JayTech ISP Manager. No customer credential is included.",
  });
}

export async function deliverVoucherEmail(input: { tenantId: string; voucherId: string; uniqueKey: string }) {
  const voucher = await db.voucher.findFirst({
    where: { id: input.voucherId, tenantId: input.tenantId },
    include: { customer: true, plan: true, subscription: true, order: { include: { payments: { where: { status: "SUCCESS" }, orderBy: { paidAt: "desc" }, take: 1 } } } },
  });
  if (!voucher || voucher.status !== "ACTIVE" || voucher.order.status !== "FULFILLED") throw new Error("Voucher activation has not been confirmed");
  const subject = "Your JayTech Internet Voucher Is Ready";
  const delivery = await db.emailDelivery.upsert({
    where: { tenantId_uniqueKey: { tenantId: input.tenantId, uniqueKey: input.uniqueKey } },
    update: {},
    create: { tenantId: input.tenantId, voucherId: voucher.id, recipient: voucher.customer.email, subject, uniqueKey: input.uniqueKey },
  });
  if (delivery.status === "SENT") return delivery;

  const { credential, transport } = await transportForTenant(input.tenantId);
  const accessToken = await createVoucherAccessToken({ tenantId: input.tenantId, voucherId: voucher.id, customerId: voucher.customerId });
  const voucherUrl = `${coreEnv().APP_URL}/voucher-access/${encodeURIComponent(accessToken)}`;
  const password = credential.sendCredentials ? decryptSecret(voucher.encryptedPassword, coreEnv().CREDENTIAL_ENCRYPTION_KEY) : null;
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
  const text = `Hello ${voucher.customer.firstName},\n\nThank you for purchasing internet access from JayTech. Your payment has been verified and RouterOS has confirmed that your voucher is active.\n\n${details.join("\n")}\n\nTo connect:\n1. Connect to the ISP customer Wi-Fi network.\n2. Open the MikroTik HotSpot login page.\n3. Enter the voucher username and password.\n4. Select Login.\n\nTransaction status: ${payment ? "verified" : "verified payment record unavailable"}.\nSupport: ${credential.senderEmail}\n\nJayTech Support Team`;
  const html = `<p>Hello ${escapeHtml(voucher.customer.firstName)},</p><p>Thank you for purchasing internet access from JayTech. Your payment has been verified and RouterOS has confirmed that your voucher is active.</p><table cellpadding="6" cellspacing="0" border="0">${details.map((line) => { const [label, ...rest] = line.split(": "); return `<tr><th align="left">${escapeHtml(label)}</th><td>${escapeHtml(rest.join(": "))}</td></tr>`; }).join("")}</table><p><strong>To connect</strong></p><ol><li>Connect to the ISP customer Wi-Fi network.</li><li>Open the MikroTik HotSpot login page.</li><li>Enter the voucher username and password.</li><li>Select Login.</li></ol><p>JayTech Support Team</p>`;

  await db.emailDelivery.update({ where: { id: delivery.id }, data: { status: "SENDING", lastError: null } });
  try {
    const result = await transport.sendMail({ from: { name: credential.senderName, address: credential.senderEmail }, to: voucher.customer.email, subject, text, html });
    return await db.emailDelivery.update({ where: { id: delivery.id }, data: { status: "SENT", providerMessageId: result.messageId, sentAt: new Date(), lastError: null } });
  } catch (error) {
    await db.emailDelivery.update({ where: { id: delivery.id }, data: { status: "FAILED", lastError: error instanceof Error ? error.message.slice(0, 2000) : String(error) } });
    throw error;
  }
}

export async function deliverCompensationEmail(input: { tenantId: string; compensationItemId: string }) {
  const item = await db.compensationItem.findFirst({
    where: { id: input.compensationItemId, tenantId: input.tenantId },
    include: { customer: true, voucher: true, subscription: { include: { plan: true } }, operation: { include: { outage: true } }, tenant: true },
  });
  if (!item || item.status !== "APPLIED") throw new Error("Compensation has not been applied");
  const uniqueKey = `compensation-email:${item.id}`;
  const subject = `${item.tenant.name} service time restored`;
  const delivery = await db.emailDelivery.upsert({ where: { tenantId_uniqueKey: { tenantId: input.tenantId, uniqueKey } }, update: {}, create: { tenantId: input.tenantId, voucherId: item.voucherId, recipient: item.customer.email, subject, uniqueKey } });
  if (delivery.status === "SENT") return delivery;
  const { credential, transport } = await transportForTenant(input.tenantId);
  const hours = item.creditSeconds / 3600;
  const credit = hours >= 1 ? `${Number(hours.toFixed(2))} hour${hours === 1 ? "" : "s"}` : `${Math.round(item.creditSeconds / 60)} minutes`;
  const outageText = item.operation.outage?.restoredAt ? ` following the service interruption restored at ${item.operation.outage.restoredAt.toLocaleString("en-NG", { timeZone: "Africa/Lagos" })}` : "";
  const text = `Hello ${item.customer.firstName},\n\n${item.tenant.name} has restored ${credit} to your ${item.subscription.plan.name} internet subscription${outageText}.\n\nOriginal expiry: ${item.originalExpiresAt?.toLocaleString("en-NG", { timeZone: "Africa/Lagos" }) ?? "Not applicable"}\nUpdated expiry: ${item.proposedExpiresAt?.toLocaleString("en-NG", { timeZone: "Africa/Lagos" }) ?? "Online-time entitlement updated"}\nReason: ${item.operation.reason}\n\nYour username, data usage, speed and remaining data have not been reset.\n\n${item.tenant.name} Support`;
  const html = `<p>Hello ${escapeHtml(item.customer.firstName)},</p><p><strong>${escapeHtml(item.tenant.name)}</strong> has restored <strong>${escapeHtml(credit)}</strong> to your ${escapeHtml(item.subscription.plan.name)} internet subscription${escapeHtml(outageText)}.</p><ul><li>Original expiry: ${escapeHtml(item.originalExpiresAt?.toLocaleString("en-NG", { timeZone: "Africa/Lagos" }) ?? "Not applicable")}</li><li>Updated expiry: ${escapeHtml(item.proposedExpiresAt?.toLocaleString("en-NG", { timeZone: "Africa/Lagos" }) ?? "Online-time entitlement updated")}</li><li>Reason: ${escapeHtml(item.operation.reason)}</li></ul><p>Your username, data usage, speed and remaining data have not been reset.</p>`;
  await db.emailDelivery.update({ where: { id: delivery.id }, data: { status: "SENDING", lastError: null } });
  try {
    const result = await transport.sendMail({ from: { name: credential.senderName, address: credential.senderEmail }, to: item.customer.email, subject, text, html });
    return db.emailDelivery.update({ where: { id: delivery.id }, data: { status: "SENT", providerMessageId: result.messageId, sentAt: new Date(), lastError: null } });
  } catch (error) {
    await db.emailDelivery.update({ where: { id: delivery.id }, data: { status: "FAILED", lastError: error instanceof Error ? error.message.slice(0, 2000) : String(error) } });
    throw error;
  }
}

function escapeHtml(value: string) {
  return value.replace(/[&<>'"]/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;" })[character] ?? character);
}
