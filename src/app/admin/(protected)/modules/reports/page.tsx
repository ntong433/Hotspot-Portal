import { AppContent, Card, InfoBox } from "@/components/ui/admin-primitives";
import { Alert } from "@/components/ui/alert";
import { requireAdmin } from "@/lib/auth";
import { db } from "@/lib/db";
import { formatNaira } from "@/lib/format";

export default async function ReportsPage() {
  const admin = await requireAdmin();
  const [payments, orders, subscriptions, vouchers] = await Promise.all([
    db.payment.findMany({ where: { tenantId: admin.tenantId }, orderBy: { createdAt: "desc" }, take: 250 }),
    db.order.groupBy({ by: ["status"], where: { tenantId: admin.tenantId }, _count: true, _sum: { amountKobo: true } }),
    db.subscription.groupBy({ by: ["serviceType", "status"], where: { tenantId: admin.tenantId }, _count: true }),
    db.voucher.groupBy({ by: ["status"], where: { tenantId: admin.tenantId }, _count: true }),
  ]);
  const paid = payments.filter((payment) => payment.status === "SUCCESS");
  const revenue = paid.reduce((sum, payment) => sum + payment.amountKobo, 0);
  return <AppContent title="Reports" breadcrumbs={[{ label: "Overview", href: "/admin" }, { label: "Reports" }]}>
    <div className="row g-3 mb-4"><div className="col-md-4"><InfoBox icon="bi bi-cash-stack" text="Verified ISP revenue" title={formatNaira(revenue)} theme="success" /></div><div className="col-md-4"><InfoBox icon="bi bi-credit-card" text="Successful payments" title={String(paid.length)} theme="primary" /></div><div className="col-md-4"><InfoBox icon="bi bi-ticket" text="Vouchers" title={String(vouchers.reduce((sum, row) => sum + row._count, 0))} theme="info" /></div></div>
    <Alert variant="info">This report is tenant-scoped ISP customer revenue. JayTech SaaS invoices and payments remain in the separate SaaS Billing ledger.</Alert>
    <div className="row g-4"><div className="col-lg-6"><Card title="Order status" theme="primary"><table className="table"><thead><tr><th>Status</th><th>Count</th><th>Face value</th></tr></thead><tbody>{orders.map((row) => <tr key={row.status}><td>{row.status.replaceAll("_", " ")}</td><td>{row._count}</td><td>{formatNaira(row._sum.amountKobo ?? 0)}</td></tr>)}</tbody></table></Card></div><div className="col-lg-6"><Card title="Subscriptions" theme="info"><table className="table"><thead><tr><th>Service</th><th>Status</th><th>Count</th></tr></thead><tbody>{subscriptions.map((row) => <tr key={`${row.serviceType}-${row.status}`}><td>{row.serviceType}</td><td>{row.status.replaceAll("_", " ")}</td><td>{row._count}</td></tr>)}</tbody></table></Card></div></div>
  </AppContent>;
}
