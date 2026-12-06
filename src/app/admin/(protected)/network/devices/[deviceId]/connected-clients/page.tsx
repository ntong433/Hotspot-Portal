import Link from "next/link";
import { notFound } from "next/navigation";
import { AppContent, Card } from "@/components/ui/admin-primitives";
import { Alert } from "@/components/ui/alert";
import { DeviceNavigation } from "@/components/device-navigation";
import { ActivePageRefresh } from "@/components/active-page-refresh";
import { StatusPill } from "@/components/status-pill";
import { requireAdmin } from "@/lib/auth";
import { db } from "@/lib/db";
import { disconnectHotspotSession } from "@/actions/operations";
import { RouterOsClient, type RouterOsRecord } from "@/lib/routeros";
import { routerWithCredential } from "@/lib/router-credentials";

type ClientMetric = {
  id?: string;
  interface?: string;
  ssid?: string;
  macAddress?: string;
  authorized?: boolean;
  uptime?: string;
  lastActivity?: string;
  signal?: number;
  txRate?: string;
  rxRate?: string;
};

type ConnectedClient = {
  key: string;
  macAddress?: string;
  ipAddress?: string;
  hostName?: string;
  dhcpServer?: string;
  wireless?: ClientMetric;
  hotspotHost?: RouterOsRecord;
  hotspotActive?: RouterOsRecord;
};

