import "server-only";
import { headers } from "next/headers";
import { db } from "@/lib/db";
import type { TenantRole } from "@/generated/prisma/client";

export const DEFAULT_TENANT_SLUG = process.env.DEFAULT_TENANT_SLUG ?? "bonny-pilot";

export type TenantPermission =
  | "tenant.manage"
  | "network.read"
  | "network.manage"
  | "billing.read"
  | "billing.manage"
  | "customers.read"
  | "customers.manage"
  | "reports.read"
  | "audit.read"
  | "outages.read"
  | "outages.manage"
  | "compensation.approve";

const ROLE_PERMISSIONS: Record<TenantRole, ReadonlySet<TenantPermission>> = {
  OWNER: new Set(["tenant.manage", "network.read", "network.manage", "billing.read", "billing.manage", "customers.read", "customers.manage", "reports.read", "audit.read", "outages.read", "outages.manage", "compensation.approve"]),
  ADMINISTRATOR: new Set(["tenant.manage", "network.read", "network.manage", "billing.read", "billing.manage", "customers.read", "customers.manage", "reports.read", "audit.read", "outages.read", "outages.manage", "compensation.approve"]),
  NETWORK_ENGINEER: new Set(["network.read", "network.manage", "customers.read", "reports.read", "audit.read", "outages.read", "outages.manage"]),
  BILLING_FINANCE: new Set(["billing.read", "billing.manage", "customers.read", "customers.manage", "reports.read", "audit.read", "outages.read", "outages.manage", "compensation.approve"]),
  CUSTOMER_SUPPORT: new Set(["network.read", "billing.read", "customers.read", "customers.manage", "outages.read"]),
  READ_ONLY: new Set(["network.read", "billing.read", "customers.read", "reports.read", "audit.read", "outages.read"]),
};

export function tenantRoleHasPermission(role: TenantRole, permission: TenantPermission) {
  return ROLE_PERMISSIONS[role].has(permission);
}

export async function getPublicTenant() {
  const requestHeaders = await headers();
  const explicitSlug = requestHeaders.get("x-jaytech-tenant");
  const host = requestHeaders.get("host")?.split(":")[0]?.toLowerCase();
  const hostSlug = host && host.endsWith(".jaytech.local") ? host.slice(0, -".jaytech.local".length) : undefined;
  const slug = explicitSlug || hostSlug || DEFAULT_TENANT_SLUG;
  const tenant = await db.tenant.findUnique({ where: { slug } });
  if (!tenant || tenant.status === "CLOSED") throw new Error("ISP portal is unavailable");
  if (tenant.status === "SUSPENDED") throw new Error("ISP account is suspended");
  return tenant;
}

export function tenantWhere<T extends Record<string, unknown>>(tenantId: string, where?: T) {
  return { tenantId, ...(where ?? {}) } as { tenantId: string } & T;
}
