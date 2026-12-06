import { JobStatus, JobType, Prisma, type Job } from "@/generated/prisma/client";
import { db } from "@/lib/db";

export const STALE_JOB_LOCK_MS = 10 * 60_000;

export async function enqueueJob(input: { tenantId: string; type: JobType; payload: Prisma.InputJsonValue; uniqueKey?: string; orderId?: string; connectorId?: string; runAt?: Date }) {
  if (input.uniqueKey) {
    return db.job.upsert({
      where: { tenantId_uniqueKey: { tenantId: input.tenantId, uniqueKey: input.uniqueKey } },
      update: {},
      create: { ...input, maxAttempts: Number(process.env.JOB_MAX_ATTEMPTS ?? 12) },
    });
  }
  return db.job.create({ data: { ...input, maxAttempts: Number(process.env.JOB_MAX_ATTEMPTS ?? 12) } });
}

export async function reapExhaustedRunningJobs(connectorId?: string | null) {
  const staleBefore = new Date(Date.now() - STALE_JOB_LOCK_MS);
  return db.$transaction(async (transaction) => {
    const exhausted = connectorId
      ? await transaction.$queryRaw<Job[]>`
          SELECT * FROM "Job"
          WHERE "connectorId" = ${connectorId}
            AND "status" = 'RUNNING'::"JobStatus"
            AND "lockedAt" < ${staleBefore}
            AND "attempts" >= "maxAttempts"
          FOR UPDATE SKIP LOCKED
        `
      : await transaction.$queryRaw<Job[]>`
          SELECT * FROM "Job"
          WHERE "connectorId" IS NULL
            AND "status" = 'RUNNING'::"JobStatus"
            AND "lockedAt" < ${staleBefore}
            AND "attempts" >= "maxAttempts"
          FOR UPDATE SKIP LOCKED
        `;

    for (const job of exhausted) {
      const reason = (job.lastError ? `${job.lastError} (stale RUNNING lock expired after maxAttempts)` : "Job exceeded maxAttempts after stale RUNNING lock expired").slice(0, 2000);
      await transaction.job.update({
        where: { id: job.id },
        data: { status: JobStatus.DEAD, lastError: reason, lockedAt: null, lockedBy: null },
      });
      if (job.orderId && (job.type === JobType.PROVISION_VOUCHER || job.type === JobType.PROVISION_ADMIN_VOUCHER)) {
        const orderStatus = job.type === JobType.PROVISION_ADMIN_VOUCHER ? "FAILED" : "FAILED";
        await transaction.order.update({ where: { id: job.orderId }, data: { status: orderStatus, failureReason: reason } });
        await transaction.voucher.updateMany({ where: { orderId: job.orderId }, data: { status: "FAILED", lastError: reason } });
      }
    }
    return exhausted.length;
  });
}

export async function claimJob(workerId: string): Promise<Job | null> {
  await reapExhaustedRunningJobs(null);
  return db.$transaction(async (transaction) => {
    const jobs = await transaction.$queryRaw<Job[]>`
      SELECT * FROM "Job"
      WHERE "connectorId" IS NULL
        AND "attempts" < "maxAttempts"
        AND (
          ("status" = 'PENDING'::"JobStatus" AND "runAt" <= NOW())
          OR ("status" = 'RUNNING'::"JobStatus" AND "lockedAt" < NOW() - INTERVAL '10 minutes')
        )
      ORDER BY "runAt", "createdAt"
      FOR UPDATE SKIP LOCKED
      LIMIT 1
    `;
    const job = jobs[0];
    if (!job) return null;
    return transaction.job.update({
      where: { id: job.id },
      data: { status: JobStatus.RUNNING, lockedAt: new Date(), lockedBy: workerId, attempts: { increment: 1 } },
    });
  });
}

export async function completeJob(jobId: string) {
  return db.job.update({ where: { id: jobId }, data: { status: JobStatus.SUCCEEDED, completedAt: new Date(), lockedAt: null, lockedBy: null } });
}

export async function failJob(job: Job, error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  const exhausted = job.attempts >= job.maxAttempts;
  const delaySeconds = Math.min(3600, 5 * 2 ** Math.min(job.attempts, 9));
  const failedJob = await db.job.update({
    where: { id: job.id },
    data: { status: exhausted ? JobStatus.DEAD : JobStatus.PENDING, lastError: message.slice(0, 2000), runAt: new Date(Date.now() + delaySeconds * 1000), lockedAt: null, lockedBy: null },
  });
  if (job.orderId && (job.type === JobType.PROVISION_VOUCHER || job.type === JobType.PROVISION_ADMIN_VOUCHER)) {
    const retryOrderStatus = job.type === JobType.PROVISION_ADMIN_VOUCHER ? "PROVISIONING" : "PAID_PENDING_PROVISIONING";
    await db.$transaction([
      db.order.update({ where: { id: job.orderId }, data: { status: exhausted ? "FAILED" : retryOrderStatus, failureReason: message.slice(0, 2000) } }),
      db.voucher.updateMany({ where: { orderId: job.orderId }, data: { status: exhausted ? "FAILED" : "PENDING", lastError: message.slice(0, 2000) } }),
    ]);
  }
  return failedJob;
}

export { JobType };
