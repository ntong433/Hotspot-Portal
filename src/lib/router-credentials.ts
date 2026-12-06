import { db } from "@/lib/db";
import type { RouterCredentialPurpose } from "@/generated/prisma/client";

export async function routerWithCredential(routerId: string, tenantId: string, purpose: RouterCredentialPurpose) {
  const router = await db.router.findFirstOrThrow({ where: { id: routerId, tenantId } });
  const credential = await db.routerCredential.findUnique({ where: { routerId_purpose: { routerId, purpose } } });
  if (!credential || credential.tenantId !== tenantId || !credential.active) {
    if (purpose === "DISCOVERY" && router.encryptedPassword) return router;
    throw new Error(`Router ${purpose.toLowerCase()} credentials are not configured`);
  }
  return {
    ...router,
    apiUsername: credential.username,
    encryptedPassword: credential.encryptedPassword,
    encryptedCaPem: credential.encryptedCaPem ?? router.encryptedCaPem,
    tlsFingerprint: credential.certificatePin ?? router.tlsFingerprint,
  };
}
