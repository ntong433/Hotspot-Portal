import { NextResponse } from "next/server";
import { getAdmin } from "@/lib/auth";
import { db } from "@/lib/db";
import { decryptSecret } from "@/lib/crypto";
import { coreEnv } from "@/lib/env";
import { audit } from "@/lib/audit";
import { tenantRoleHasPermission } from "@/lib/tenancy";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_request: Request, context: { params: Promise<{ onboardingId: string }> }) {
  const admin = await getAdmin();
  if (!admin?.tenantId || !admin.tenantRole) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (admin.platformRole !== "SUPER_ADMIN" && !tenantRoleHasPermission(admin.tenantRole, "network.manage")) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const { onboardingId } = await context.params;
  const onboarding = await db.routerOnboarding.findFirst({
    where: { id: onboardingId, tenantId: admin.tenantId },
    include: { router: true, scripts: { orderBy: { version: "desc" }, take: 1 } },
  });
  if (!onboarding) return NextResponse.json({ error: "Onboarding record not found" }, { status: 404 });
  if (onboarding.status === "PREFLIGHT_BLOCKED") return NextResponse.json({ error: "Firmware security preflight must pass before script download" }, { status: 409 });
  const script = onboarding.scripts[0];
  if (!script) return NextResponse.json({ error: "This onboarding method has no generated script" }, { status: 404 });
  await db.$transaction([
    db.routerOnboardingScript.update({ where: { id: script.id }, data: { downloadedAt: new Date() } }),
    ...(onboarding.status === "SCRIPT_READY"
      ? [db.routerOnboarding.update({ where: { id: onboarding.id }, data: { status: "AWAITING_IMPORT" } })]
      : []),
  ]);
  await audit({ tenantId: admin.tenantId, adminId: admin.id, actorType: "ADMIN", action: "ROUTER_ONBOARDING_SCRIPT_DOWNLOADED", resourceType: "RouterOnboardingScript", resourceId: script.id, metadata: { onboardingId, checksum: script.checksum } });
  const contents = decryptSecret(script.encryptedScript, coreEnv().CREDENTIAL_ENCRYPTION_KEY);
  const filename = `${onboarding.router.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "mikrotik"}-onboarding-v${script.version}.rsc`;
  return new NextResponse(contents, { headers: { "Content-Type": "text/plain; charset=utf-8", "Content-Disposition": `attachment; filename="${filename}"`, "Cache-Control": "no-store, private", "X-Content-Type-Options": "nosniff" } });
}
