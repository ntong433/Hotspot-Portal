import { NextResponse } from "next/server";
import { parseCaptivePortalParams } from "@/lib/adapters/captive-portal";
import { getCustomer } from "@/lib/auth";
import { clientRateLimitIdentity } from "@/lib/client-ip";
import { db } from "@/lib/db";
import { coreEnv } from "@/lib/env";
import {
  createHotspotContextToken,
  HOTSPOT_CONTEXT_COOKIE,
  safeCustomerReturnPath,
  verifyHotspotPortalContextSignature,
} from "@/lib/hotspot-context";
import { rateLimit } from "@/lib/rate-limit";
import { getPublicTenant } from "@/lib/tenancy";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const rateBucket = `hotspot-context:${clientRateLimitIdentity(request.headers)}`;
  if (!rateLimit(rateBucket, 20, 60_000).allowed) {
    return NextResponse.json({ error: "Too many HotSpot context requests" }, { status: 429 });
  }

  const requestUrl = new URL(request.url);
  const tenant = await getPublicTenant();
  const parsed = parseCaptivePortalParams(requestUrl.searchParams);
  const routerId = parsed.routerId ?? "";
  const macAddress = parsed.clientMac ?? "";
  const ipAddress = parsed.clientIp ?? "";
  const signature = requestUrl.searchParams.get("sig");
  const next = safeCustomerReturnPath(requestUrl.searchParams.get("next"));
  const destination = new URL(next, coreEnv().APP_URL);

  if (
    !macAddress
    || !ipAddress
    || !verifyHotspotPortalContextSignature(routerId, signature)
  ) {
    return NextResponse.redirect(destination);
  }

  const router = await db.router.findFirst({
    where: {
      id: routerId,
      tenantId: tenant.id,
      status: { in: ["ONLINE", "DEGRADED"] },
      capabilities: { has: "HOTSPOT_GATEWAY" },
    },
    select: { id: true, hotspotServerName: true },
  });
  if (!router) return NextResponse.redirect(destination);

  // Read from worker-synchronized HotspotSession state rather than firing live
  // RouterOS REST requests on every unauthenticated browser redirect.
  const session = await db.hotspotSession.findFirst({
    where: {
      tenantId: tenant.id,
      routerId: router.id,
      active: true,
      macAddress: { equals: macAddress, mode: "insensitive" },
      ipAddress,
    },
    include: { subscription: { select: { customerId: true } } },
    orderBy: { observedAt: "desc" },
  });

  if (!session) return NextResponse.redirect(destination);

  const isTrial = session.loginBy === "trial" || session.username.startsWith("T-");
  if (!isTrial) {
    // Prevent a local Wi-Fi attacker from enumerating another subscriber's
    // paid HotSpot username by spoofing MAC/IP query parameters.
    const currentCustomer = await getCustomer();
    if (!currentCustomer || !session.subscription || session.subscription.customerId !== currentCustomer.id) {
      return NextResponse.redirect(destination);
    }
  }

  const token = await createHotspotContextToken({
    tenantId: tenant.id,
    routerId: router.id,
    macAddress,
    ipAddress,
    username: session.username,
    loginBy: session.loginBy ?? undefined,
    serverName: session.serverName ?? router.hotspotServerName ?? undefined,
    routerOsSessionId: isTrial ? undefined : session.routerOsId,
    trialTimeLeftSeconds: isTrial && session.sessionTimeLeftSeconds != null ? session.sessionTimeLeftSeconds : undefined,
    observedAt: session.observedAt.toISOString(),
  });
  const response = NextResponse.redirect(destination);
  response.cookies.set(HOTSPOT_CONTEXT_COOKIE, token, {
    httpOnly: true,
    secure: coreEnv().APP_URL.startsWith("https://"),
    sameSite: "lax",
    path: "/",
    maxAge: 2 * 60 * 60,
  });
  return response;
}
