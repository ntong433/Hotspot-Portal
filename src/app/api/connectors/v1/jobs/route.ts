import { NextResponse } from "next/server";
import type { Job } from "@/generated/prisma/client";
import { authenticateConnector } from "@/lib/connectors/auth";
import { db } from "@/lib/db";
import { reapExhaustedRunningJobs } from "@/lib/jobs";

export async function GET(request: Request) {
  const connector = await authenticateConnector(request);
  if (!connector) return NextResponse.json({ error: "Unauthorized connector" }, { status: 401 });
  await reapExhaustedRunningJobs(connector.id);
  const jobs = await db.$transaction(async (transaction) => {
    const available = await transaction.$queryRaw<Job[]>`
      SELECT * FROM "Job"
      WHERE "tenantId" = ${connector.tenantId}
        AND "connectorId" = ${connector.id}
        AND "attempts" < "maxAttempts"
        AND (
          ("status" = 'PENDING'::"JobStatus" AND "runAt" <= NOW())
          OR ("status" = 'RUNNING'::"JobStatus" AND "lockedAt" < NOW() - INTERVAL '10 minutes')
        )
      ORDER BY "runAt", "createdAt"
      FOR UPDATE SKIP LOCKED
      LIMIT 10
    `;
    const claimed: Job[] = [];
    for (const job of available) {
      claimed.push(await transaction.job.update({ where: { id: job.id }, data: { status: "RUNNING", lockedAt: new Date(), lockedBy: `connector:${connector.id}`, attempts: { increment: 1 } } }));
    }
    return claimed;
  });
  return NextResponse.json({ jobs: jobs.map((job) => ({ id: job.id, type: job.type, payload: job.payload, attempt: job.attempts, issuedAt: new Date().toISOString() })) }, { headers: { "Cache-Control": "no-store" } });
}
