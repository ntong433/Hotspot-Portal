import { NextResponse } from "next/server";
import { authenticateConnector } from "@/lib/connectors/auth";
import { connectorJobResultSchema } from "@/lib/connectors/contracts";
import { db } from "@/lib/db";
import { completeJob, failJob } from "@/lib/jobs";
import { audit } from "@/lib/audit";

export async function POST(request: Request, context: { params: Promise<{ jobId: string }> }) {
  const connector = await authenticateConnector(request);
  if (!connector) return NextResponse.json({ error: "Unauthorized connector" }, { status: 401 });
  const parsed = connectorJobResultSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid job result", issues: parsed.error.issues }, { status: 400 });
  const { jobId } = await context.params;
  const job = await db.job.findFirst({ where: { id: jobId, tenantId: connector.tenantId, connectorId: connector.id, status: "RUNNING", lockedBy: `connector:${connector.id}` } });
  if (!job) return NextResponse.json({ error: "Connector job not found or not claimed" }, { status: 404 });
  if (parsed.data.success) await completeJob(job.id);
  else await failJob(job, new Error(parsed.data.error ?? "Connector reported an unspecified execution failure"));
  await audit({ tenantId: connector.tenantId, actorType: "SYSTEM", action: parsed.data.success ? "CONNECTOR_JOB_SUCCEEDED" : "CONNECTOR_JOB_FAILED", resourceType: "Job", resourceId: job.id, metadata: { connectorId: connector.id, result: parsed.data.result } });
  return NextResponse.json({ accepted: true, status: parsed.data.success ? "SUCCEEDED" : "RETRY_SCHEDULED" });
}
