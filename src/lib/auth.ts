import "server-only";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { randomBytes } from "node:crypto";
import { compare, hash } from "bcryptjs";
import { db } from "@/lib/db";
import { resolveClientIp } from "@/lib/client-ip";
import { sha256 } from "@/lib/crypto";
import { tenantRoleHasPermission, type TenantPermission } from "@/lib/tenancy";
import type { Tenant, TenantRole } from "@/generated/prisma/client";

const ADMIN_COOKIE = "jaytech_admin_session";
const CUSTOMER_COOKIE = "jaytech_customer_session";
const SESSION_SECONDS = 60 * 60 * 24 * 7;

export async function hashPassword(password: string) {
  return hash(password, 12);
}

export async function verifyPassword(password: string, passwordHash: string) {
  return compare(password, passwordHash);
}

async function requestMetadata() {
  const requestHeaders = await headers();
  const ip = resolveClientIp(requestHeaders);
  return {
    ipHash: ip ? sha256(ip) : undefined,
    userAgent: requestHeaders.get("user-agent")?.slice(0, 500),
  };
}

function sessionCookie(expiresAt: Date) {
  return { httpOnly: true, secure: (process.env.APP_URL ?? "").startsWith("https://"), sameSite: "lax" as const, path: "/", expires: expiresAt };
}

export async function createAdminSession(adminId: string, requestedTenantId?: string) {
  const membership = await db.tenantMembership.findFirst({
    where: { adminId, active: true, ...(requestedTenantId ? { tenantId: requestedTenantId } : {}) },
    include: { tenant: true },
    orderBy: { createdAt: "asc" },
  });
  if (requestedTenantId && !membership) throw new Error("Administrator is not authorized for this ISP tenant");
  if (membership && !["ACTIVE", "TRIAL"].includes(membership.tenant.status)) throw new Error("ISP tenant is not active");
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + SESSION_SECONDS * 1000);
  await db.adminSession.create({ data: { adminId, tenantId: membership?.tenantId, tokenHash: sha256(token), expiresAt, ...(await requestMetadata()) } });
  (await cookies()).set(ADMIN_COOKIE, token, sessionCookie(expiresAt));
}

export async function createCustomerSession(customerId: string, tenantId: string) {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + SESSION_SECONDS * 1000);
  await db.customerSession.create({ data: { tenantId, customerId, tokenHash: sha256(token), expiresAt, ...(await requestMetadata()) } });
  (await cookies()).set(CUSTOMER_COOKIE, token, sessionCookie(expiresAt));
}

export async function getAdmin() {
  const token = (await cookies()).get(ADMIN_COOKIE)?.value;
  if (!token) return null;
  const session = await db.adminSession.findUnique({
    where: { tokenHash: sha256(token) },
    include: { admin: { include: { memberships: { where: { active: true } } } }, tenant: true },
  });
  if (!session || session.expiresAt <= new Date() || !session.admin.active) return null;
  const membership = session.tenantId ? session.admin.memberships.find((item) => item.tenantId === session.tenantId) : undefined;
  if (session.tenantId && (!membership || !session.tenant || !["ACTIVE", "TRIAL"].includes(session.tenant.status))) return null;
  return { ...session.admin, tenantId: session.tenantId, tenant: session.tenant, tenantRole: membership?.role ?? null };
}

export async function getCustomer() {
  const token = (await cookies()).get(CUSTOMER_COOKIE)?.value;
  if (!token) return null;
  const session = await db.customerSession.findUnique({ where: { tokenHash: sha256(token) }, include: { customer: true } });
  if (!session || session.expiresAt <= new Date() || session.customer.status !== "ACTIVE" || session.customer.tenantId !== session.tenantId) return null;
  return session.customer;
}

export async function requireAdmin(roles?: string[]) {
  const admin = await getAdmin();
  if (!admin || !admin.tenantId || !admin.tenant || !admin.tenantRole) redirect("/admin/login");
  if (roles && !legacyRoleAllowed(admin.platformRole, admin.tenantRole, roles)) redirect("/admin/login?error=Insufficient+permissions");
  return admin as Omit<typeof admin, "tenantId" | "tenant" | "tenantRole"> & { tenantId: string; tenant: Tenant; tenantRole: TenantRole };
}

export async function requireTenantPermission(permission: TenantPermission) {
  const admin = await requireAdmin();
  if (admin.platformRole !== "SUPER_ADMIN" && !tenantRoleHasPermission(admin.tenantRole, permission)) redirect("/admin/login?error=Insufficient+permissions");
  return admin;
}

export async function requireAnyTenantPermission(permissions: TenantPermission[]) {
  const admin = await requireAdmin();
  if (
    admin.platformRole !== "SUPER_ADMIN" &&
    !permissions.some((permission) => tenantRoleHasPermission(admin.tenantRole, permission))
  ) {
    redirect("/admin/login?error=Insufficient+permissions");
  }
  return admin;
}

export async function requireCustomer() {
  const customer = await getCustomer();
  if (!customer) redirect("/login");
  return customer;
}

export async function destroyAdminSession() {
  const store = await cookies();
  const token = store.get(ADMIN_COOKIE)?.value;
  if (token) await db.adminSession.deleteMany({ where: { tokenHash: sha256(token) } });
  store.delete(ADMIN_COOKIE);
}

export async function destroyCustomerSession() {
  const store = await cookies();
  const token = store.get(CUSTOMER_COOKIE)?.value;
  if (token) await db.customerSession.deleteMany({ where: { tokenHash: sha256(token) } });
  store.delete(CUSTOMER_COOKIE);
}

function legacyRoleAllowed(platformRole: string | null, tenantRole: TenantRole, roles: string[]) {
  if (platformRole === "SUPER_ADMIN") return true;
  const rolePermissions: Record<string, TenantPermission> = {
    SUPER_ADMIN: "tenant.manage",
    OWNER: "tenant.manage",
    ADMINISTRATOR: "tenant.manage",
    NETWORK_ADMIN: "network.manage",
    BILLING_ADMIN: "billing.manage",
    SUPPORT_AGENT: "customers.manage",
    AUDITOR: "audit.read",
  };
  return roles.some((role) => {
    const permission = rolePermissions[role];
    return permission ? tenantRoleHasPermission(tenantRole, permission) : false;
  });
}
