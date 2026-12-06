import Link from "next/link";
import { AppContent, Card } from "@/components/ui/admin-primitives";
import { Alert } from "@/components/ui/alert";
import { requireAdmin } from "@/lib/auth";
import { db } from "@/lib/db";
import { hasNetworkDeviceRole } from "@/lib/device-roles";
import { StatusPill } from "@/components/status-pill";

export default async function AccessPointsPage({ searchParams }: { searchParams: Promise<{ deviceId?: string }> }) {
  const admin = await requireAdmin();
  const { deviceId } = await searchParams;
  const inventory = await db.networkDevice.findMany({
    where: { tenantId: admin.tenantId },
    include: {
      site: true,
      connector: true,
      roleAssignments: true,
      router: { include: { interfaces: { orderBy: { name: "asc" } }, metricSamples: { orderBy: { capturedAt: "desc" }, take: 1 } } },
    },
    orderBy: [{ site: { name: "asc" } }, { name: "asc" }],
  });
  const accessPoints = inventory.filter((device) => (!deviceId || device.id === deviceId) && (device.roleAssignments.some((role) => role.role === "ACCESS_POINT") || hasNetworkDeviceRole(device, "ACCESS_POINT")));

  return <AppContent title="Access Points" breadcrumbs={[{ label: "Overview", href: "/admin" }, { label: "Access Points" }]}>
    <Alert variant="info" title="Capability-aware inventory">An integrated MikroTik such as the mANTBox is stored once as a physical device and appears in both Router and Access Point views.</Alert>
    <Card title="Wireless access-point inventory" theme="primary"><div className="table-responsive"><table className="table align-middle"><thead><tr><th>Access point</th><th>Site</th><th>Vendor / model</th><th>Radios and SSIDs</th><th>Clients</th><th>Management</th><th>Status</th><th /></tr></thead><tbody>{accessPoints.map((device) => {
      const radios = device.router?.interfaces.filter((item) => item.type === "wifi") ?? [];
      const clientCount = device.router?.metricSamples[0]?.wirelessClientCount;
      return <tr key={device.id}><td><strong>{device.name}</strong><div className="small text-secondary">Integrated router + access point</div></td><td>{device.site.name}<div className="small font-monospace text-secondary">{device.site.code}</div></td><td>{device.vendor}<div className="small text-secondary">{device.model ?? device.router?.model ?? "Model not detected"}</div></td><td>{radios.map((radio) => <div key={radio.id}><span className={`badge me-1 text-bg-${radio.disabled ? "secondary" : radio.running ? "success" : "warning"}`}>{radio.name}</span>{radio.ssid ?? "SSID not reported"}</div>)}{!radios.length && <span className="text-secondary">Awaiting radio discovery</span>}</td><td>{clientCount ?? "N/A"}</td><td>{device.connector ? <><span>{device.connector.name}</span><div><StatusPill value={device.connector.status} /></div></> : <span className="badge text-bg-success">DIRECT LOCAL</span>}</td><td><StatusPill value={device.operatingState} /></td><td>{device.router && <Link className="btn btn-sm btn-outline-primary" href={`/admin/network/devices/${device.id}/sector-monitor`}>Open sector monitor</Link>}</td></tr>;
    })}{!accessPoints.length && <tr><td colSpan={8} className="text-center text-secondary">No device currently advertises wireless access-point capability.</td></tr>}</tbody></table></div></Card>
  </AppContent>;
}