export default async function ConnectedClientsPage({
  params,
  searchParams,
}: {
  params: Promise<{ deviceId: string }>;
  searchParams: Promise<{ success?: string; error?: string }>;
}) {
  const admin = await requireAdmin();
  const [{ deviceId }, query] = await Promise.all([params, searchParams]);
  const device = await db.networkDevice.findFirst({
    where: { id: deviceId, tenantId: admin.tenantId },
    include: {
      roleAssignments: true,
      router: {
        include: {
          metricSamples: { orderBy: { capturedAt: "desc" }, take: 1 },
          hotspotSessions: {
            where: { active: true },
            include: { subscription: { include: { customer: true, plan: true } } },
          },
        },
      },
    },
  });

  if (!device?.router) notFound();

  const wirelessClients = Array.isArray(device.router.metricSamples[0]?.clientMetrics)
    ? (device.router.metricSamples[0]!.clientMetrics as ClientMetric[])
    : [];
  const sessions = device.router.hotspotSessions;
  const sessionByMac = new Map(sessions.filter((item) => item.macAddress).map((item) => [normalizeMac(item.macAddress!), item]));

  let hotspotActive: RouterOsRecord[] = [];
  let hotspotHosts: RouterOsRecord[] = [];
  let hotspotLeases: RouterOsRecord[] = [];
  let liveError: string | null = null;
  try {
    const client = new RouterOsClient(await routerWithCredential(device.router.id, admin.tenantId, "DISCOVERY"));
    const [active, hosts, hotspotServers, dhcpServers, leases] = await Promise.all([
      client.request<RouterOsRecord[]>("ip/hotspot/active"),
      client.request<RouterOsRecord[]>("ip/hotspot/host"),
      client.request<RouterOsRecord[]>("ip/hotspot"),
      client.request<RouterOsRecord[]>("ip/dhcp-server"),
      client.request<RouterOsRecord[]>("ip/dhcp-server/lease"),
    ]);
    const hotspotInterfaces = new Set(
      hotspotServers.filter((item) => !routerBool(item.disabled) && !routerBool(item.invalid)).map((item) => String(item.interface ?? "")),
    );
    const hotspotDhcpServers = new Set(
      dhcpServers.filter((item) => hotspotInterfaces.has(String(item.interface ?? ""))).map((item) => String(item.name ?? "")),
    );
    hotspotActive = active;
    hotspotHosts = hosts;
    hotspotLeases = leases.filter((item) => String(item.status ?? "").toLowerCase() === "bound" && hotspotDhcpServers.has(String(item.server ?? "")));
  } catch (error) {
    liveError = error instanceof Error ? error.message : "Live RouterOS client data is unavailable";
  }

  const connectedByMac = new Map<string, ConnectedClient>();
  const ensureClient = (macAddress: string | undefined, fallback: string) => {
    const normalized = macAddress ? normalizeMac(macAddress) : "";
    const key = normalized || fallback;
    const existing = connectedByMac.get(key);
    if (existing) return existing;
    const created: ConnectedClient = { key, macAddress };
    connectedByMac.set(key, created);
    return created;
  };

  for (const client of wirelessClients) {
    const row = ensureClient(client.macAddress, client.id ?? `wireless-${connectedByMac.size}`);
    row.wireless = client;
  }
  for (const lease of hotspotLeases) {
    const macAddress = textValue(lease["mac-address"]);
    const row = ensureClient(macAddress, `lease-${String(lease[".id"] ?? connectedByMac.size)}`);
    row.ipAddress = textValue(lease.address) ?? row.ipAddress;
    row.hostName = textValue(lease["host-name"]) ?? row.hostName;
    row.dhcpServer = textValue(lease.server) ?? row.dhcpServer;
  }
  for (const host of hotspotHosts) {
    const macAddress = textValue(host["mac-address"]);
    const row = ensureClient(macAddress, `host-${String(host[".id"] ?? connectedByMac.size)}`);
    row.hotspotHost = chooseHotspotHost(row.hotspotHost, host);
    row.ipAddress = textValue(host.address) ?? row.ipAddress;
  }
  for (const active of hotspotActive) {
    const macAddress = textValue(active["mac-address"]);
    const row = ensureClient(macAddress, `active-${String(active[".id"] ?? connectedByMac.size)}`);
    row.hotspotActive = active;
    row.ipAddress = textValue(active.address) ?? row.ipAddress;
  }
  const clients = [...connectedByMac.values()].sort((left, right) => {
    const leftRank = left.hotspotActive ? 0 : left.hotspotHost ? 1 : left.wireless ? 2 : 3;
    const rightRank = right.hotspotActive ? 0 : right.hotspotHost ? 1 : right.wireless ? 2 : 3;
    return leftRank - rightRank || String(left.hostName ?? left.macAddress).localeCompare(String(right.hostName ?? right.macAddress));
  });

  return (
    <AppContent
      title={`${device.name} · Connected Clients`}
      breadcrumbs={[{ label: "Device Overview", href: `/admin/network/devices/${device.id}/overview` }, { label: "Connected Clients" }]}
    >
      {query.success && <Alert variant="success" dismissible>{query.success}</Alert>}
      {query.error && <Alert variant="danger" dismissible>{query.error}</Alert>}

      <DeviceNavigation deviceId={device.id} routerId={device.router.id} roles={device.roleAssignments} deviceRole={device.router.deviceRole} capabilities={device.router.capabilities} />

      <ActivePageRefresh label="Connected-client data" />
      {liveError && <div className="alert alert-warning">Live RouterOS query failed: {liveError}. Showing the latest stored radio sample.</div>}

      <div className="row g-3 mb-3">
        <div className="col-md-4"><div className="border rounded p-3 h-100"><div className="small text-secondary">HotSpot authenticated</div><div className="fs-3 fw-semibold">{hotspotActive.length}</div></div></div>
        <div className="col-md-4"><div className="border rounded p-3 h-100"><div className="small text-secondary">Waiting at HotSpot</div><div className="fs-3 fw-semibold">{clients.filter((item) => item.hotspotHost && !item.hotspotActive).length}</div></div></div>
        <div className="col-md-4"><div className="border rounded p-3 h-100"><div className="small text-secondary">HotSpot DHCP clients</div><div className="fs-3 fw-semibold">{hotspotLeases.length}</div></div></div>
      </div>

      <Card title="Live HotSpot Clients, DHCP Leases, and Wireless Registrations" theme="primary">
        <div className="table-responsive">
          <table className="table align-middle table-hover">
            <thead>
              <tr>
                <th>MAC Address</th>
                <th>Device / IP</th>
                <th>Connection</th>
                <th>State</th>
                <th>Signal</th>
                <th>HotSpot Customer</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {clients.map((client) => {
                const session = client.macAddress ? sessionByMac.get(normalizeMac(client.macAddress)) : undefined;
                const hotspotUsername = textValue(client.hotspotActive?.user);
                return (
                  <tr key={client.key}>
                    <td>
                      <code>{client.macAddress ?? "N/A"}</code>
                    </td>
                    <td>
                      <strong>{client.hostName ?? "Unknown device"}</strong>
                      <div className="small text-secondary">{client.ipAddress ?? "No IP reported"}</div>
                    </td>
                    <td>
                      <strong>{client.wireless?.ssid ?? client.dhcpServer ?? "HotSpot"}</strong>
                      <div className="small text-secondary">{client.wireless?.interface ?? (client.hotspotHost ? "HotSpot host" : "DHCP lease")}</div>
                    </td>
                    <td>
                      <StatusPill value={client.hotspotActive ? "AUTHENTICATED" : client.hotspotHost ? "WAITING FOR LOGIN" : client.wireless?.authorized ? "WI-FI CONNECTED" : "DHCP LEASE"} />
                      <div className="small text-secondary">{textValue(client.hotspotActive?.uptime) ?? client.wireless?.uptime ?? ""}</div>
                    </td>
                    <td>{client.wireless?.signal == null ? "N/A" : `${client.wireless.signal} dBm`}<div className="small text-secondary">{client.wireless ? `${client.wireless.txRate ?? "N/A"} / ${client.wireless.rxRate ?? "N/A"}` : "Via downstream AP"}</div></td>
                    <td>
                      {session?.subscription ? (
                        <div>
                          <strong>
                            {session.subscription.customer.firstName} {session.subscription.customer.lastName}
                          </strong>
                          <div className="small text-secondary">{session.subscription.plan.name}</div>
                        </div>
                      ) : hotspotUsername ? (
                        <div><strong>{hotspotUsername}</strong><div className="small text-secondary">Authenticated on RouterOS</div></div>
                      ) : (
                        <span className="text-secondary small">Not authenticated</span>
                      )}
                    </td>
                    <td>
                      <div className="d-flex gap-1">
                        {client.macAddress && client.wireless && (
                          <Link
                            className="btn btn-sm btn-outline-primary"
                            href={`/admin/network/devices/${device.id}/sector-monitor/clients/${encodeURIComponent(client.macAddress)}`}
                          >
                            Details
                          </Link>
                        )}
                        {session && (
                          <form action={disconnectHotspotSession}>
                            <input type="hidden" name="sessionId" value={session.id} />
                            <button type="submit" className="btn btn-sm btn-outline-danger" title="Disconnect Session">
                              Disconnect
                            </button>
                          </form>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
              {!clients.length && (
                <tr>
                  <td colSpan={7} className="text-center text-secondary py-4">
                    No live HotSpot clients, bound HotSpot DHCP leases, or wireless registrations were reported by the router.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </AppContent>
  );
}

function normalizeMac(value: string) {
  return value.replace(/[^a-f0-9]/gi, "").toLowerCase();
}

function textValue(value: unknown) {
  if (value === undefined || value === null || value === "") return undefined;
  return String(value);
}

function routerBool(value: unknown) {
  return value === true || value === "true" || value === "yes";
}

function chooseHotspotHost(current: RouterOsRecord | undefined, candidate: RouterOsRecord) {
  if (!current || routerBool(candidate.authorized) || (!current.address && candidate.address)) return candidate;
  return current;
}
