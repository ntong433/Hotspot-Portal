import { AppContent, Card } from "@/components/ui/admin-primitives";
import { Alert } from "@/components/ui/alert";
import { StatusPill } from "@/components/status-pill";
import { requireAdmin } from "@/lib/auth";
import { db } from "@/lib/db";
import { formatNaira } from "@/lib/format";

export default async function SaasBillingPage() {
  const admin = await requireAdmin();
  const subscriptions = await db.saasSubscription.findMany({ where: { tenantId: admin.tenantId }, include: { plan: true, invoices: { include: { payments: true }, orderBy: { createdAt: "desc" } } }, orderBy: { createdAt: "desc" } });
  return <AppContent title="SaaS Billing" breadcrumbs={[{ label: "Overview", href: "/admin" }, { label: "SaaS Billing" }]}>
    <Alert variant="info" title="Separate platform ledger">These charges are for access to JayTech ISP Manager and never appear in the ISP customer-payment revenue report.</Alert>
    {subscriptions.map((subscription) => <Card key={subscription.id} title={`${subscription.plan.name} · ${subscription.plan.billingInterval}`} theme="primary"><div className="d-flex flex-wrap gap-3 mb-3"><StatusPill value={subscription.status} /><span>{formatNaira(subscription.plan.priceKobo)}</span><span>{subscription.currentPeriodStart.toLocaleDateString("en-NG")} – {subscription.currentPeriodEnd.toLocaleDateString("en-NG")}</span></div><div className="table-responsive"><table className="table"><thead><tr><th>Invoice</th><th>Period</th><th>Amount</th><th>Due</th><th>Status</th><th>Payments</th></tr></thead><tbody>{subscription.invoices.map((invoice) => <tr key={invoice.id}><td><code>{invoice.number}</code></td><td>{invoice.periodStart.toLocaleDateString("en-NG")} – {invoice.periodEnd.toLocaleDateString("en-NG")}</td><td>{formatNaira(invoice.amountKobo)}</td><td>{invoice.dueAt.toLocaleDateString("en-NG")}</td><td><StatusPill value={invoice.status} /></td><td>{invoice.payments.length}</td></tr>)}{!subscription.invoices.length && <tr><td colSpan={6} className="text-center text-secondary">No invoices generated.</td></tr>}</tbody></table></div></Card>)}
    {!subscriptions.length && <Card title="SaaS subscription" theme="warning"><p className="mb-0">No platform subscription is assigned to this tenant. Platform administrators can assign a plan from SaaS Administration.</p></Card>}
  </AppContent>;
}
