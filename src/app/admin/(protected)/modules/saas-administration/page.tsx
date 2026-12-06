import { notFound } from "next/navigation";
import { AppContent, Card, SmallBox } from "@/components/ui/admin-primitives";
import { Alert } from "@/components/ui/alert";
import { Icon } from "@/components/ui/icons";
import { requireAdmin } from "@/lib/auth";
import { db } from "@/lib/db";
import { StatusPill } from "@/components/status-pill";

export default async function SaasAdministrationPage() {
  const admin = await requireAdmin();
  if (admin.platformRole !== "SUPER_ADMIN") notFound();
  const [tenants, active, trials, suspended] = await Promise.all([
    db.tenant.findMany({ include: { _count: { select: { sites: true, networkDevices: true, customers: true, memberships: true } }, saasSubscriptions: { include: { plan: true }, orderBy: { createdAt: "desc" }, take: 1 } }, orderBy: { createdAt: "desc" } }),
    db.tenant.count({ where: { status: "ACTIVE" } }),
    db.tenant.count({ where: { status: "TRIAL" } }),
    db.tenant.count({ where: { status: "SUSPENDED" } }),
  ]);
  return <AppContent title="SaaS Administration" breadcrumbs={[{ label: "Overview", href: "/admin" }, { label: "SaaS Administration" }]}>
    <div className="row g-3 mb-4"><div className="col-md-3"><SmallBox title={String(tenants.length)} text="ISP organizations" theme="primary" icon={<Icon name="building" size={17} />} /></div><div className="col-md-3"><SmallBox title={String(active)} text="Active tenants" theme="success" icon={<Icon name="check-circle" size={17} />} /></div><div className="col-md-3"><SmallBox title={String(trials)} text="Trials" theme="info" icon={<Icon name="hourglass" size={17} />} /></div><div className="col-md-3"><SmallBox title={String(suspended)} text="Suspended" theme="danger" icon={<Icon name="slash" size={17} />} /></div></div>
    <Card title="Onboarded ISP tenants" theme="primary"><div className="table-responsive"><table className="table align-middle mb-0"><thead><tr><th>Organization</th><th>Status</th><th>Deployment</th><th>Sites</th><th>Devices</th><th>Customers</th><th>Staff</th><th>SaaS subscription</th></tr></thead><tbody>{tenants.map((tenant) => <tr key={tenant.id}><td><strong>{tenant.name}</strong><div className="small font-monospace text-secondary">{tenant.slug}</div></td><td><StatusPill value={tenant.status} /></td><td>{tenant.deploymentMode.replaceAll("_", " ")}</td><td className="tabular-nums">{tenant._count.sites}</td><td className="tabular-nums">{tenant._count.networkDevices}</td><td className="tabular-nums">{tenant._count.customers}</td><td className="tabular-nums">{tenant._count.memberships}</td><td>{tenant.saasSubscriptions[0] ? <>{tenant.saasSubscriptions[0].plan.name} <StatusPill value={tenant.saasSubscriptions[0].status} /></> : <span className="text-secondary">Not configured</span>}</td></tr>)}</tbody></table></div></Card>
    <Alert variant="info">Platform billing is intentionally separate from each ISP&apos;s subscriber-payment ledger. Automated tenant lifecycle actions are not enabled until the commercial billing workflow is validated.</Alert>
  </AppContent>;
}
