import { db } from "@/lib/db";
import { Prisma } from "@/generated/prisma/client";

export async function audit(data: {
  tenantId?: string;
  adminId?: string;
  customerId?: string;
  actorType: "ADMIN" | "CUSTOMER" | "SYSTEM";
  action: string;
  resourceType: string;
  resourceId?: string;
  metadata?: Record<string, unknown>;
}) {
  await db.auditLog.create({ data: { ...data, metadata: data.metadata as Prisma.InputJsonValue | undefined } });
}
