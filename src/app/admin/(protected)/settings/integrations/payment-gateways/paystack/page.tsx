import Link from "next/link";
import { AppContent, Card, InfoBox } from "@/components/ui/admin-primitives";
import { Alert } from "@/components/ui/alert";
import { savePaystackConfiguration, verifyPaystackConfiguration } from "@/actions/integrations";
import { CopyButton } from "@/components/copy-button";
import { StatusPill } from "@/components/status-pill";
import { requireAdmin } from "@/lib/auth";
import { db } from "@/lib/db";
import { coreEnv } from "@/lib/env";
import { formatNaira } from "@/lib/format";

export default async function PaystackSettingsPage({ searchParams }: { searchParams: Promise<{ error?: string; notice?: string }> }) {
  const admin = await requireAdmin();
  const [{ error, notice }, credential, events, payments] = await Promise.all([
    searchParams,
    db.tenantPaymentCredential.findFirst({ where: { tenantId: admin.tenantId, provider: "PAYSTACK" }, orderBy: [{ active: "desc" }, { updatedAt: "desc" }] }),
    db.paystackEvent.findMany({ where: { tenantId: admin.tenantId }, orderBy: { receivedAt: "desc" }, take: 15 }),
    db.payment.findMany({ where: { tenantId: admin.tenantId }, include: { order: { include: { customer: true } } }, orderBy: { createdAt: "desc" }, take: 15 }),
  ]);
  const webhookUrl = `${coreEnv().APP_URL}/api/paystack/webhook`;
  const callbackUrl = `${coreEnv().APP_URL}/payment/callback`;
  const publicReachable = webhookUrl.startsWith("https://") && !/localhost|127\.0\.0\.1|\.local(?:\/|:|$)/i.test(webhookUrl);
  return <AppContent title="Paystack payment gateway" breadcrumbs={[{ label: "Settings", href: "/admin/settings" }, { label: "Integrations" }, { label: "Paystack" }]}>
    {error && <Alert variant="danger" dismissible>{error}</Alert>}
    {notice && <Alert variant="success" dismissible>{notice}</Alert>}
    <div className="row g-3 mb-4"><div className="col-lg-4"><InfoBox icon="bi bi-credit-card" text="Gateway" title="Paystack" theme="success" /></div><div className="col-lg-4"><InfoBox icon="bi bi-shield-check" text="Credential health" title={credential?.healthStatus.replaceAll("_", " ") ?? "NOT CONFIGURED"} theme={credential?.healthStatus === "HEALTHY" ? "success" : "warning"} /></div><div className="col-lg-4"><InfoBox icon="bi bi-broadcast" text="Last successful webhook" title={credential?.lastWebhookAt?.toLocaleString("en-NG") ?? "Never"} theme="info" /></div></div>
    {!publicReachable && <Alert variant="warning" title="Pilot public endpoint required">The current callback base is <code>{coreEnv().APP_URL}</code>. Paystack cannot deliver webhooks to a loopback/private URL. Publish only the customer/payment endpoints behind trusted HTTPS; keep the Admin Command Center and RouterOS private.</Alert>}
    <div className="row g-4"><div className="col-xl-5"><Card title="Gateway configuration" theme="success"><form action={savePaystackConfiguration} className="d-grid gap-3">
      <div className="form-check form-switch"><input className="form-check-input" type="checkbox" name="enabled" id="paystack-enabled" defaultChecked={credential?.active ?? false} /><label className="form-check-label" htmlFor="paystack-enabled">Enable Paystack for customer checkout</label></div>
      <div><label className="form-label">Mode</label><select className="form-select" name="mode" defaultValue={credential?.mode ?? "test"}><option value="test">Test mode</option><option value="live">Live mode</option></select></div>
      <div><label className="form-label">Public key</label><input className="form-control font-monospace" name="publicKey" defaultValue={credential?.publicKey ?? ""} placeholder="pk_test_…" required autoComplete="off" /></div>
      <div><label className="form-label">Secret key</label><input className="form-control font-monospace" type="password" name="secretKey" placeholder={credential ? "Stored securely — leave blank to keep" : "sk_test_…"} autoComplete="new-password" /><div className="form-text">Encrypted with AES-256-GCM. It is never returned to this page or written to application logs.</div></div>
      <div><label className="form-label">Currency</label><input className="form-control" value="NGN" disabled /></div>
      <button className="btn btn-success" type="submit">Save configuration</button>
    </form><hr /><form action={verifyPaystackConfiguration} className="d-grid gap-2"><button className="btn btn-outline-success" type="submit" disabled={!credential?.active}>Verify API credentials</button><button className="btn btn-outline-secondary" type="submit" disabled={!credential?.active}>Test configuration</button></form>{credential?.lastError && <div className="alert alert-danger small mt-3 mb-0">{credential.lastError}</div>}</Card></div>
    <div className="col-xl-7"><Card title="Callback endpoints" theme="info"><div className="mb-3"><label className="form-label">Webhook URL</label><div className="input-group"><input className="form-control font-monospace" readOnly value={webhookUrl} /><CopyButton value={webhookUrl} label="Copy webhook URL" /></div></div><div><label className="form-label">Payment callback URL</label><div className="input-group"><input className="form-control font-monospace" readOnly value={callbackUrl} /><CopyButton value={callbackUrl} /></div></div><p className="small text-secondary mt-3 mb-0">Configure the webhook URL in the matching Paystack test or live integration. A browser callback never activates a voucher; the worker independently verifies reference, amount, currency, tenant and merchant.</p></Card>
    <Card title="Gateway state" theme="secondary"><dl className="row mb-0"><dt className="col-5">Payment status</dt><dd className="col-7">{credential?.active ? <StatusPill value="ENABLED" /> : <StatusPill value="DISABLED" />}</dd><dt className="col-5">Mode</dt><dd className="col-7 text-uppercase">{credential?.mode ?? "Environment fallback"}</dd><dt className="col-5">Last credential check</dt><dd className="col-7">{credential?.lastValidatedAt?.toLocaleString("en-NG") ?? "Never"}</dd><dt className="col-5">Merchant binding</dt><dd className="col-7">{credential ? "Credential ID stored on each payment" : "Legacy private deployment environment"}</dd></dl></Card></div></div>
    <div className="row g-4 mt-1"><div className="col-xl-6"><Card title="Webhook logs" theme="primary"><div id="webhook-logs" className="table-responsive"><table className="table table-sm align-middle"><thead><tr><th>Event</th><th>Reference</th><th>Status</th><th>Received</th></tr></thead><tbody>{events.map((event) => <tr key={event.id}><td>{event.eventType}</td><td className="font-monospace small">{event.reference ?? "—"}</td><td>{event.error ? <StatusPill value="FAILED" /> : event.processedAt ? <StatusPill value="PROCESSED" /> : <StatusPill value="RECEIVED" />}</td><td>{event.receivedAt.toLocaleString("en-NG")}</td></tr>)}{!events.length && <tr><td colSpan={4} className="text-center text-secondary">No webhook events received.</td></tr>}</tbody></table></div></Card></div><div className="col-xl-6"><Card title="Recent transactions" theme="success"><div className="table-responsive"><table className="table table-sm align-middle"><thead><tr><th>Reference</th><th>Customer</th><th>Amount</th><th>Status</th></tr></thead><tbody>{payments.map((payment) => <tr key={payment.id}><td className="font-monospace small">{payment.providerReference}</td><td>{payment.order.customer.firstName} {payment.order.customer.lastName}</td><td>{formatNaira(payment.amountKobo)}</td><td><StatusPill value={payment.status} /></td></tr>)}{!payments.length && <tr><td colSpan={4} className="text-center text-secondary">No transactions recorded.</td></tr>}</tbody></table></div><Link className="btn btn-sm btn-outline-success" href="/admin/orders">Open full payment ledger</Link></Card></div></div>
  </AppContent>;
}
