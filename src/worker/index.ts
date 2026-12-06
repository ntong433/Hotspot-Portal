import { hostname } from "node:os";
import { randomUUID } from "node:crypto";
import { db } from "@/lib/db";
import { claimJob, completeJob, failJob } from "@/lib/jobs";
import { processJob, pruneHistoricalRecords } from "./processors";
import { enqueueJob, JobType } from "@/lib/jobs";

const workerId = `${hostname()}:${process.pid}:${randomUUID().slice(0, 8)}`;
const pollMs = Math.max(500, Number(process.env.WORKER_POLL_MS ?? 2000));
let stopping = false;
let lastScheduleAt = 0;
let lastPruneAt = 0;

process.on("SIGTERM", () => { stopping = true; });
process.on("SIGINT", () => { stopping = true; });

async function run() {
  console.info(`JayTech worker ${workerId} started`);
  while (!stopping) {
    if (Date.now() - lastScheduleAt >= 30_000) {
      await scheduleMaintenance();
      lastScheduleAt = Date.now();
    }
    if (Date.now() - lastPruneAt >= 24 * 60 * 60_000) {
      await pruneHistoricalRecords().catch((error) => console.error("Historical retention prune failed", error));
      lastPruneAt = Date.now();
    }
    const job = await claimJob(workerId);
    if (!job) {
      await wait(pollMs);
      continue;
    }
    try {
      await processJob(job);
      await completeJob(job.id);
    } catch (error) {
      console.error(`Job ${job.id} (${job.type}) failed`, error);
      await failJob(job, error);
    }
  }
  await db.$disconnect();
}

run().catch(async (error) => {
  console.error("Worker stopped unexpectedly", error);
  await db.$disconnect();
  process.exit(1);
});

function wait(milliseconds: number) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

async function scheduleMaintenance() {
  const minute = Math.floor(Date.now() / 60_000);
  // The pilot mANTBox has limited RAM. Radio/health sampling every two minutes is
  // sufficient for the dashboard; usage/session accounting remains one minute.
  const monitoringSlot = Math.floor(Date.now() / 120_000);
  const tenants = await db.tenant.findMany({ where: { status: { in: ["ACTIVE", "TRIAL"] } }, select: { id: true } });
  for (const tenant of tenants) {
    await enqueueJob({ tenantId: tenant.id, type: JobType.RECONCILE_EXPIRY, payload: { tenantId: tenant.id }, uniqueKey: `expiry:${minute}` });
    await enqueueJob({ tenantId: tenant.id, type: JobType.SYNC_SNMP_DEVICES, payload: { tenantId: tenant.id }, uniqueKey: `snmp:${monitoringSlot}` });
  }
  const routers = await db.router.findMany({ select: { id: true, tenantId: true, device: { select: { connectorId: true } } } });
  for (const router of routers) {
    await enqueueJob({ tenantId: router.tenantId, connectorId: router.device?.connectorId ?? undefined, type: JobType.SYNC_MONITORING, payload: { routerId: router.id }, uniqueKey: `monitor:${router.id}:${monitoringSlot}` });
    await enqueueJob({ tenantId: router.tenantId, connectorId: router.device?.connectorId ?? undefined, type: JobType.SYNC_USAGE, payload: { routerId: router.id }, uniqueKey: `usage:${router.id}:${minute}` });
    if (minute % 5 === 0) await enqueueJob({ tenantId: router.tenantId, connectorId: router.device?.connectorId ?? undefined, type: JobType.SYNC_ROUTER, payload: { routerId: router.id }, uniqueKey: `router:${router.id}:${minute}` });
  }
  if (minute % 5 === 0) {
    const controllers = await db.networkController.findMany({ select: { id: true, tenantId: true } });
    for (const controller of controllers) {
      await enqueueJob({
        tenantId: controller.tenantId,
        type: JobType.SYNC_CONTROLLER,
        payload: { controllerId: controller.id },
        uniqueKey: `controller:${controller.id}:${minute}`,
      });
    }
  }
  if (minute % 15 === 0) {
    const pending = await db.payment.findMany({ where: { status: { in: ["INITIALIZED", "PENDING"] }, createdAt: { gte: new Date(Date.now() - 72 * 60 * 60_000) } }, select: { tenantId: true, providerReference: true, orderId: true } });
    for (const payment of pending) await enqueueJob({ tenantId: payment.tenantId, type: JobType.VERIFY_PAYMENT, payload: { reference: payment.providerReference }, orderId: payment.orderId, uniqueKey: `reconcile:${payment.providerReference}:${Math.floor(minute / 15)}` });
  }
}
