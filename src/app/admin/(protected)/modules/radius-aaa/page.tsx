import Link from "next/link";
import { AppContent, Card } from "@/components/ui/admin-primitives";
import { Alert } from "@/components/ui/alert";
import { StatusPill } from "@/components/status-pill";
import { requireAdmin } from "@/lib/auth";
import { db } from "@/lib/db";

export default async function RadiusAaaPage() {
  const admin = await requireAdmin();
  const [nas, targets] = await Promise.all([
    db.radiusNas.findMany({ where: { tenantId: admin.tenantId }, include: { site: true, router: { include: { device: true } }, _count: { select: { accounts: true } } }, orderBy: { name: "asc" } }),
    db.networkDevice.findMany({ where: { tenantId: admin.tenantId }, include: { site: true, router: true, roleAssignments: true, capabilityStates: true } }),
  ]);
  const compatible = targets.filter((device) => device.roleAssignments.some((role) => role.role === "PPPOE_GATEWAY"));
  return <AppContent title="RADIUS / AAA" breadcrumbs={[{ label: "Overview", href: "/admin" }, { label: "RADIUS / AAA" }]} actions={<StatusPill value="FOUNDATION" />}>
    <Alert variant="warning" title="Configuration required">Tenant-scoped NAS inventory is active. Authentication, accounting, Disconnect and CoA remain unavailable until a FreeRADIUS service and per-site secrets are deployed and verified.</Alert>
    <Card title="RADIUS NAS inventory" theme="primary"><div className="table-responsive"><table className="table align-middle"><thead><tr><th>NAS</th><th>Site</th><th>Identifier / address</th><th>Ports</th><th>Accounts</th><th>Last seen</th><th>Status</th></tr></thead><tbody>{nas.map((item) => <tr key={item.id}><td><strong>{item.name}</strong>{item.router?.device && <div><Link className="small" href={`/admin/network/devices/${item.router.device.id}/overview`}>{item.router.device.name}</Link></div>}</td><td>{item.site.name}</td><td><code>{item.nasIdentifier}</code><div>{item.ipAddress}</div></td><td>Accounting {item.accountingPort}<div>CoA {item.coaPort}</div></td><td>{item._count.accounts}</td><td>{item.lastSeenAt?.toLocaleString("en-NG") ?? "Never verified"}</td><td><StatusPill value={item.active && item.lastSeenAt ? "CONFIGURED" : "VERIFICATION PENDING"} /></td></tr>)}{!nas.length && <tr><td colSpan={7} className="text-center text-secondary">No RADIUS NAS is configured.</td></tr>}</tbody></table></div></Card>
    <Card title="Compatible device targets" theme="info"><div className="d-flex flex-wrap gap-2">{compatible.map((device) => <Link key={device.id} className="btn btn-sm btn-outline-primary" href={`/admin/network/devices/${device.id}/overview`}>{device.name} · {device.site.code}</Link>)}{!compatible.length && <span className="text-secondary">No compatible target discovered.</span>}</div></Card>
  </AppContent>;
}
