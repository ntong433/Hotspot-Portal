import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getPublicTenant } from "@/lib/tenancy";

export const dynamic = "force-dynamic";

const responseHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Accept, Content-Type",
  "Cache-Control": "no-store, max-age=0",
  "X-Content-Type-Options": "nosniff",
};

export async function GET(request: Request) {
  const tenant = await getPublicTenant();
  const routerId = new URL(request.url).searchParams.get("routerId") ?? "";
  const router = await db.router.findFirst({
    where: { id: routerId, tenantId: tenant.id },
    select: { siteId: true },
  });
  if (!router) return NextResponse.json({ error: "HotSpot router not found" }, { status: 404, headers: responseHeaders });

  const plans = await db.plan.findMany({
    where: {
      tenantId: tenant.id,
      serviceType: "HOTSPOT",
      active: true,
      isPublished: true,
      OR: [{ siteId: null }, { siteId: router.siteId }],
    },
    orderBy: [{ isFeatured: "desc" }, { displayPriority: "desc" }, { priceKobo: "asc" }, { name: "asc" }],
    select: {
      id: true,
      name: true,
      priceKobo: true,
      durationValue: true,
      durationUnit: true,
      validityDays: true,
      downloadKbps: true,
      uploadKbps: true,
      dataBytes: true,
      simultaneousDevices: true,
    },
  });

  return NextResponse.json({
    plans: plans.map((plan) => ({ ...plan, dataBytes: Number(plan.dataBytes) })),
    refreshedAt: new Date().toISOString(),
  }, { headers: responseHeaders });
}

export function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: responseHeaders });
}
