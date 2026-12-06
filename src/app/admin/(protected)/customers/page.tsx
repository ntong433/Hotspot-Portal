import Link from "next/link";
import { AppContent, Card, InfoBox } from "@/components/ui/admin-primitives";
import { Alert } from "@/components/ui/alert";
import { Icon } from "@/components/ui/icons";
import { db } from "@/lib/db";
import { StatusPill } from "@/components/status-pill";
import { requireAdmin } from "@/lib/auth";
import { createCustomer, suspendCustomer, reactivateCustomer } from "@/actions/operations";

export default async function CustomersPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; status?: string; site?: string; success?: string; error?: string }>;
}) {
  const admin = await requireAdmin();
  const { q, status, site, success, error } = await searchParams;

  const whereClause = {
    tenantId: admin.tenantId,
    ...(status && ["ACTIVE", "SUSPENDED", "CLOSED"].includes(status) ? { status: status as "ACTIVE" } : {}),
    ...(site ? { siteId: site } : {}),
    ...(q
      ? {
          OR: [
            { firstName: { contains: q, mode: "insensitive" as const } },
            { lastName: { contains: q, mode: "insensitive" as const } },
            { email: { contains: q, mode: "insensitive" as const } },
            { phone: { contains: q } },
          ],
        }
      : {}),
  };

  const [customers, totalCount, activeCount, suspendedCount, sites] = await Promise.all([
    db.customer.findMany({
      where: whereClause,
      include: {
        site: true,
        _count: { select: { orders: true, subscriptions: true, vouchers: true } },
      },
      orderBy: { createdAt: "desc" },
      take: 100,
    }),
    db.customer.count({ where: { tenantId: admin.tenantId } }),
    db.customer.count({ where: { tenantId: admin.tenantId, status: "ACTIVE" } }),
    db.customer.count({ where: { tenantId: admin.tenantId, status: "SUSPENDED" } }),
    db.site.findMany({ where: { tenantId: admin.tenantId }, select: { id: true, name: true } }),
  ]);

  return (
    <AppContent
      title="Customer Management"
      breadcrumbs={[{ label: "Overview", href: "/admin" }, { label: "Customers" }]}
    >
      {success && <Alert variant="success" dismissible>{success}</Alert>}
      {error && <Alert variant="danger" dismissible>{error}</Alert>}

      <div className="row g-3 mb-4">
        <div className="col-md-4">
          <InfoBox icon="bi bi-people" text="Total Customers" title={String(totalCount)} theme="primary" />
        </div>
        <div className="col-md-4">
          <InfoBox icon="bi bi-person-check" text="Active Customers" title={String(activeCount)} theme="success" />
        </div>
        <div className="col-md-4">
          <InfoBox icon="bi bi-person-x" text="Suspended" title={String(suspendedCount)} theme="warning" />
        </div>
      </div>

      <div className="row g-4">
        <div className="col-xl-8">
          <Card title="Registered Customers" theme="primary">
            <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
              <form className="d-flex flex-wrap gap-2 flex-grow-1">
                <input
                  className="form-control"
                  style={{ maxWidth: 260 }}
                  name="q"
                  defaultValue={q}
                  placeholder="Search name, email, phone"
                />
                <select className="form-select" style={{ maxWidth: 160 }} name="status" defaultValue={status ?? ""}>
                  <option value="">All Statuses</option>
                  <option value="ACTIVE">Active</option>
                  <option value="SUSPENDED">Suspended</option>
                  <option value="CLOSED">Closed</option>
                </select>
                {sites.length > 0 && (
                  <select className="form-select" style={{ maxWidth: 180 }} name="site" defaultValue={site ?? ""}>
                    <option value="">All Sites</option>
                    {sites.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                )}
                <button className="btn btn-primary" type="submit">
                  Filter
                </button>
                {(q || status || site) && (
                  <Link href="/admin/customers" className="btn btn-outline-secondary">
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
                    <th>Contact</th>
                    <th>Site / Address</th>
                    <th>Status</th>
                    <th>Vouchers</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {customers.map((c) => (
                    <tr key={c.id}>
                      <td>
                        <Link href={`/admin/customers/${c.id}`} className="fw-bold text-decoration-none">
                          {c.firstName} {c.lastName}
                        </Link>
                        <div className="small text-secondary">Joined {c.createdAt.toLocaleDateString("en-NG")}</div>
                      </td>
                      <td>
                        <a href={`mailto:${c.email}`} className="text-decoration-none">
                          {c.email}
                        </a>
                        <div className="small text-secondary">{c.phone}</div>
                      </td>
                      <td>
                        <div className="small fw-semibold">{c.site?.name ?? "General Tenant"}</div>
                        <div className="small text-secondary text-truncate" style={{ maxWidth: 200 }}>
                          {c.residentialAddress}
                        </div>
                      </td>
                      <td>
                        <StatusPill value={c.status} />
                      </td>
                      <td>
                        <span className="badge bg-secondary me-1">{c._count.vouchers} vouchers</span>
                        <span className="badge bg-light text-dark">{c._count.orders} orders</span>
                      </td>
                      <td>
                        <div className="d-flex gap-1">
                          <Link href={`/admin/customers/${c.id}`} className="btn btn-sm btn-outline-primary" title="Edit Customer">
                            <Icon name="edit" size={14} />
                            <span>Edit</span>
                          </Link>
                          {c.status === "ACTIVE" ? (
                            <form action={suspendCustomer}>
                              <input type="hidden" name="customerId" value={c.id} />
                              <input type="hidden" name="reason" value="Administrative hold" />
                              <button
                                type="submit"
                                className="btn btn-sm btn-outline-warning"
                                title="Suspend Customer & Disconnect Active Sessions"
                              >
                                Suspend
                              </button>
                            </form>
                          ) : (
                            <form action={reactivateCustomer}>
                              <input type="hidden" name="customerId" value={c.id} />
                              <button
                                type="submit"
                                className="btn btn-sm btn-outline-success"
                                title="Reactivate Customer"
                              >
                                Reactivate
                              </button>
                            </form>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                  {!customers.length && (
                    <tr>
                      <td colSpan={6} className="text-center text-secondary py-4">
                        No matching customers found.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </Card>
        </div>

        <div className="col-xl-4">
          <Card title="New Customer Registration" theme="success">
            <p className="small text-secondary mb-3">
              Manually register a subscriber or pilot user into JayTech CRM. Customer can later purchase packages or have vouchers assigned directly.
            </p>
            <form action={createCustomer} className="d-grid gap-3">
              <div className="row g-2">
                <div className="col-6">
                  <label className="form-label small fw-semibold">First Name *</label>
                  <input className="form-control" name="firstName" required minLength={2} placeholder="e.g. Joy" />
                </div>
                <div className="col-6">
                  <label className="form-label small fw-semibold">Last Name *</label>
                  <input className="form-control" name="lastName" required minLength={2} placeholder="e.g. Tamuno" />
                </div>
              </div>

              <div>
                <label className="form-label small fw-semibold">Email Address *</label>
                <input
                  className="form-control"
                  type="email"
                  name="email"
                  required
                  placeholder="subscriber@example.com"
                />
              </div>

              <div>
                <label className="form-label small fw-semibold">Phone Number *</label>
                <input
                  className="form-control"
                  name="phone"
                  required
                  placeholder="08012345678 or +234..."
                />
              </div>

              <div>
                <label className="form-label small fw-semibold">Residential Address *</label>
                <textarea
                  className="form-control"
                  name="residentialAddress"
                  rows={2}
                  required
                  placeholder="Street / Compound address, Bonny Island"
                />
              </div>

              <div className="row g-2">
                <div className="col-6">
                  <label className="form-label small fw-semibold">Account Status</label>
                  <select className="form-select" name="status" defaultValue="ACTIVE">
                    <option value="ACTIVE">Active</option>
                    <option value="SUSPENDED">Suspended</option>
                  </select>
                </div>
                <div className="col-6">
                  <label className="form-label small fw-semibold">Associated Site</label>
                  <select className="form-select" name="siteId" defaultValue="">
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
                <label className="form-label small fw-semibold">Initial Password (Optional)</label>
                <input
                  className="form-control"
                  type="password"
                  name="password"
                  minLength={8}
                  placeholder="Leave blank to auto-generate"
                />
              </div>

              <div>
                <label className="form-label small fw-semibold">Administrative Notes</label>
                <textarea
                  className="form-control"
                  name="notes"
                  rows={2}
                  placeholder="Optional customer notes, billing preferences..."
                />
              </div>

              <button className="btn btn-success mt-2" type="submit">
                <Icon name="user-plus" size={15} />
                <span>Create Customer</span>
              </button>
            </form>
          </Card>
        </div>
      </div>
    </AppContent>
  );
}
