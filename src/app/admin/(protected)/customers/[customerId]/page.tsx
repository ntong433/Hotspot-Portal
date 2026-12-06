import Link from "next/link";
import { notFound } from "next/navigation";
import { AppContent, Card, InfoBox } from "@/components/ui/admin-primitives";
import { Alert } from "@/components/ui/alert";
import { Icon } from "@/components/ui/icons";
import { db } from "@/lib/db";
import { StatusPill } from "@/components/status-pill";
import { formatBytes, formatNaira } from "@/lib/format";
import { requireAdmin } from "@/lib/auth";
import {
  updateCustomer,
  suspendCustomer,
  reactivateCustomer,
  resetCustomerHotspotPassword,
  generateVoucher,
  revokeVoucher,
  disconnectHotspotSession,
} from "@/actions/operations";

export default async function CustomerDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ customerId: string }>;
  searchParams: Promise<{ success?: string; error?: string }>;
}) {
  const admin = await requireAdmin();
  const { customerId } = await params;
  const { success, error } = await searchParams;

  const [customer, sites, plans, routers] = await Promise.all([
    db.customer.findFirst({
      where: { id: customerId, tenantId: admin.tenantId },
      include: {
        site: true,
        vouchers: {
          include: {
            plan: true,
            router: true,
            subscription: true,
          },
          orderBy: { createdAt: "desc" },
        },
        orders: {
          include: {
            plan: true,
            payments: true,
          },
          orderBy: { createdAt: "desc" },
        },
      },
    }),
    db.site.findMany({ where: { tenantId: admin.tenantId } }),
    db.plan.findMany({ where: { tenantId: admin.tenantId, active: true }, orderBy: { name: "asc" } }),
    db.router.findMany({ where: { tenantId: admin.tenantId, status: { in: ["ONLINE", "DEGRADED"] } } }),
  ]);

  if (!customer) notFound();

  // Find active HotSpot sessions for any of this customer's vouchers
  const customerUsernames = customer.vouchers.map((v) => v.username);
  const activeSessions = customerUsernames.length > 0
    ? await db.hotspotSession.findMany({
        where: {
          tenantId: admin.tenantId,
          username: { in: customerUsernames },
          active: true,
        },
        include: { router: true },
        orderBy: { startedAt: "desc" },
      })
    : [];

  return (
    <AppContent
      title={`Customer: ${customer.firstName} ${customer.lastName}`}
      breadcrumbs={[
        { label: "Overview", href: "/admin" },
        { label: "Customers", href: "/admin/customers" },
        { label: `${customer.firstName} ${customer.lastName}` },
      ]}
    >
      {success && <Alert variant="success" dismissible>{success}</Alert>}
      {error && <Alert variant="danger" dismissible>{error}</Alert>}

      <div className="row g-3 mb-4">
        <div className="col-md-3">
          <InfoBox
            icon="bi bi-person-badge"
            text="Account Status"
            title={customer.status}
            theme={customer.status === "ACTIVE" ? "success" : "warning"}
          />
        </div>
        <div className="col-md-3">
          <InfoBox icon="bi bi-ticket-perforated" text="Vouchers" title={String(customer.vouchers.length)} theme="primary" />
        </div>
        <div className="col-md-3">
          <InfoBox icon="bi bi-wifi" text="Live Sessions" title={String(activeSessions.length)} theme="info" />
        </div>
        <div className="col-md-3">
          <InfoBox icon="bi bi-cart-check" text="Orders Fulfilled" title={String(customer.orders.length)} theme="secondary" />
        </div>
      </div>

      <div className="row g-4">
        {/* EDIT PROFILE FORM */}
        <div className="col-lg-7">
          <Card title="Edit Customer Profile" theme="primary">
            <form action={updateCustomer} className="d-grid gap-3">
              <input type="hidden" name="customerId" value={customer.id} />

              <div className="row g-2">
                <div className="col-6">
                  <label className="form-label small fw-semibold">First Name *</label>
                  <input
                    className="form-control"
                    name="firstName"
                    defaultValue={customer.firstName}
                    required
                    minLength={2}
                  />
                </div>
                <div className="col-6">
                  <label className="form-label small fw-semibold">Last Name *</label>
                  <input
                    className="form-control"
                    name="lastName"
                    defaultValue={customer.lastName}
                    required
                    minLength={2}
                  />
                </div>
              </div>

              <div className="row g-2">
                <div className="col-6">
                  <label className="form-label small fw-semibold">Email Address *</label>
                  <input
                    className="form-control"
                    type="email"
                    name="email"
                    defaultValue={customer.email}
                    required
                  />
                </div>
                <div className="col-6">
                  <label className="form-label small fw-semibold">Phone Number *</label>
                  <input
                    className="form-control"
                    name="phone"
                    defaultValue={customer.phone}
                    required
                  />
                </div>
              </div>

              <div>
                <label className="form-label small fw-semibold">Residential Address *</label>
                <textarea
                  className="form-control"
                  name="residentialAddress"
                  defaultValue={customer.residentialAddress}
                  rows={2}
                  required
                />
              </div>

              <div className="row g-2">
                <div className="col-6">
                  <label className="form-label small fw-semibold">Account Status</label>
                  <select className="form-select" name="status" defaultValue={customer.status}>
                    <option value="ACTIVE">Active</option>
                    <option value="SUSPENDED">Suspended (Cuts Router Access)</option>
                    <option value="CLOSED">Closed</option>
                  </select>
                </div>
                <div className="col-6">
                  <label className="form-label small fw-semibold">Associated Site</label>
                  <select className="form-select" name="siteId" defaultValue={customer.siteId ?? ""}>
                    <option value="">Default Site</option>
                    {sites.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="form-label small fw-semibold">Administrative Notes</label>
                <textarea
                  className="form-control"
                  name="notes"
                  defaultValue={customer.notes ?? ""}
                  rows={3}
                  placeholder="Record customer support notes, special arrangements..."
                />
              </div>

              <div className="d-flex justify-content-between align-items-center pt-2">
                <Link href="/admin/customers" className="btn btn-outline-secondary">
                  Cancel
                </Link>
                <button type="submit" className="btn btn-primary px-4">
                  <Icon name="save" size={15} />
                  <span>Save Changes</span>
                </button>
              </div>
            </form>
          </Card>
        </div>

        {/* CUSTOMER CONTROLS & DIRECT ISSUE */}
        <div className="col-lg-5">
          <div className="d-grid gap-4">
            {/* QUICK ACTIONS CARD */}
            <Card title="Customer Account Actions" theme="info">
              <div className="d-grid gap-3">
                {customer.status === "ACTIVE" ? (
                  <div>
                    <label className="form-label small fw-semibold text-danger">Suspend Customer Access</label>
                    <p className="small text-secondary mb-2">
                      Disables customer&apos;s HotSpot credentials on RouterOS and terminates any ongoing sessions.
                    </p>
                    <form action={suspendCustomer} className="d-flex gap-2">
                      <input type="hidden" name="customerId" value={customer.id} />
                      <input
                        className="form-control form-control-sm"
                        name="reason"
                        placeholder="Suspension reason (min 5 chars)"
                        required
                        minLength={5}
                      />
                      <button type="submit" className="btn btn-sm btn-danger text-nowrap">
                        Suspend
                      </button>
                    </form>
                  </div>
                ) : (
                  <div>
                    <label className="form-label small fw-semibold text-success">Reactivate Customer Access</label>
                    <p className="small text-secondary mb-2">
                      Re-enables RouterOS accounts for active subscriptions.
                    </p>
                    <form action={reactivateCustomer}>
                      <input type="hidden" name="customerId" value={customer.id} />
                      <button type="submit" className="btn btn-sm btn-success">
                        <Icon name="check-circle" size={14} />
                        <span>Reactivate Customer</span>
                      </button>
                    </form>
                  </div>
                )}

                <hr className="my-1" />

                <div>
                  <label className="form-label small fw-semibold">Reset HotSpot Credentials</label>
                  <p className="small text-secondary mb-2">
                    Generates a new password, synchronizes to RouterOS, and terminates active sessions.
                  </p>
                  <form action={resetCustomerHotspotPassword} className="d-flex gap-2">
                    <input type="hidden" name="customerId" value={customer.id} />
                    <input
                      className="form-control form-control-sm"
                      name="password"
                      placeholder="New password (optional)"
                    />
                    <button type="submit" className="btn btn-sm btn-outline-warning text-nowrap">
                      Reset Password
                    </button>
                  </form>
                </div>
              </div>
            </Card>

            {/* DIRECT VOUCHER PROVISIONING CARD */}
            <Card title="Issue Voucher to Customer" theme="success">
              <p className="small text-secondary mb-3">
                Provision a new hourly, daily, or monthly voucher assigned directly to this customer.
              </p>
              <form action={generateVoucher} className="d-grid gap-2">
                <input type="hidden" name="customerId" value={customer.id} />

                <div>
                  <label className="form-label small fw-semibold">Select Internet Plan *</label>
                  <select className="form-select form-select-sm" name="planId" required>
                    <option value="">-- Choose package --</option>
                    {plans.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} ({p.durationValue} {p.durationUnit.toLowerCase()}) — {formatNaira(p.priceKobo)}
                      </option>
                    ))}
                  </select>
                </div>

                {routers.length > 0 && (
                  <div>
                    <label className="form-label small fw-semibold">Target Router (Optional)</label>
                    <select className="form-select form-select-sm" name="routerId" defaultValue="">
                      <option value="">Primary Active Router</option>
                      {routers.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.name} ({r.baseUrl})
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div>
                  <label className="form-label small fw-semibold">Administrative Note</label>
                  <input
                    className="form-control form-control-sm"
                    name="notes"
                    placeholder="e.g. Complimentary 1-hour access"
                  />
                </div>

                <button type="submit" className="btn btn-sm btn-success mt-1">
                  <Icon name="ticket" size={14} />
                  <span>Generate &amp; Provision Voucher</span>
                </button>
              </form>
            </Card>
          </div>
        </div>
      </div>

      {/* ACTIVE HOTSPOT SESSIONS */}
      <div className="row mt-4">
        <div className="col-12">
          <Card title="Active HotSpot Sessions" theme="info">
            <div className="table-responsive">
              <table className="table align-middle">
                <thead>
                  <tr>
                    <th>Username</th>
                    <th>IP / MAC Address</th>
                    <th>Server / Router</th>
                    <th>Uptime</th>
                    <th>Bytes In / Out</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {activeSessions.map((session) => (
                    <tr key={session.id}>
                      <td className="font-monospace fw-semibold">{session.username}</td>
                      <td>
                        <div>{session.ipAddress}</div>
                        <div className="small text-secondary">{session.macAddress}</div>
                      </td>
                      <td>
                        <div>{session.router.name}</div>
                        <div className="small text-secondary">{session.serverName ?? "Hotspot"}</div>
                      </td>
                      <td>{Math.round(session.sessionSeconds / 60)} mins</td>
                      <td>
                        {formatBytes(session.bytesIn)} ↓ / {formatBytes(session.bytesOut)} ↑
                      </td>
                      <td>
                        <form action={disconnectHotspotSession}>
                          <input type="hidden" name="sessionId" value={session.id} />
                          <button type="submit" className="btn btn-sm btn-outline-danger">
                            <Icon name="x-circle" size={14} />
                            <span>Disconnect</span>
                          </button>
                        </form>
                      </td>
                    </tr>
                  ))}
                  {!activeSessions.length && (
                    <tr>
                      <td colSpan={6} className="text-center text-secondary py-3">
                        No active network sessions right now.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      </div>

      {/* CUSTOMER VOUCHERS */}
      <div className="row mt-4">
        <div className="col-12">
          <Card title="Customer Vouchers & Service Entitlements" theme="primary">
            <div className="table-responsive">
              <table className="table align-middle">
                <thead>
                  <tr>
                    <th>HotSpot Username</th>
                    <th>Service Plan</th>
                    <th>Duration / Validity</th>
                    <th>Router Status</th>
                    <th>Expires</th>
                    <th>Created</th>
                    <th>Control</th>
                  </tr>
                </thead>
                <tbody>
                  {customer.vouchers.map((v) => (
                    <tr key={v.id}>
                      <td>
                        <code className="fw-bold">{v.username}</code>
                        {v.notes && <div className="small text-secondary">{v.notes}</div>}
                      </td>
                      <td>
                        <strong>{v.plan.name}</strong>
                        <div className="small text-secondary">{formatNaira(v.plan.priceKobo)}</div>
                      </td>
                      <td>
                        <span className="badge bg-info me-1">
                          {v.plan.durationValue} {v.plan.durationUnit.toLowerCase()}
                        </span>
                        <div className="small text-secondary">
                          {v.plan.timeLimitType === "ACCUMULATED_ONLINE_TIME" ? "Accumulated Online Time" : "Elapsed Validity"}
                        </div>
                      </td>
                      <td>
                        <StatusPill value={v.status} />
                        {v.provisionedAt && (
                          <div className="small text-success">
                            Provisioned {v.provisionedAt.toLocaleDateString("en-NG")}
                          </div>
                        )}
                      </td>
                      <td>
                        {v.subscription ? (
                          <div>
                            <div>{v.subscription.expiresAt.toLocaleString("en-NG")}</div>
                            <div className="small text-secondary">
                              Quota: {formatBytes(v.subscription.usedBytes)} / {formatBytes(v.subscription.quotaBytes)}
                            </div>
                          </div>
                        ) : (
                          "N/A"
                        )}
                      </td>
                      <td>{v.createdAt.toLocaleDateString("en-NG")}</td>
                      <td>
                        {v.status !== "REVOKED" && (
                          <form action={revokeVoucher} className="d-flex gap-1">
                            <input type="hidden" name="voucherId" value={v.id} />
                            <input
                              className="form-control form-control-sm"
                              name="reason"
                              placeholder="Revoke reason"
                              required
                              minLength={5}
                              style={{ maxWidth: 140 }}
                            />
                            <button type="submit" className="btn btn-sm btn-outline-danger text-nowrap">
                              Revoke
                            </button>
                          </form>
                        )}
                      </td>
                    </tr>
                  ))}
                  {!customer.vouchers.length && (
                    <tr>
                      <td colSpan={7} className="text-center text-secondary py-3">
                        No vouchers issued to this customer yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      </div>

      {/* BILLING AND ORDERS */}
      <div className="row mt-4 mb-4">
        <div className="col-12">
          <Card title="Billing & Purchase History" theme="secondary">
            <div className="table-responsive">
              <table className="table align-middle">
                <thead>
                  <tr>
                    <th>Order Reference</th>
                    <th>Plan</th>
                    <th>Amount</th>
                    <th>Order Status</th>
                    <th>Payment Reference</th>
                    <th>Date</th>
                  </tr>
                </thead>
                <tbody>
                  {customer.orders.map((o) => (
                    <tr key={o.id}>
                      <td className="font-monospace small">{o.reference}</td>
                      <td>{o.plan.name}</td>
                      <td>{formatNaira(o.amountKobo)}</td>
                      <td>
                        <StatusPill value={o.status} />
                      </td>
                      <td>
                        {o.payments[0] ? (
                          <div>
                            <span className="badge bg-light text-dark">{o.payments[0].provider}</span>
                            <div className="small font-monospace">{o.payments[0].providerReference}</div>
                          </div>
                        ) : (
                          <span className="text-secondary small">Admin Issued</span>
                        )}
                      </td>
                      <td>{o.createdAt.toLocaleString("en-NG")}</td>
                    </tr>
                  ))}
                  {!customer.orders.length && (
                    <tr>
                      <td colSpan={6} className="text-center text-secondary py-3">
                        No purchase records for this customer.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      </div>
    </AppContent>
  );
}
