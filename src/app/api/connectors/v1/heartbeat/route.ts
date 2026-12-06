import { NextResponse } from "next/server";
import { authenticateConnector } from "@/lib/connectors/auth";
import { connectorHeartbeatSchema } from "@/lib/connectors/contracts";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";

export async function POST(request: Request) {
  const connector = await authenticateConnector(request);
  if (!connector) return NextResponse.json({ error: "Unauthorized connector" }, { status: 401 });
  const parsed = connectorHeartbeatSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid heartbeat", issues: parsed.error.issues }, { status: 400 });
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  await db.siteConnector.update({ where: { id: connector.id }, data: { status: "ONLINE", version: parsed.data.version, capabilities: parsed.data.capabilities, lastHeartbeatAt: new Date(), lastRemoteAddress: forwarded?.slice(0, 100) } });
  await audit({ tenantId: connector.tenantId, actorType: "SYSTEM", action: "SITE_CONNECTOR_HEARTBEAT", resourceType: "SiteConnector", resourceId: connector.id, metadata: { version: parsed.data.version, capabilities: parsed.data.capabilities, health: parsed.data.health } });
  return NextResponse.json({ accepted: true, connectorId: connector.id, tenantId: connector.tenantId, siteId: connector.siteId, serverTimestamp: new Date().toISOString() });
}
