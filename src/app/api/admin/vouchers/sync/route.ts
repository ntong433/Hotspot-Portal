import { NextResponse } from "next/server";
import { getAdmin } from "@/lib/auth";
import { db } from "@/lib/db";
import { tenantRoleHasPermission } from "@/lib/tenancy";
import { reconcileExpiry, syncUsage } from "@/worker/processors";

export const dynamic = "force-dynamic";

const activeSyncs = new Map<string, Promise<SyncResult>>();

type SyncResult = {
  refreshedAt: string;
  routersChecked: number;
  routerErrors: string[];
  expiredCount: number;
};

export async function POST() {
  const admin = await getAdmin();
  if (!admin?.tenantId || !admin.tenantRole) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }
  const canSync =
    admin.platformRole === "SUPER_ADMIN" ||
    tenantRoleHasPermission(admin.tenantRole, "network.manage") ||
    tenantRoleHasPermission(admin.tenantRole, "customers.manage");
  if (!canSync) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  let sync = activeSyncs.get(admin.tenantId);
  if (!sync) {
    sync = syncTenantVouchers(admin.tenantId).finally(() => activeSyncs.delete(admin.tenantId!));
    activeSyncs.set(admin.tenantId, sync);
  }

  try {
    const result = await sync;
    return NextResponse.json(result, {
      headers: { "Cache-Control": "private, no-store, max-age=0" },
    });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Router synchronization failed" },
      { status: 502, headers: { "Cache-Control": "private, no-store, max-age=0" } },
    );
  }
}

async function syncTenantVouchers(tenantId: string): Promise<SyncResult> {
  const routers = await db.router.findMany({
    where: { tenantId, vouchers: { some: {} } },
    select: { id: true, name: true },
  });

  const results = await Promise.allSettled(
    routers.map((router) => syncUsage(router.id, tenantId, { recordSnapshot: false })),
  );
  const routerErrors = results.flatMap((result, index) =>
    result.status === "rejected"
      ? [`${routers[index].name}: ${result.reason instanceof Error ? result.reason.message : String(result.reason)}`]
      : [],
  );

  const expiredCount = await reconcileExpiry(tenantId);
  if (routers.length > 0 && routerErrors.length === routers.length) {
    throw new Error(routerErrors.join("; "));
  }

  return {
    refreshedAt: new Date().toISOString(),
    routersChecked: routers.length,
    routerErrors,
    expiredCount,
  };
}
