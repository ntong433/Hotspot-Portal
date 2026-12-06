import "server-only";
import { cookies } from "next/headers";
import type { Customer } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { HOTSPOT_CONTEXT_COOKIE, remainingTrialSeconds, safeGatewayUrl, verifyHotspotContextToken } from "@/lib/hotspot-context";

export async function customerHotspotState(customer: Pick<Customer, "id" | "tenantId">) {
  const token = (await cookies()).get(HOTSPOT_CONTEXT_COOKIE)?.value;
  let context = null;
  try { context = token ? await verifyHotspotContextToken(token) : null; } catch { context = null; }
  if (context?.tenantId !== customer.tenantId) context = null;
  const router = context
    ? await db.router.findFirst({ where: { id: context.routerId, tenantId: customer.tenantId } })
    : await db.router.findFirst({ where: { tenantId: customer.tenantId, hotspotPortalVerifiedAt: { not: null } }, orderBy: { lastSeenAt: "desc" } });
  const paidSession = await db.hotspotSession.findFirst({
    where: { tenantId: customer.tenantId, active: true, subscription: { customerId: customer.id } },
    include: { subscription: { include: { plan: true, voucher: true } } },
    orderBy: { observedAt: "desc" },
  });
  const trialRemainingSeconds = context ? remainingTrialSeconds(context) : 0;
  const currentDeviceIsPaid = Boolean(context && paidSession?.macAddress && paidSession.macAddress.toUpperCase() === context.macAddress.toUpperCase());
  const trialActive = Boolean(context && context.loginBy === "trial" && trialRemainingSeconds > 0 && !currentDeviceIsPaid);
  return {
    context,
    router,
    paidSession,
    trialActive,
    trialRemainingSeconds,
    loginUrl: verifiedHttpsUrl(router?.hotspotLoginUrl),
    statusUrl: verifiedHttpsUrl(router?.hotspotStatusUrl),
    logoutUrl: verifiedHttpsUrl(router?.hotspotLogoutUrl),
  };
}

export function voucherLifecycle(input: { voucherStatus?: string | null; provisionedAt?: Date | null; activatedAt?: Date | null; subscriptionStatus?: string | null; usedBytes?: bigint; quotaBytes?: bigint; paidSessionActive?: boolean }) {
  if (!input.voucherStatus) return "PROVISIONING PENDING";
  if (input.voucherStatus === "FAILED") return "PROVISIONING FAILED";
  if (input.voucherStatus === "EXPIRED" || input.subscriptionStatus === "EXPIRED") return "EXPIRED";
  if (input.voucherStatus === "SUSPENDED") return "SUSPENDED";
  if (input.quotaBytes !== undefined && input.usedBytes !== undefined && input.quotaBytes > 0n && input.usedBytes >= input.quotaBytes) return "DATA EXHAUSTED";
  if (input.paidSessionActive || input.activatedAt) return "ACTIVE";
  if (input.provisionedAt) return "VOUCHER READY · NOT ACTIVATED";
  return "PROVISIONING PENDING";
}

export function trialSwitchUrl(logoutUrl: string | null, loginUrl: string | null, activeTrial: boolean) {
  if (!activeTrial || !logoutUrl) return loginUrl;
  const url = new URL(logoutUrl);
  url.searchParams.set("erase-cookie", "on");
  return url.toString();
}

function verifiedHttpsUrl(value?: string | null) {
  return safeGatewayUrl(value);
}
