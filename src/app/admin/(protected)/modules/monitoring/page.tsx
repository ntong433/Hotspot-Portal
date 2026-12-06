import Link from "next/link";
import { AppContent, Card } from "@/components/ui/admin-primitives";
import { StatusPill } from "@/components/status-pill";
import { requireAdmin } from "@/lib/auth";
import { db } from "@/lib/db";
import { formatBytes, formatDuration } from "@/lib/format";

export default async function MonitoringPage() {
  const admin = await requireAdmin();
  const devices = await db.networkDevice.findMany({ where: { tenantId: admin.tenantId, router: { isNot: null } }, include: { site: true, router: { include: { metricSamples: { orderBy: { capturedAt: "desc" }, take: 1 } } } }, orderBy: { name: "asc" } });
  return <AppContent title="Monitoring" breadcrumbs={[{ label: "Overview", href: "/admin" }, { label: "Monitoring" }]}><Card title="Live RouterOS monitoring targets" theme="primary"><div className="table-responsive"><table className="table align-middle"><thead><tr><th>Device</th><th>Site</th><th>Status</th><th>CPU</th><th>Free RAM</th><th>Uptime</th><th>Clients</th><th>API latency</th><th /></tr></thead><tbody>{devices.map((device) => { const metric = device.router?.metricSamples[0]; return <tr key={device.id}><td><strong>{device.name}</strong><div className="small text-secondary">{device.model ?? device.router?.model}</div></td><td>{device.site.name}</td><td><StatusPill value={device.operatingState} /></td><td>{metric?.cpuLoadPercent == null ? "N/A" : `${metric.cpuLoadPercent}%`}</td><td>{metric?.freeMemoryBytes == null ? "N/A" : formatBytes(metric.freeMemoryBytes)}</td><td>{metric?.uptimeSeconds == null ? "N/A" : formatDuration(metric.uptimeSeconds)}</td><td>{metric?.wirelessClientCount ?? "N/A"}</td><td>{metric?.apiLatencyMs == null ? "N/A" : `${metric.apiLatencyMs} ms`}</td><td><div className="btn-group btn-group-sm"><Link className="btn btn-outline-primary" href={`/admin/network/devices/${device.id}/overview`}>Overview</Link><Link className="btn btn-outline-info" href={`/admin/network/devices/${device.id}/sector-monitor`}>Sector</Link></div></td></tr>; })}</tbody></table></div><p className="small text-secondary mb-0">External alert delivery is not configured; the table and device pages use persisted real RouterOS samples.</p></Card></AppContent>;
}
