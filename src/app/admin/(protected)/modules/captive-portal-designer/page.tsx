import Link from "next/link";
import { redirect } from "next/navigation";
import { AppContent, Card } from "@/components/ui/admin-primitives";
import { Alert } from "@/components/ui/alert";
import { requireAdmin } from "@/lib/auth";
import { db } from "@/lib/db";

export default async function CaptivePortalDesignerEntry({ searchParams }: { searchParams: Promise<{ deviceId?: string }> }) {
  const admin = await requireAdmin();
  const { deviceId } = await searchParams;
  const devices = await db.networkDevice.findMany({ where: { tenantId: admin.tenantId, router: { isNot: null } }, include: { site: true, roleAssignments: true }, orderBy: { name: "asc" } });
  const selected = devices.find((item) => item.id === deviceId) ?? (devices.length === 1 ? devices[0] : undefined);
  if (selected) redirect(`/admin/network/devices/${selected.id}/captive-portal`);
  return <AppContent title="Captive Portal Designer" breadcrumbs={[{ label: "Overview", href: "/admin" }, { label: "Captive Portal Designer" }]}><Alert variant="info" title="Choose a canonical device">The editor is available before HotSpot activation; deployment controls will show precise RouterOS dependencies.</Alert><Card title="RouterOS portal targets" theme="primary"><div className="list-group list-group-flush">{devices.map((device) => <Link className="list-group-item list-group-item-action px-0" key={device.id} href={`/admin/network/devices/${device.id}/captive-portal`}><strong>{device.name}</strong><div className="small text-secondary">{device.site.name} · {device.model ?? "Model not detected"}</div></Link>)}{!devices.length && <div className="text-secondary">No tenant-owned RouterOS device is available.</div>}</div></Card></AppContent>;
}
