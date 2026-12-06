import Link from "next/link";
import type { DeviceRole, RouterStatus } from "@/generated/prisma/client";
import { AppContent, Card, InfoBox } from "@/components/ui/admin-primitives";
import { Alert } from "@/components/ui/alert";
import { Icon, type IconName } from "@/components/ui/icons";
import { EmptyState } from "@/components/ui/primitives";
import { StatusBadge } from "@/components/ui/status-badge";
import { requireTenantPermission } from "@/lib/auth";
import { db } from "@/lib/db";

type TopologyDevice = {
  id: string;
  name: string;
  deviceRole: DeviceRole;
  vendorType: string;
  model: string | null;
  macAddress: string | null;
  managementIp: string | null;
  managementAddress: string | null;
  parentDeviceId: string | null;
  uplinkPort: string | null;
  operatingState: RouterStatus;
  controllerName: string | null;
  hasRouter: boolean;
  lastSeenAt: Date | null;
  children: TopologyDevice[];
};

function roleIcon(role: DeviceRole): IconName {
  switch (role) {
    case "GATEWAY_STANDALONE":
    case "GATEWAY_COMPOSITE":
      return "router";
    case "SWITCH":
      return "layers";
    case "ACCESS_POINT":
      return "sector";
    case "CPE_BRIDGE":
    case "CPE_PPPOE":
      return "cpe";
  }
}

function buildSiteTrees(devices: Omit<TopologyDevice, "children">[]): TopologyDevice[] {
  const byId = new Map<string, TopologyDevice>();
  for (const d of devices) {
    byId.set(d.id, { ...d, children: [] });
  }
  const roots: TopologyDevice[] = [];
  for (const node of byId.values()) {
    if (node.parentDeviceId && node.parentDeviceId !== node.id && byId.has(node.parentDeviceId)) {
      byId.get(node.parentDeviceId)!.children.push(node);
    } else {
      roots.push(node);
    }
  }
  const sortNodes = (list: TopologyDevice[]) => {
    const order: Record<DeviceRole, number> = {
      GATEWAY_STANDALONE: 1,
      GATEWAY_COMPOSITE: 2,
      SWITCH: 3,
      ACCESS_POINT: 4,
      CPE_BRIDGE: 5,
      CPE_PPPOE: 6,
    };
    list.sort((a, b) => order[a.deviceRole] - order[b.deviceRole] || a.name.localeCompare(b.name));
    for (const item of list) sortNodes(item.children);
  };
  sortNodes(roots);
  return roots;
}

function TopologyBranch({ node, depth = 0 }: { node: TopologyDevice; depth?: number }) {
  return (
    <div style={{ marginLeft: depth > 0 ? Math.min(depth * 24, 96) : 0 }} className="mb-2">
      <div className="border rounded p-3 d-flex flex-wrap align-items-center justify-content-between gap-3 bg-body">
        <div className="d-flex align-items-start gap-3">
          <span className="jt-kpi-icon jt-kpi-icon--primary mt-1">
            <Icon name={roleIcon(node.deviceRole)} size={16} />
          </span>
          <div>
            <div className="d-flex flex-wrap align-items-center gap-2">
              <Link href={`/admin/network/devices/${node.id}/overview`} className="fw-semibold text-decoration-none">
                {node.name}
              </Link>
              <span className="status-badge status-badge--info">{node.deviceRole.replaceAll("_", " ")}</span>
              <StatusBadge value={node.operatingState} />
              {node.uplinkPort && (
                <span className="status-badge status-badge--neutral font-monospace">
                  Uplink: {node.uplinkPort}
                </span>
              )}
            </div>
            <div className="small text-secondary mt-1 d-flex flex-wrap gap-3">
              <span>
                {node.vendorType.replaceAll("_", " ")}
                {node.model ? ` · ${node.model}` : ""}
              </span>
              <span className="font-monospace">MAC: {node.macAddress ?? "N/A"}</span>
              <span className="font-monospace">IP: {node.managementIp ?? node.managementAddress ?? "L2 only (N/A)"}</span>
              {node.controllerName && <span>Controller: {node.controllerName}</span>}
              {node.children.length > 0 && (
                <span className="fw-medium text-body">
                  {node.children.length} downstream device{node.children.length === 1 ? "" : "s"}
                </span>
              )}
            </div>
          </div>
        </div>
        <div className="d-flex gap-2">
          <Link className="btn btn-outline-primary btn-sm" href={`/admin/network/devices/${node.id}/overview`}>
            Overview
          </Link>
        </div>
      </div>
      {node.children.length > 0 && (
        <div className="mt-2 ps-2 border-start">
          {node.children.map((child) => (
            <TopologyBranch key={child.id} node={child} depth={depth + 1} />
          ))}
        </div>
      )}
    </div>
  );
}

