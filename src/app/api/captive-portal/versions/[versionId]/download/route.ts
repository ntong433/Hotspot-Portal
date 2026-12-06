import { NextResponse } from "next/server";
import { getAdmin } from "@/lib/auth";
import { db } from "@/lib/db";
import { tenantRoleHasPermission } from "@/lib/tenancy";

export async function GET(_request: Request, { params }: { params: Promise<{ versionId: string }> }) {
  const admin = await getAdmin();
  if (!admin?.tenantId || !admin.tenantRole) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (admin.platformRole !== "SUPER_ADMIN" && !tenantRoleHasPermission(admin.tenantRole, "network.read")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const { versionId } = await params;
  const version = await db.captivePortalTemplateVersion.findFirst({ where: { id: versionId, tenantId: admin.tenantId }, include: { template: true } });
  if (!version) return NextResponse.json({ error: "Portal version not found" }, { status: 404 });
  const filename = `${version.template.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "portal"}-v${version.version}.json`;
  return new NextResponse(JSON.stringify({ format: "jaytech-routeros-hotspot-template-v1", template: version.template.name, version: version.version, checksum: version.checksum, config: version.config, validation: version.validation, files: version.files }, null, 2), { headers: { "Content-Type": "application/json; charset=utf-8", "Content-Disposition": `attachment; filename="${filename}"`, "Cache-Control": "private, no-store" } });
}
