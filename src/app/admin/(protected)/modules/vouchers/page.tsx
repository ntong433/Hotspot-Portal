import Link from "next/link";
import { AppContent, Card, InfoBox } from "@/components/ui/admin-primitives";
import { Alert } from "@/components/ui/alert";
import { Icon } from "@/components/ui/icons";
import { StatusPill } from "@/components/status-pill";
import { ConfirmButton } from "@/components/confirm-button";
import { VoucherRouterSync } from "@/components/voucher-router-sync";
import { requireAdmin } from "@/lib/auth";
import { db } from "@/lib/db";
import { formatBytes, formatNaira } from "@/lib/format";
import {
  generateVoucher,
  bulkGenerateVouchers,
  revokeVoucher,
} from "@/actions/operations";

export default async function VouchersPage({
  searchParams,
}: {
  searchParams: Promise<{
    batch?: string;
    q?: string;
    status?: string;
    success?: string;
    error?: string;
  }>;
}) {
  const admin = await requireAdmin();
  const { batch, q, status, success, error } = await searchParams;

  const voucherWhere = {
    tenantId: admin.tenantId,
    ...(status && ["PENDING", "ACTIVE", "PROVISIONING", "SUSPENDED", "EXPIRED", "REVOKED"].includes(status)
      ? { status: status as "ACTIVE" }
      : {}),
    ...(batch ? { batchId: batch } : {}),
    ...(q
      ? {
        OR: [
          { username: { contains: q, mode: "insensitive" as const } },
          { customer: { firstName: { contains: q, mode: "insensitive" as const } } },
          { customer: { lastName: { contains: q, mode: "insensitive" as const } } },
        ],
      }
      : {}),
  };

  const [vouchers, batches, plans, routers, customers, activeCount, revokedCount] = await Promise.all([
    db.voucher.findMany({
      where: voucherWhere,
      include: {
        customer: true,
        plan: true,
        router: true,
        subscription: true,
        batch: true,
      },
      orderBy: { createdAt: "desc" },
      take: 100,
    }),
    db.voucherBatch.findMany({
      where: { tenantId: admin.tenantId },
      include: {
        plan: true,
        _count: { select: { vouchers: true } },
      },
      orderBy: { createdAt: "desc" },
      take: 10,
    }),
    db.plan.findMany({ where: { tenantId: admin.tenantId, active: true }, orderBy: { name: "asc" } }),
    db.router.findMany({ where: { tenantId: admin.tenantId }, orderBy: { lastSeenAt: "desc" } }),
    db.customer.findMany({ where: { tenantId: admin.tenantId }, orderBy: { createdAt: "desc" }, take: 50 }),
    db.voucher.count({ where: { tenantId: admin.tenantId, status: "ACTIVE" } }),
    db.voucher.count({ where: { tenantId: admin.tenantId, status: "REVOKED" } }),
  ]);

  return (
    <AppContent
      title="HotSpot Voucher Management"
      breadcrumbs={[{ label: "Overview", href: "/admin" }, { label: "Vouchers" }]}
    >
      <VoucherRouterSync />
      {success && <Alert variant="success" dismissible>{success}</Alert>}
      {error && <Alert variant="danger" dismissible>{error}</Alert>}

      <div className="row g-3 mb-4">
        <div className="col-md-3">
          <InfoBox icon="bi bi-ticket-perforated" text="Total Ledger" title={String(vouchers.length)} theme="primary" />
        </div>
        <div className="col-md-3">
          <InfoBox icon="bi bi-check2-circle" text="Active on Router" title={String(activeCount)} theme="success" />
        </div>
        <div className="col-md-3">
          <InfoBox icon="bi bi-x-octagon" text="Revoked" title={String(revokedCount)} theme="danger" />
        </div>
        <div className="col-md-3">
          <InfoBox icon="bi bi-boxes" text="Batches Created" title={String(batches.length)} theme="info" />
        </div>
      </div>

      <div className="row g-4">
        {/* VOUCHER LEDGER */}
        <div className="col-xl-8">
          <Card title="HotSpot Voucher Ledger" theme="primary">
            <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
              <form className="d-flex flex-wrap gap-2 flex-grow-1">
                <input
                  className="form-control"
                  style={{ maxWidth: 220 }}
                  name="q"
                  defaultValue={q}
                  placeholder="Search code / username"
                />
                <select className="form-select" style={{ maxWidth: 160 }} name="status" defaultValue={status ?? ""}>
                  <option value="">All Statuses</option>
                  <option value="ACTIVE">Active (Provisioned)</option>
                  <option value="PENDING">Pending Provisioning</option>
                  <option value="SUSPENDED">Suspended</option>
                  <option value="REVOKED">Revoked</option>
                  <option value="EXPIRED">Expired</option>
                </select>
                <button className="btn btn-primary" type="submit">
                  Filter
                </button>
                {(q || status || batch) && (
                  <Link href="/admin/modules/vouchers" className="btn btn-outline-secondary">
                    Clear
                  </Link>
                )}
              </form>
            </div>

            <div className="table-responsive">
              <table className="table align-middle table-hover">
                <thead>
                  <tr>
                    <th>Voucher Code</th>
                    <th>Customer / Batch</th>
                    <th>Plan & Validity</th>
                    <th>Status</th>
                    <th>Provisioned Router</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {vouchers.map((voucher) => (
                    <tr key={voucher.id} className={voucher.status === "REVOKED" ? "table-danger text-muted" : ""}>
                      <td>
                        <code className="fw-bold fs-6">{voucher.username}</code>
                        {voucher.notes && <div className="small text-secondary">{voucher.notes}</div>}
                      </td>
                      <td>
                        <div>
                          <Link href={`/admin/customers/${voucher.customerId}`} className="fw-semibold text-decoration-none">
                            {voucher.customer.firstName} {voucher.customer.lastName}
                          </Link>
                        </div>
                        {voucher.batch && (
                          <span className="status-badge status-badge--neutral mt-1">
                            <Icon name="tag" size={12} />
                            <span>{voucher.batch.name}</span>
                          </span>
                        )}
                      </td>
                      <td>
                        <strong>{voucher.plan.name}</strong>
                        <div className="small text-secondary">
                          {voucher.plan.durationValue} {voucher.plan.durationUnit.toLowerCase()} · {formatBytes(voucher.plan.dataBytes)}
                        </div>
                      </td>
                      <td>
                        <StatusPill value={voucher.status} />
                        {voucher.status === "REVOKED" && voucher.revocationReason && (
                          <div className="small text-danger">{voucher.revocationReason}</div>
                        )}
                      </td>
                      <td>
                        <div>{voucher.router.name}</div>
                        <div className="small text-secondary">
                          {voucher.provisionedAt ? voucher.provisionedAt.toLocaleDateString("en-NG") : "Pending router sync"}
                        </div>
                      </td>
                      <td>
                        <div className="d-grid gap-2">
                          <Link href={`/admin/modules/vouchers/${voucher.id}`} className="btn btn-sm btn-outline-primary">
                            View Credentials
                          </Link>
                          {voucher.status !== "REVOKED" ? (
                            <form action={revokeVoucher} className="d-flex gap-1">
                              <input type="hidden" name="voucherId" value={voucher.id} />
                              <input
                                className="form-control form-control-sm"
                                name="reason"
                                placeholder="Revoke reason"
                                required
                                minLength={5}
                                style={{ maxWidth: 130 }}
                              />
                              <ConfirmButton
                                className="btn btn-sm btn-outline-danger text-nowrap"
                                title="Revoke Voucher & Disconnect Session"
                                message={`Revoke voucher '${voucher.username}'? Network access will be immediately terminated.`}
                              >
                                Revoke
                              </ConfirmButton>
                            </form>
                          ) : (
                            <span className="badge bg-secondary">Revoked</span>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                  {!vouchers.length && (
                    <tr>
                      <td colSpan={6} className="text-center text-secondary py-4">
                        No matching vouchers found.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </Card>

          {/* BULK BATCHES LIST */}
          {batches.length > 0 && (
            <div className="mt-4">
              <Card title="Recent Voucher Batches" theme="secondary">
                <div className="table-responsive">
                  <table className="table align-middle">
                    <thead>
                      <tr>
                        <th>Batch Code</th>
                        <th>Name</th>
                        <th>Plan</th>
                        <th>Quantity</th>
                        <th>Created</th>
                        <th>Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {batches.map((b) => (
                        <tr key={b.id}>
                          <td>
                            <code className="fw-semibold">{b.batchCode}</code>
                          </td>
                          <td>{b.name}</td>
                          <td>{b.plan.name}</td>
                          <td>
                            <span className="badge bg-info">{b.quantity} cards</span>
                          </td>
                          <td>{b.createdAt.toLocaleDateString("en-NG")}</td>
                          <td>
                            <div className="d-flex gap-2">
                              <Link
                                href={`/admin/modules/vouchers/batches/${b.id}/print`}
                                target="_blank"
                                className="btn btn-sm btn-outline-dark"
                              >
                                <Icon name="print" size={14} />
                                <span>Print Cards</span>
                              </Link>
                              <Link
                                href={`/admin/modules/vouchers?batch=${b.id}`}
                                className="btn btn-sm btn-outline-primary"
                              >
                                View Cards
                              </Link>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Card>
            </div>
          )}
        </div>

        {/* GENERATION CONTROLS */}
        <div className="col-xl-4">
          <div className="d-grid gap-4">
            {/* SINGLE VOUCHER GENERATION */}
            <Card title="Generate Single Voucher" theme="success">
              <p className="small text-secondary mb-3">
                Generate an immediate prepaid HotSpot voucher. It is automatically provisioned to the MikroTik router.
              </p>
              {!routers.length && <div className="alert alert-danger py-2">No router is configured. Voucher creation is unavailable.</div>}
              <form action={generateVoucher} className="d-grid gap-2">
                <div>
                  <label className="form-label small fw-semibold">Internet Plan *</label>
                  <select className="form-select form-select-sm" name="planId" required>
                    <option value="">-- Choose package --</option>
                    {plans.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} ({p.durationValue} {p.durationUnit.toLowerCase()}) — {formatNaira(p.priceKobo)}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="form-label small fw-semibold">Assign Customer (Optional)</label>
                  <select className="form-select form-select-sm" name="customerId" defaultValue="">
                    <option value="">Walk-In / Over-the-counter Customer</option>
                    {customers.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.firstName} {c.lastName} ({c.phone})
                      </option>
                    ))}
                  </select>
                </div>

                {routers.length > 0 && (
                  <div>
                    <label className="form-label small fw-semibold">Target Router</label>
                    <select className="form-select form-select-sm" name="routerId" defaultValue={routers[0]?.id}>
                      {routers.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.name} — {r.status} ({r.baseUrl})
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div>
                  <label className="form-label small fw-semibold">Notes</label>
                  <input
                    className="form-control form-control-sm"
                    name="notes"
                    placeholder="e.g. Front desk sale"
                  />
                </div>

                <button type="submit" className="btn btn-sm btn-success mt-2" disabled={!routers.length}>
                  <Icon name="ticket" size={14} />
                  <span>Generate &amp; Provision Now</span>
                </button>
              </form>
            </Card>

            {/* BULK VOUCHER GENERATION */}
            <Card title="Bulk Generate Vouchers" theme="info">
              <p className="small text-secondary mb-3">
                Generate a batch of scratchcards or printed cards (e.g. 10, 20, 50, 100) with unique collision-resistant credentials.
              </p>
              <form action={bulkGenerateVouchers} className="d-grid gap-2">
                <div>
                  <label className="form-label small fw-semibold">Internet Plan *</label>
                  <select className="form-select form-select-sm" name="planId" required>
                    <option value="">-- Choose package --</option>
                    {plans.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} ({p.durationValue} {p.durationUnit.toLowerCase()}) — {formatNaira(p.priceKobo)}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="form-label small fw-semibold">Quantity *</label>
                  <select className="form-select form-select-sm" name="quantity" defaultValue="10">
                    <option value="5">5 Vouchers</option>
                    <option value="10">10 Vouchers</option>
                    <option value="20">20 Vouchers</option>
                    <option value="50">50 Vouchers</option>
                    <option value="100">100 Vouchers (Maximum)</option>
                  </select>
                </div>

                <div>
                  <label className="form-label small fw-semibold">Batch Label (Optional)</label>
                  <input
                    className="form-control form-control-sm"
                    name="batchName"
                    placeholder="e.g. Water Well 8 Cafe Batch A"
                  />
                </div>

                {routers.length > 0 && (
                  <div>
                    <label className="form-label small fw-semibold">Target Router</label>
                    <select className="form-select form-select-sm" name="routerId" defaultValue={routers[0]?.id}>
                      {routers.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.name} — {r.status} ({r.baseUrl})
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <button type="submit" className="btn btn-sm btn-primary mt-2" disabled={!routers.length}>
                  <Icon name="layers" size={14} />
                  <span>Generate Bulk Batch</span>
                </button>
              </form>
            </Card>
          </div>
        </div>
      </div>
    </AppContent>
  );
}
