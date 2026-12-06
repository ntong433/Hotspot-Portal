import Link from "next/link";
import { AppContent, Card } from "@/components/ui/admin-primitives";
import { StatusPill } from "@/components/status-pill";
import { requireAdmin } from "@/lib/auth";
import { db } from "@/lib/db";

const STATUSES = ["PENDING", "RUNNING", "SUCCEEDED", "FAILED", "DEAD"] as const;

export default async function JobsPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string }>;
}) {
  const admin = await requireAdmin();
  const { status } = await searchParams;
  const selected = STATUSES.find((value) => value === status);
  const jobs = await db.job.findMany({
    where: { tenantId: admin.tenantId, ...(selected ? { status: selected } : {}) },
    orderBy: { createdAt: "desc" },
    take: 200,
  });

  return (
    <AppContent
      title="Provisioning & background jobs"
      breadcrumbs={[{ label: "Overview", href: "/admin" }, { label: "Jobs" }]}
    >
      <div className="d-flex flex-wrap gap-2 mb-3">
        <Link
          href="/admin/jobs"
          className={`btn btn-sm ${!selected ? "btn-primary" : "btn-outline-secondary"}`}
        >
          All
        </Link>
        {STATUSES.map((s) => (
          <Link
            key={s}
            href={`/admin/jobs?status=${s}`}
            className={`btn btn-sm ${selected === s ? "btn-primary" : "btn-outline-secondary"}`}
          >
            {s}
          </Link>
        ))}
      </div>

      <Card title="Durable queue" theme="info">
        <p className="text-secondary small">
          Jobs survive web or worker restarts. Failed RouterOS provisioning retries with backoff and never marks a
          voucher ready early.
        </p>
        <div className="table-responsive">
          <table className="table align-middle table-hover mb-0">
            <thead>
              <tr>
                <th>Type</th>
                <th>Status</th>
                <th>Attempts</th>
                <th>Next run</th>
                <th>Worker</th>
                <th>Error</th>
                <th>Created</th>
              </tr>
            </thead>
            <tbody>
              {jobs.map((job) => (
                <tr key={job.id}>
                  <td className="fw-medium small">{job.type.replaceAll("_", " ")}</td>
                  <td>
                    <StatusPill value={job.status} />
                  </td>
                  <td className="tabular-nums small">
                    {job.attempts}/{job.maxAttempts}
                  </td>
                  <td className="tabular-nums small text-secondary">{job.runAt.toLocaleString("en-NG")}</td>
                  <td className="small font-monospace text-secondary">{job.lockedBy ?? "—"}</td>
                  <td className="small text-danger">{job.lastError ?? "—"}</td>
                  <td className="tabular-nums small text-secondary">{job.createdAt.toLocaleString("en-NG")}</td>
                </tr>
              ))}
              {!jobs.length && (
                <tr>
                  <td colSpan={7} className="text-center text-secondary py-4">
                    No background jobs match this filter.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </AppContent>
  );
}
