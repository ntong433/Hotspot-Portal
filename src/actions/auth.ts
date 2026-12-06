"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { createAdminSession, createCustomerSession, destroyAdminSession, destroyCustomerSession, hashPassword, verifyPassword } from "@/lib/auth";
import { customerLoginSchema, customerRegistrationSchema } from "@/lib/validation";
import { rateLimit } from "@/lib/rate-limit";
import { audit } from "@/lib/audit";
import { clientRateLimitIdentity } from "@/lib/client-ip";
import { sha256 } from "@/lib/crypto";
import { getPublicTenant } from "@/lib/tenancy";
import { safeCustomerReturnPath } from "@/lib/hotspot-context";

async function checkDualRateLimit(prefix: string, accountIdentifier: string, ipLimit: number, accountLimit: number, windowMs: number) {
  const requestHeaders = await headers();
  const clientIdentity = clientRateLimitIdentity(requestHeaders);
  const ipAllowed = rateLimit(`${prefix}:${clientIdentity}`, ipLimit, windowMs).allowed;
  const accountAllowed = accountIdentifier
    ? rateLimit(`${prefix}:acct:${sha256(accountIdentifier)}`, accountLimit, windowMs).allowed
    : true;
  return ipAllowed && accountAllowed;
}

export async function registerCustomer(formData: FormData) {
  const rawEmail = String(formData.get("email") ?? "").trim().toLowerCase();
  if (!(await checkDualRateLimit("register", rawEmail, 5, 5, 15 * 60_000))) {
    redirect("/register?error=Too+many+attempts.+Please+try+later.");
  }
  const parsed = customerRegistrationSchema.safeParse({
    firstName: formData.get("firstName"),
    lastName: formData.get("lastName"),
    residentialAddress: formData.get("residentialAddress"),
    email: formData.get("email"),
    phone: formData.get("phone"),
    password: formData.get("password"),
    privacyConsent: formData.get("privacyConsent") === "on",
    marketingConsent: formData.get("marketingConsent") === "on",
  });
  if (!parsed.success) redirect(`/register?error=${encodeURIComponent(parsed.error.issues[0]?.message ?? "Check your details")}`);
  try {
    const tenant = await getPublicTenant();
    const { password, privacyConsent, ...profile } = parsed.data;
    void privacyConsent;
    const customer = await db.customer.create({ data: { tenantId: tenant.id, ...profile, passwordHash: await hashPassword(password), privacyConsentAt: new Date() } });
    await createCustomerSession(customer.id, tenant.id);
    await audit({ tenantId: tenant.id, customerId: customer.id, actorType: "CUSTOMER", action: "REGISTERED", resourceType: "Customer", resourceId: customer.id });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      redirect("/login?notice=An+account+already+uses+that+email+or+phone.+Sign+in+to+continue.");
    }
    throw error;
  }
  redirect(safeCustomerReturnPath(String(formData.get("next") ?? ""), "/account"));
}

export async function loginCustomer(formData: FormData) {
  const rawEmail = String(formData.get("email") ?? "").trim().toLowerCase();
  if (!(await checkDualRateLimit("customer-login", rawEmail, 10, 8, 15 * 60_000))) {
    redirect("/login?error=Too+many+attempts.+Please+try+later.");
  }
  const parsed = customerLoginSchema.safeParse({ email: formData.get("email"), password: formData.get("password") });
  if (!parsed.success) redirect("/login?error=Check+your+email+and+password.");
  const tenant = await getPublicTenant();
  const customer = await db.customer.findUnique({ where: { tenantId_email: { tenantId: tenant.id, email: parsed.data.email } } });
  if (!customer || customer.status !== "ACTIVE" || !(await verifyPassword(parsed.data.password, customer.passwordHash))) {
    redirect("/login?error=Email+or+password+is+incorrect.");
  }
  await createCustomerSession(customer.id, tenant.id);
  await db.customer.update({ where: { id: customer.id }, data: { lastLoginAt: new Date() } });
  redirect(safeCustomerReturnPath(String(formData.get("next") ?? ""), "/account"));
}

export async function loginAdmin(formData: FormData) {
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  if (!(await checkDualRateLimit("admin-login", email, 8, 6, 15 * 60_000))) {
    redirect("/admin/login?error=Too+many+attempts.+Please+try+later.");
  }
  const password = String(formData.get("password") ?? "");
  const admin = await db.admin.findUnique({ where: { email } });
  if (!admin || !admin.active || !(await verifyPassword(password, admin.passwordHash))) {
    redirect("/admin/login?error=Email+or+password+is+incorrect.");
  }
  try {
    await createAdminSession(admin.id);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to start administrator session";
    redirect(`/admin/login?error=${encodeURIComponent(message)}`);
  }
  await db.admin.update({ where: { id: admin.id }, data: { lastLoginAt: new Date() } });
  const membership = await db.tenantMembership.findFirst({ where: { adminId: admin.id, active: true }, orderBy: { createdAt: "asc" } });
  await audit({ tenantId: membership?.tenantId, adminId: admin.id, actorType: "ADMIN", action: "LOGIN", resourceType: "Admin", resourceId: admin.id });
  redirect("/admin");
}

export async function logoutCustomer() { await destroyCustomerSession(); redirect("/"); }
export async function logoutAdmin() { await destroyAdminSession(); redirect("/admin/login"); }
