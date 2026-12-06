import { notFound } from "next/navigation";
import { approveAndApplyChangePlan } from "@/actions/routers";
import { StatusPill } from "@/components/status-pill";
import { AppContent, Card } from "@/components/ui/admin-primitives";
import { Alert } from "@/components/ui/alert";
import { SubmitButton } from "@/components/ui/button";
import { Icon } from "@/components/ui/icons";
import { requireAdmin } from "@/lib/auth";
import { db } from "@/lib/db";

export default async function ChangePlanPage({
  params,
  searchParams,
}: {
  params: Promise<{ planId: string }>;
  searchParams: Promise<{ error?: string }>;
}) {
  const [{ planId }, { error }] = await Promise.all([params, searchParams]);
  const admin = await requireAdmin();
  const plan = await db.routerChangePlan.findFirst({
    where: { id: planId, tenantId: admin.tenantId },
    include: { router: true, items: { orderBy: { position: "asc" } }, approvedBy: true },
  });
  if (!plan) notFound();
  const blockers = plan.items.filter((item) => objectValue(item.command).method === "MANUAL_BLOCKER");

  return (
    <AppContent
      title="Review change plan"
      breadcrumbs={[{ label: "Change plans", href: "/admin/change-plans" }, { label: plan.title }]}
      actions={<StatusPill value={plan.status} />}
    >
      {error && (
        <Alert variant="danger" dismissible>
          {error}
        </Alert>
      )}
      {blockers.length > 0 && (
        <Alert variant="warning" title="Approval blocked">
          Resolve the items marked Blocker, run read-only discovery again and generate a fresh plan. No partial plan
          can be applied.
        </Alert>
      )}

      <div className="row g-4">
        <div className="col-xl-8">
          <Card title={plan.title} theme="warning">
            <div className="d-flex flex-wrap gap-2 align-items-center mb-3">
              <StatusPill value={plan.status} />
              <span className="status-badge status-badge--danger">{plan.riskLevel} risk</span>
              <span className="small text-secondary">Router: {plan.router.name}</span>
            </div>
            <p className="text-secondary">{plan.summary}</p>
            <div className="table-responsive">
              <table className="table align-middle mb-0">
                <thead>
                  <tr>
                    <th>#</th>
                    <th>Resource</th>
                    <th>Action</th>
                    <th>Desired state</th>
                    <th>Risk</th>
                  </tr>
                </thead>
                <tbody>
                  {plan.items.map((item) => {
                    const command = objectValue(item.command);
                    return (
                      <tr key={item.id}>
                        <td className="tabular-nums">{item.position + 1}</td>
                        <td className="font-monospace small">{item.resource}</td>
                        <td>{item.action}</td>
                        <td>
                          <pre className="small mb-0 text-wrap">{JSON.stringify(item.desiredData, null, 2)}</pre>
                          {command.method === "MANUAL_BLOCKER" && (
                            <div className="text-warning small mt-2">
                              <strong>Blocker:</strong> {String(command.reason ?? "Manual prerequisite required")}
                            </div>
                          )}
                        </td>
                        <td>
                          {command.method === "MANUAL_BLOCKER" ? (
                            <span className="status-badge status-badge--warning">Blocker</span>
                          ) : item.destructive ? (
                            <span className="status-badge status-badge--danger">May disconnect</span>
                          ) : (
                            <span className="status-badge status-badge--success">Additive</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Card>
        </div>

        <div className="col-xl-4">
          <Card title="Safety approval gate" theme="danger">
            {plan.status === "DRAFT" && !blockers.length ? (
              <form action={approveAndApplyChangePlan} className="d-grid gap-3">
                <input type="hidden" name="changePlanId" value={plan.id} />
                <p className="small text-secondary mb-0">
                  The worker takes a router backup, applies only allow-listed REST resources in order, and stops on the
                  first error.
                </p>
                <div>
                  <label className="form-label" htmlFor="cp-alternate-access">
                    Verified alternate access path
                  </label>
                  <textarea
                    id="cp-alternate-access"
                    className="form-control"
                    name="alternateAccess"
                    required
                    minLength={10}
                    rows={3}
                    placeholder="Example: SFP management link tested from…"
                  />
                </div>
                <div>
                  <label className="form-label" htmlFor="cp-confirm">
                    Type APPROVE
                  </label>
                  <input
                    id="cp-confirm"
                    className="form-control font-monospace"
                    name="confirmation"
                    required
                    placeholder="APPROVE"
                  />
                </div>
                <SubmitButton className="btn-danger" pendingLabel="Queueing apply…">
                  <Icon name="shield-alert" size={15} />
                  <span>Approve and queue apply</span>
                </SubmitButton>
              </form>
            ) : plan.status === "DRAFT" ? (
              <div>
                <StatusPill value="CONFIGURATION REQUIRED" />
                <ul className="small mt-3 mb-0">
                  {blockers.map((item) => (
                    <li key={item.id}>
                      <strong>{item.resource}:</strong>{" "}
                      {String(objectValue(item.command).reason ?? "Resolve this prerequisite")}
                    </li>
                  ))}
                </ul>
              </div>
            ) : (
              <dl className="row small mb-0">
                <dt className="col-5 text-secondary">Status</dt>
                <dd className="col-7">
                  <StatusPill value={plan.status} />
                </dd>
                <dt className="col-5 text-secondary">Approved by</dt>
                <dd className="col-7">{plan.approvedBy?.name ?? "—"}</dd>
                <dt className="col-5 text-secondary">Alternate path</dt>
                <dd className="col-7">{plan.alternateAccess ?? "—"}</dd>
                {plan.error && (
                  <>
                    <dt className="col-5 text-secondary">Error</dt>
                    <dd className="col-7 text-danger">{plan.error}</dd>
                  </>
                )}
              </dl>
            )}
          </Card>

          <Alert variant="info" title="Recovery guidance">
            Keep WinBox open on the isolated management path and retain the generated backup before moving radios or
            bridge ports.
          </Alert>
        </div>
      </div>
    </AppContent>
  );
}

function objectValue(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}
