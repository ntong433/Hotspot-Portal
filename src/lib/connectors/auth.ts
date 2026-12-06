import "server-only";
import { db } from "@/lib/db";
import { sha256 } from "@/lib/crypto";

export async function authenticateConnector(request: Request) {
  const authorization = request.headers.get("authorization");
  const match = authorization?.match(/^Bearer ([A-Za-z0-9_-]{32,256})$/);
  if (!match) return null;
  const connector = await db.siteConnector.findUnique({ where: { tokenHash: sha256(match[1]) }, include: { tenant: true, site: true } });
  if (!connector || connector.revokedAt || connector.status === "REVOKED" || !["ACTIVE", "TRIAL"].includes(connector.tenant.status)) return null;
  return connector;
}
