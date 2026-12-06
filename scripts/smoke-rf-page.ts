import { createHash, randomBytes } from "node:crypto";
import { db } from "../src/lib/db";

const membership = await db.tenantMembership.findFirstOrThrow({ where: { tenantId: "tenant_bonny_pilot", active: true } });
const token = randomBytes(32).toString("base64url");
const tokenHash = createHash("sha256").update(token).digest("hex");
await db.adminSession.create({ data: { adminId: membership.adminId, tenantId: membership.tenantId, tokenHash, expiresAt: new Date(Date.now() + 300_000) } });

try {
  const response = await fetch("http://127.0.0.1:8081/admin/network/rf-coverage", { headers: { cookie: `jaytech_admin_session=${token}` }, redirect: "manual" });
  const html = await response.text();
  const result = {
    status: response.status,
    hasTitle: html.includes("RF Coverage Planner"),
    hasWell9: html.includes("Well 9 mANTBox sector"),
    hasWifi24: html.includes("wifiJay2.4"),
    hasWifi5: html.includes("wifi2"),
    hasMap: html.includes("rf-map"),
  };
  console.info(JSON.stringify(result, null, 2));
  if (result.status !== 200 || Object.values(result).slice(1).some((value) => !value)) process.exitCode = 1;
} finally {
  await db.adminSession.deleteMany({ where: { tokenHash } });
  await db.$disconnect();
}
