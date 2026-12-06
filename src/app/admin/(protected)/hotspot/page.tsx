import Link from "next/link";
import { redirect } from "next/navigation";
import { AppContent, Card } from "@/components/ui/admin-primitives";
import { Alert } from "@/components/ui/alert";
import { StatusPill } from "@/components/status-pill";
import { requireAdmin } from "@/lib/auth";
import { db } from "@/lib/db";

export default async function HotspotIndexPage() {
  const admin = await requireAdmin();
  const devices = await db.networkDevice.findMany({
    where: { tenantId: admin.tenantId, router: { isNot: null } },
    include: { site: true, router: true, roleAssignments: true, capabilityStates: true },
    orderBy: { name: "asc" },
  });
  const targets = devices.filter((device) => device.roleAssignments.some((role) => role.role === "HOTSPOT_GATEWAY"));
  if (targets.length === 1) redirect(`/admin/network/devices/${targets[0].id}/hotspot`);

  return <AppContent title="HotSpot" breadcrumbs={[{ label: "Overview", href: "/admin" }, { label: "HotSpot" }]}>
    <Alert variant="info">Select a compatible canonical device. A supported but unconfigured device opens its actual setup wizard instead of requiring another onboarding.</Alert>
    <Card title="HotSpot gateways" theme="primary"><div className="table-responsive"><table className="table align-middle"><thead><tr><th>Device</th><th>Site</th><th>Capability</th><th>Router state</th><th /></tr></thead><tbody>
      {targets.map((device) => { const capability = device.capabilityStates.find((item) => item.capability === "HOTSPOT"); return <tr key={device.id}><td><strong>{device.name}</strong><div className="small font-monospace text-secondary">{device.id}</div></td><td>{device.site.name}</td><td><StatusPill value={capability?.status ?? "REQUIRES SETUP"} /></td><td><StatusPill value={device.router?.status ?? device.operatingState} /></td><td><Link className="btn btn-sm btn-primary" href={`/admin/network/devices/${device.id}/hotspot`}>Open HotSpot</Link></td></tr>; })}
      {!targets.length && <tr><td colSpan={5} className="text-center text-secondary">No HotSpot-capable device has been discovered. Open a router and run Rediscover Capabilities.</td></tr>}
    </tbody></table></div></Card>
  </AppContent>;
}