export default async function NetworkTopologyPage() {
  const admin = await requireTenantPermission("network.read");
  const sites = await db.site.findMany({
    where: { tenantId: admin.tenantId },
    include: {
      networkDevices: {
        include: {
          router: { select: { id: true, deviceRole: true, status: true } },
          controller: { select: { name: true } },
        },
        orderBy: { name: "asc" },
      },
    },
    orderBy: { name: "asc" },
  });

  const allDevices = sites.flatMap((s) => s.networkDevices);
  const gateways = allDevices.filter(
    (d) => d.deviceRole === "GATEWAY_STANDALONE" || d.deviceRole === "GATEWAY_COMPOSITE",
  ).length;
  const switchesAndAps = allDevices.filter(
    (d) => d.deviceRole === "SWITCH" || d.deviceRole === "ACCESS_POINT",
  ).length;
  const cpes = allDevices.filter((d) => d.deviceRole === "CPE_BRIDGE" || d.deviceRole === "CPE_PPPOE").length;

  return (
    <AppContent
      title="Site Network Topology"
      breadcrumbs={[
        { label: "Overview", href: "/admin" },
        { label: "Network Topology" },
      ]}
      actions={
        <div className="d-flex flex-wrap gap-2">
          <Link className="btn btn-outline-secondary btn-sm" href="/admin/network/controllers">
            <Icon name="cloud-check" size={14} />
            <span>Controllers</span>
          </Link>
          <Link className="btn btn-outline-primary btn-sm" href="/admin/modules/cpe-adoption-queue">
            <Icon name="inbox" size={14} />
            <span>Adoption Queue</span>
          </Link>
          <Link className="btn btn-primary btn-sm" href="/admin/network-devices/add/device">
            <Icon name="plus" size={14} />
            <span>Add Device</span>
          </Link>
        </div>
      }
    >
      <Alert variant="info" title="Live parent-child hierarchy">
        Rendered directly from canonical <code>NetworkDevice.parentDeviceId</code> and <code>uplinkPort</code> links
        across Gateways, Switches, Outdoor APs, and Bridged/PPPoE CPEs.
      </Alert>

      <div className="row g-3 mb-4">
        <div className="col-xl-3 col-md-6">
          <InfoBox icon={<Icon name="map-pin" size={17} />} text="Sites / POPs" title={String(sites.length)} theme="primary" />
        </div>
        <div className="col-xl-3 col-md-6">
          <InfoBox icon={<Icon name="router" size={17} />} text="Gateways" title={String(gateways)} theme="success" />
        </div>
        <div className="col-xl-3 col-md-6">
          <InfoBox icon={<Icon name="layers" size={17} />} text="Switches & Outdoor APs" title={String(switchesAndAps)} theme="info" />
        </div>
        <div className="col-xl-3 col-md-6">
          <InfoBox icon={<Icon name="cpe" size={17} />} text="Adopted CPEs" title={String(cpes)} theme="secondary" />
        </div>
      </div>

      {sites.length === 0 ? (
        <Card title="Sites" theme="primary">
          <EmptyState
            icon="map-pin"
            title="No sites configured"
            description="Create a Site / POP first to organize gateways, switches, access points, and CPEs."
          />
        </Card>
      ) : (
        sites.map((site) => {
          const trees = buildSiteTrees(
            site.networkDevices.map((d) => ({
              id: d.id,
              name: d.name,
              deviceRole: d.router?.deviceRole ?? d.deviceRole,
              vendorType: d.vendorType,
              model: d.model,
              macAddress: d.macAddress,
              managementIp: d.managementIp,
              managementAddress: d.managementAddress,
              parentDeviceId: d.parentDeviceId,
              uplinkPort: d.uplinkPort,
              operatingState: d.router?.status ?? d.operatingState,
              controllerName: d.controller?.name ?? null,
              hasRouter: Boolean(d.router),
              lastSeenAt: d.lastSeenAt,
            })),
          );

          return (
            <Card key={site.id} title={`${site.name} · ${site.code} (${site.networkDevices.length} devices)`} theme="primary">
              {trees.length === 0 ? (
                <EmptyState
                  icon="topology"
                  title="No devices assigned to this site"
                  description="Onboard a MikroTik gateway, switch, AP, or adopt discovered devices to build this site's hierarchy."
                />
              ) : (
                <div>
                  {trees.map((root) => (
                    <TopologyBranch key={root.id} node={root} />
                  ))}
                </div>
              )}
            </Card>
          );
        })
      )}
    </AppContent>
  );
}
