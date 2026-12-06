import { AppContent, Card, InfoBox } from "@/components/ui/admin-primitives";
import { requireAdmin } from "@/lib/auth";
import { db } from "@/lib/db";
import { StatusPill } from "@/components/status-pill";

export default async function OrganizationPage() {
  const admin = await requireAdmin();
  const tenant = await db.tenant.findUniqueOrThrow({ where: { id: admin.tenantId }, include: { _count: { select: { sites: true, networkDevices: true, customers: true, memberships: true } } } });
  return <AppContent title="ISP Organization" breadcrumbs={[{ label: "Overview", href: "/admin" }, { label: "ISP Organization" }]}>
    <div className="row g-3 mb-4"><div className="col-md-3"><InfoBox icon="bi bi-geo-alt" text="Sites / POPs" title={String(tenant._count.sites)} theme="primary" /></div><div className="col-md-3"><InfoBox icon="bi bi-hdd-network" text="Network devices" title={String(tenant._count.networkDevices)} theme="info" /></div><div className="col-md-3"><InfoBox icon="bi bi-people" text="Customers" title={String(tenant._count.customers)} theme="success" /></div><div className="col-md-3"><InfoBox icon="bi bi-person-badge" text="Staff" title={String(tenant._count.memberships)} theme="warning" /></div></div>
    <div className="row g-4"><div className="col-lg-7"><Card title="Tenant identity and isolation boundary" theme="primary"><dl className="row mb-0"><dt className="col-sm-4">Organization</dt><dd className="col-sm-8">{tenant.name}</dd><dt className="col-sm-4">Tenant slug</dt><dd className="col-sm-8 font-monospace">{tenant.slug}</dd><dt className="col-sm-4">Status</dt><dd className="col-sm-8"><StatusPill value={tenant.status} /></dd><dt className="col-sm-4">Deployment</dt><dd className="col-sm-8">{tenant.deploymentMode.replaceAll("_", " ")}</dd><dt className="col-sm-4">Support</dt><dd className="col-sm-8">{tenant.supportEmail ?? "—"} · {tenant.supportPhone ?? "—"}</dd></dl></Card></div><div className="col-lg-5"><Card title="Feature entitlements" theme="info"><pre className="mb-0 text-wrap">{JSON.stringify(tenant.featureEntitlements, null, 2)}</pre></Card><Card title="Usage limits" theme="secondary"><pre className="mb-0 text-wrap">{JSON.stringify(tenant.usageLimits, null, 2)}</pre></Card></div></div>
  </AppContent>;
}
