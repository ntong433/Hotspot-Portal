import Link from "next/link";
import { AppContent, Card } from "@/components/ui/admin-primitives";
import { StatusPill } from "@/components/status-pill";
import { requireAdmin } from "@/lib/auth";
import { db } from "@/lib/db";

export default async function SitesPage() {
  const admin = await requireAdmin();
  const sites = await db.site.findMany({
    where: { tenantId: admin.tenantId },
    include: {
      connectors: { include: { _count: { select: { devices: true } } } },
      networkDevices: { include: { roleAssignments: true } },
    },
    orderBy: { name: "asc" },
  });

  return <AppContent title="Sites / POPs" breadcrumbs={[{ label: "Overview", href: "/admin" }, { label: "Sites / POPs" }]}>
    <Card title="Tenant network hierarchy" theme="primary"><div className="table-responsive"><table className="table align-middle"><thead><tr><th>Site</th><th>Code</th><th>Address</th><th>Management CIDRs</th><th>Physical devices and roles</th><th>Management paths</th><th>Status</th></tr></thead><tbody>
      {sites.map((site) => {
        const directLocalCount = site.networkDevices.filter((device) => !device.connectorId).length;
        const assignedConnectors = site.connectors.filter((connector) => connector._count.devices > 0);
        const unassignedConnectorCount = site.connectors.length - assignedConnectors.length;
        return <tr key={site.id}>
          <td><strong>{site.name}</strong><div className="small text-secondary">{site.description}</div></td>
          <td className="font-monospace">{site.code}</td><td>{site.address ?? "—"}</td>
          <td>{site.managementCidrs.map((cidr) => <code className="d-block" key={cidr}>{cidr}</code>)}</td>
          <td><div><strong>{site.networkDevices.length}</strong> physical {site.networkDevices.length === 1 ? "device" : "devices"}</div>{site.networkDevices.map((device) => <div className="border rounded p-2 mt-2" key={device.id}><Link href={`/admin/network/devices/${device.id}/overview`}><strong>{device.name}</strong></Link><div className="small font-monospace text-secondary">{device.id}</div><div className="mt-1">{device.roleAssignments.map((role) => <span className="badge text-bg-light border me-1 mb-1" key={role.id}>{role.role.replaceAll("_", " ")} · {role.status.replaceAll("_", " ")}</span>)}{!device.roleAssignments.length && <span className="badge text-bg-warning">Rediscovery required</span>}</div></div>)}</td>
          <td>{directLocalCount > 0 && <div><span className="badge text-bg-success me-1">DIRECT LOCAL</span>{directLocalCount} {directLocalCount === 1 ? "device" : "devices"}</div>}{assignedConnectors.map((connector) => <div className="mt-1" key={connector.id}>{connector.name} <StatusPill value={connector.status} /> <span className="small text-secondary">({connector._count.devices})</span></div>)}{unassignedConnectorCount > 0 && <div className="small text-secondary mt-1">{unassignedConnectorCount} unassigned connector {unassignedConnectorCount === 1 ? "draft" : "drafts"} — not part of the active path</div>}</td>
          <td><StatusPill value={site.active ? "ACTIVE" : "DISABLED"} /></td>
        </tr>;
      })}
    </tbody></table></div><div className="small text-secondary mt-3">Each role links to the same canonical physical record. An unassigned connector draft does not make a directly managed local device pending.</div></Card>
  </AppContent>;
}
