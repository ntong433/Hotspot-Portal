import Link from "next/link";
import { AppContent, Card, InfoBox } from "@/components/ui/admin-primitives";
import { Alert } from "@/components/ui/alert";
import { Icon } from "@/components/ui/icons";
import { db } from "@/lib/db";
import { StatusPill } from "@/components/status-pill";
import { formatBytes } from "@/lib/format";
import { suspendSubscription, unsuspendSubscription, extendSubscription } from "@/actions/operations";
import { requireAdmin } from "@/lib/auth";

export default async function SubscriptionsPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; q?: string; success?: string; error?: string }>;
}) {
  const admin = await requireAdmin();
  const { status, q, success, error } = await searchParams;

  const whereClause = {
    tenantId: admin.tenantId,
    ...(status && ["PENDING", "ACTIVE", "SUSPENDED", "EXPIRED", "CANCELLED"].includes(status)
      ? { status: status as "ACTIVE" }
      : {}),
    ...(q
      ? {
          OR: [
            { customer: { firstName: { contains: q, mode: "insensitive" as const } } },
            { customer: { lastName: { contains: q, mode: "insensitive" as const } } },
            { customer: { phone: { contains: q } } },
            { voucher: { username: { contains: q, mode: "insensitive" as const } } },
          ],
        }
      : {}),
  };

  const [subscriptions, activeCount, suspendedCount, expiredCount] = await Promise.all([
    db.subscription.findMany({
      where: whereClause,
      include: {
        customer: true,
        plan: true,
        voucher: { include: { router: true } },
      },
      orderBy: { createdAt: "desc" },
      take: 100,
    }),
    db.subscription.count({ where: { tenantId: admin.tenantId, status: "ACTIVE" } }),
    db.subscription.count({ where: { tenantId: admin.tenantId, status: "SUSPENDED" } }),
    db.subscription.count({ where: { tenantId: admin.tenantId, status: "EXPIRED" } }),
  ]);

  return (
    <AppContent
      title="Customer Subscriptions"
      breadcrumbs={[{ label: "Overview", href: "/admin" }, { label: "Subscriptions" }]}
    >
      {success && <Alert variant="success" dismissible>{success}</Alert>}
      {error && <Alert variant="danger" dismissible>{error}</Alert>}

      <div className="row g-3 mb-4">
        <div className="col-md-4">
          <InfoBox icon="bi bi-broadcast" text="Active Subscriptions" title={String(activeCount)} theme="success" />
        </div>
        <div className="col-md-4">
          <InfoBox icon="bi bi-pause-circle" text="Suspended" title={String(suspendedCount)} theme="warning" />
        </div>
        <div className="col-md-4">
          <InfoBox icon="bi bi-calendar-x" text="Expired" title={String(expiredCount)} theme="secondary" />
        </div>
      </div>

      <Card title="Subscription Ledger & Network State" theme="primary">
        <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
          <form className="d-flex flex-wrap gap-2 flex-grow-1">
            <input
              className="form-control"
              style={{ maxWidth: 240 }}
              name="q"
              defaultValue={q}
              placeholder="Search customer, phone, account"
            />
            <select className="form-select" style={{ maxWidth: 160 }} name="status" defaultValue={status ?? ""}>
              <option value="">All Statuses</option>
              <option value="PENDING">Pending first login</option>
              <option value="ACTIVE">Active</option>
              <option value="SUSPENDED">Suspended</option>
              <option value="EXPIRED">Expired</option>
              <option value="CANCELLED">Cancelled</option>
            </select>
            <button className="btn btn-primary" type="submit">
              Filter
            </button>
            {(q || status) && (
              <Link href="/admin/subscriptions" className="btn btn-outline-secondary">
                Clear
              </Link>
            )}
          </form>
        </div>

        <div className="table-responsive">
          <table className="table align-middle table-hover">
            <thead>
              <tr>
                <th>Customer</th>
                <th>HotSpot Account</th>
                <th>Plan & Speeds</th>
                <th>Status</th>
                <th>Data Usage</th>
                <th>Expiration</th>
                <th>Operations</th>
              </tr>
            </thead>
            <tbody>
              {subscriptions.map((item) => (
                <tr key={item.id} className={item.status === "SUSPENDED" ? "table-warning" : ""}>
                  <td>
                    <Link href={`/admin/customers/${item.customerId}`} className="fw-semibold text-decoration-none">
                      {item.customer.firstName} {item.customer.lastName}
                    </Link>
                    <div className="small text-secondary">{item.customer.phone}</div>
                  </td>
                  <td className="font-monospace">
                    <code>{item.voucher.username}</code>
                    <div className="small text-secondary">{item.voucher.router.name}</div>
                  </td>
                  <td>
                    <strong>{item.plan.name}</strong>
                    <div className="small text-secondary">
                      {item.simultaneousDevices} dev · {item.downloadKbps / 1000}M ↓ / {item.uploadKbps / 1000}M ↑
                    </div>
                  </td>
                  <td>
                    <StatusPill value={item.status} />
                  </td>
                  <td>
                    <div>
                      {formatBytes(item.usedBytes)} / {formatBytes(item.quotaBytes)}
                    </div>
                    <div className="progress mt-1" style={{ height: "4px" }}>
                      <div
                        className={`progress-bar ${Number(item.usedBytes) / Number(item.quotaBytes) > 0.9 ? "bg-danger" : "bg-primary"}`}
                        style={{
                          width: `${Math.min(100, Math.round((Number(item.usedBytes) / Number(item.quotaBytes || 1)) * 100))}%`,
                        }}
                      />
                    </div>
                  </td>
                  <td>
                    <div>{item.plan.activationPolicy === "FIRST_LOGIN" && !item.voucher.activatedAt ? "Starts on first paid login" : item.expiresAt.toLocaleString("en-NG")}</div>
                    <div className="small text-secondary">
                      {item.plan.activationPolicy === "FIRST_LOGIN" && !item.voucher.activatedAt ? "Not activated" : item.expiresAt > new Date() ? "Valid" : "Expired"}
                    </div>
                  </td>
                  <td>
                    <div className="d-flex flex-wrap gap-1">
                      {item.status === "ACTIVE" && (
                        <form action={suspendSubscription} className="d-flex gap-1">
                          <input type="hidden" name="subscriptionId" value={item.id} />
                          <input
                            className="form-control form-control-sm"
                            name="reason"
                            required
                            minLength={5}
                            placeholder="Reason"
                            style={{ maxWidth: 120 }}
                          />
                          <button className="btn btn-sm btn-outline-danger" type="submit" title="Disconnect & Suspend">
                            Suspend
                          </button>
                        </form>
                      )}

                      {item.status === "SUSPENDED" && (
                        <form action={unsuspendSubscription}>
                          <input type="hidden" name="subscriptionId" value={item.id} />
                          <button className="btn btn-sm btn-success" type="submit" title="Reactivate on Router">
                            <Icon name="play" size={14} />
                            <span>Unsuspend</span>
                          </button>
                        </form>
                      )}

                      {/* EXTEND SUBSCRIPTION MODAL/DROPDOWN */}
                      <details className="dropdown d-inline">
                        <summary className="btn btn-sm btn-outline-secondary">Extend</summary>
                        <div
                          className="p-3 bg-white border rounded shadow-sm position-absolute"
                          style={{ zIndex: 1050, minWidth: 220, right: "1rem" }}
                        >
                          <div className="fw-semibold small mb-2">Extend Validity & Quota</div>
                          <form action={extendSubscription} className="d-grid gap-2">
                            <input type="hidden" name="subscriptionId" value={item.id} />
                            <div>
                              <label className="form-label small mb-1">Add Hours</label>
                              <input className="form-control form-control-sm" type="number" name="additionalHours" min="0" defaultValue="0" />
                            </div>
                            <div>
                              <label className="form-label small mb-1">Add Days</label>
                              <input className="form-control form-control-sm" type="number" name="additionalDays" min="0" defaultValue="1" />
                            </div>
                            <div>
                              <label className="form-label small mb-1">Add Quota (GB)</label>
                              <input className="form-control form-control-sm" type="number" name="additionalGb" min="0" defaultValue="0" />
                            </div>
                            <button className="btn btn-primary btn-sm mt-1" type="submit">
                              Apply Extension
                            </button>
                          </form>
                        </div>
                      </details>
                    </div>
                  </td>
                </tr>
              ))}
              {!subscriptions.length && (
                <tr>
                  <td colSpan={7} className="text-center text-secondary py-4">
                    No subscriptions found.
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
