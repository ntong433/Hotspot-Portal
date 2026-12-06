import Link from "next/link";
import { notFound } from "next/navigation";
import { rebootControllerDeviceAction } from "@/actions/controllers";
import { triggerDeviceSnmpPollAction } from "@/actions/network-onboarding";
import { discoverRouter, generateChangePlan, queueRouterBackup, rediscoverDeviceCapabilities } from "@/actions/routers";
import { ConfirmButton } from "@/components/confirm-button";
import { DeviceNavigation } from "@/components/device-navigation";
import { StatusPill } from "@/components/status-pill";
import { AppContent, Card, InfoBox } from "@/components/ui/admin-primitives";
import { Alert } from "@/components/ui/alert";
import { SubmitButton } from "@/components/ui/button";
import { Icon } from "@/components/ui/icons";
import { StatusBadge } from "@/components/ui/status-badge";
import { requireAdmin } from "@/lib/auth";
import { db } from "@/lib/db";
import { formatBytes, formatDuration } from "@/lib/format";
import { hasCapability } from "@/lib/network/capabilities";

type JsonRecord = Record<string, unknown>;

type SnmpIfRow = {
  index?: number;
  name?: string;
  operStatus?: string;
  rxBytes?: string;
  txBytes?: string;
};

export default async function DeviceOverviewPage({
  params,
  searchParams,
}: {
  params: Promise<{ deviceId: string }>;
  searchParams: Promise<{ error?: string; notice?: string }>;
}) {
  const admin = await requireAdmin();
  const [{ deviceId }, query] = await Promise.all([params, searchParams]);
  const device = await db.networkDevice.findFirst({
    where: { id: deviceId, tenantId: admin.tenantId },
    include: {
      tenant: true,
      site: true,
      connector: true,
      controller: true,
      parentDevice: { select: { id: true, name: true, deviceRole: true } },
      childDevices: {
        orderBy: [{ deviceRole: "asc" }, { name: "asc" }],
        select: {
          id: true,
          name: true,
          deviceRole: true,
          vendorType: true,
          macAddress: true,
          managementIp: true,
          uplinkPort: true,
          operatingState: true,
          lastSeenAt: true,
        },
      },
      roleAssignments: { orderBy: { role: "asc" } },
      capabilityStates: { orderBy: { capability: "asc" } },
      activationChecks: true,
      telemetrySamples: { orderBy: { capturedAt: "desc" }, take: 6 },
      router: {
        include: {
          interfaces: { orderBy: { name: "asc" } },
          metricSamples: { orderBy: { capturedAt: "desc" }, take: 2 },
          snapshots: { where: { kind: "FULL_DISCOVERY" }, orderBy: { collectedAt: "desc" }, take: 1 },
          onboardings: { orderBy: { createdAt: "desc" }, take: 1 },
          backups: { orderBy: { createdAt: "desc" }, take: 1 },
        },
      },
    },
  });
  if (!device) notFound();

  const router = device.router;
  const effectiveSubject = {
    deviceRole: router?.deviceRole ?? device.deviceRole,
    capabilities: router?.capabilities.length ? router.capabilities : device.deviceCapabilities,
    roleAssignments: device.roleAssignments,
    routerId: router?.id,
  };

  const showSnmpPanel =
    hasCapability(effectiveSubject, "L2_SWITCH") ||
    hasCapability(effectiveSubject, "SNMP_POLL") ||
    Boolean(device.encryptedSnmpAuth);
  const showApPanel =
    hasCapability(effectiveSubject, "WIRELESS_AP") ||
    hasCapability(effectiveSubject, "CONTROLLER_SYNC") ||
    Boolean(device.controllerId);
  const showDownstreamPanel =
    hasCapability(effectiveSubject, "HOTSPOT_GATEWAY") ||
    hasCapability(effectiveSubject, "L2_SWITCH") ||
    device.childDevices.length > 0;

  const latest = router?.metricSamples[0];
  const latestSnmp = device.telemetrySamples.find((s) => s.source === "SNMP");
  const latestController = device.telemetrySamples.find((s) => s.source === "CONTROLLER");

  const snmpInterfaces = Array.isArray(latestSnmp?.interfaceMetrics)
    ? (latestSnmp.interfaceMetrics as SnmpIfRow[])
    : [];
  const snmpWireless = objectValue(latestSnmp?.wirelessMetrics);
  const controllerWireless = objectValue(latestController?.wirelessMetrics);
  const apSsids = Array.isArray(controllerWireless.ssids)
    ? controllerWireless.ssids.map(String).filter(Boolean)
    : [];
  const apChannel =
    typeof controllerWireless.channel === "string" && controllerWireless.channel
      ? controllerWireless.channel
      : "N/A";
  const apClients =
    latestController?.connectedClients ??
    latestSnmp?.connectedClients ??
    (typeof snmpWireless.connectedClients === "number" ? snmpWireless.connectedClients : null);

  const snapshot = objectValue(router?.snapshots[0]?.data);
  const dhcpClients = records(snapshot.dhcpClients);
  const routes = records(snapshot.routes);
  const wan =
    dhcpClients.find((item) => String(item.status ?? "") === "bound") ??
    routes.find((item) => String(item["dst-address"] ?? "") === "0.0.0.0/0" && String(item.active ?? "") === "true");
  const memoryUsed =
    latest?.totalMemoryBytes != null && latest.freeMemoryBytes != null
      ? latest.totalMemoryBytes - latest.freeMemoryBytes
      : null;
  const storageUsed =
    latest?.totalStorageBytes != null && latest.freeStorageBytes != null
      ? latest.totalStorageBytes - latest.freeStorageBytes
      : null;
  const blockingChecks = device.activationChecks.filter(
    (item) => !["CONFIGURED", "OPERATIONAL_TEST_VERIFIED", "PRODUCTION_READY"].includes(item.status),
  );
  const alerts = [
    ...(device.operatingState !== "ONLINE" ? [`Device is ${device.operatingState.toLowerCase()}.`] : []),
    ...(router?.lastError ? [router.lastError] : []),
    ...(latestSnmp?.lastError ? [`SNMP: ${latestSnmp.lastError}`] : []),
    ...(latest?.totalMemoryBytes &&
    latest.freeMemoryBytes != null &&
    Number(latest.freeMemoryBytes) / Number(latest.totalMemoryBytes) < 0.1
      ? ["Free RouterOS memory is below 10%."]
      : []),
  ];

  const uptimeSeconds = latest?.uptimeSeconds ?? latestSnmp?.uptimeSeconds ?? latestController?.uptimeSeconds ?? null;
  const latencyMs = latest?.apiLatencyMs ?? latestSnmp?.latencyMs ?? null;

  return (
    <AppContent
      title={`${device.name} · Device Overview`}
      breadcrumbs={[
        { label: "Network devices", href: "/admin/routers" },
        { label: device.site.name, href: "/admin/sites" },
        { label: "Device Overview" },
      ]}
    >
      {query.error && (
        <Alert variant="danger" dismissible>
          {query.error}
        </Alert>
      )}
      {query.notice && (
        <Alert variant="success" dismissible>
          {query.notice}
        </Alert>
      )}

      <DeviceNavigation
        deviceId={device.id}
        routerId={router?.id}
        roles={device.roleAssignments}
        deviceRole={router?.deviceRole ?? device.deviceRole}
        capabilities={router?.capabilities.length ? router.capabilities : device.deviceCapabilities}
      />

      <div className="d-flex flex-wrap gap-2 mb-4">
        {router && (
          <form action={discoverRouter}>
            <input type="hidden" name="routerId" value={router.id} />
            <SubmitButton variant="primary" size="sm" pendingLabel="Refreshing…">
              <Icon name="refresh" size={14} />
              <span>Refresh device</span>
            </SubmitButton>
          </form>
        )}
        {device.encryptedSnmpAuth && device.managementIp && (
          <form action={triggerDeviceSnmpPollAction}>
            <input type="hidden" name="deviceId" value={device.id} />
            <SubmitButton variant="primary" size="sm" pendingLabel="Polling SNMP…">
              <Icon name="activity" size={14} />
              <span>Poll SNMP Now</span>
            </SubmitButton>
          </form>
        )}
        {device.controllerId && device.macAddress && (
          <form action={rebootControllerDeviceAction}>
            <input type="hidden" name="deviceId" value={device.id} />
            <ConfirmButton
              title="Reboot controller-managed AP"
              message={`Send a remote reboot command to '${device.name}' (${device.macAddress}) via ${device.controller?.name ?? "controller"}? Connected Wi-Fi clients will disconnect briefly.`}
              confirmLabel="Reboot AP"
              destructive
              className="btn btn-outline-danger btn-sm"
            >
              <Icon name="refresh" size={14} />
              <span>Reboot AP</span>
            </ConfirmButton>
          </form>
        )}
        {router && (
          <form action={rediscoverDeviceCapabilities}>
            <input type="hidden" name="deviceId" value={device.id} />
            <SubmitButton variant="outline-primary" size="sm" pendingLabel="Scanning…">
              <Icon name="sparkles" size={14} />
              <span>Rediscover capabilities</span>
            </SubmitButton>
          </form>
        )}
        {router && (
          <form action={queueRouterBackup}>
            <input type="hidden" name="routerId" value={router.id} />
            <SubmitButton variant="outline-secondary" size="sm" pendingLabel="Queueing…">
              <Icon name="download" size={14} />
              <span>Back up configuration</span>
            </SubmitButton>
          </form>
        )}
        {router && (
          <form action={generateChangePlan}>
            <input type="hidden" name="routerId" value={router.id} />
            <SubmitButton variant="outline-warning" size="sm" pendingLabel="Comparing…">
              <Icon name="file-diff" size={14} />
              <span>View configuration differences</span>
            </SubmitButton>
          </form>
        )}
        <Link
          className="btn btn-success btn-sm ms-md-auto"
          href={`/admin/network/devices/${device.id}/operational-activation`}
        >
          <Icon name="list-check" size={14} />
          <span>Operational activation</span>
        </Link>
      </div>

      <div className="row g-3 mb-4">
        <div className="col-xl-3 col-md-6">
          <InfoBox
            icon={<Icon name="cpu" size={17} />}
            text={router ? "CPU load" : "Device role"}
            title={router ? (latest?.cpuLoadPercent == null ? "N/A" : `${latest.cpuLoadPercent}%`) : device.deviceRole.replaceAll("_", " ")}
            theme="primary"
          />
        </div>
        <div className="col-xl-3 col-md-6">
          <InfoBox
            icon={<Icon name={showApPanel && !router ? "users" : "memory"} size={17} />}
            text={showApPanel && !router ? "Connected clients" : "Memory used"}
            title={
              showApPanel && !router
                ? apClients == null
                  ? "N/A"
                  : String(apClients)
                : memoryUsed == null || latest?.totalMemoryBytes == null
                  ? "N/A"
                  : `${formatBytes(memoryUsed)} / ${formatBytes(latest.totalMemoryBytes)}`
            }
            theme="info"
          />
        </div>
        <div className="col-xl-3 col-md-6">
          <InfoBox
            icon={<Icon name="clock" size={17} />}
            text="Uptime"
            title={uptimeSeconds == null ? "N/A" : formatDuration(uptimeSeconds)}
            theme="success"
          />
        </div>
        <div className="col-xl-3 col-md-6">
          <InfoBox
            icon={<Icon name="activity" size={17} />}
            text={router ? "API latency" : "SNMP latency"}
            title={latencyMs == null ? "N/A" : `${latencyMs} ms`}
            theme="warning"
          />
        </div>
      </div>

      <div className="row g-4">
        <div className="col-xl-7">
          <Card title="Canonical device identity" theme="primary">
            <div className="table-responsive">
              <table className="table align-middle mb-0">
                <tbody>
                  <Row label="Canonical device ID" value={device.id} mono />
                  <Row label="Name" value={device.name} />
                  <Row label="Device role" value={(router?.deviceRole ?? device.deviceRole).replaceAll("_", " ")} />
                  <Row label="Site / POP" value={`${device.site.name} (${device.site.code})`} />
                  <Row label="Vendor / model" value={`${device.vendorType.replaceAll("_", " ")} · ${device.model ?? router?.model ?? "N/A"}`} />
                  <Row label="MAC address" value={device.macAddress ?? router?.macAddress} mono />
                  <Row label="Management IP / URL" value={device.managementIp ?? device.managementAddress ?? router?.baseUrl} mono />
                  <Row
                    label="Parent uplink"
                    value={
                      device.parentDevice
                        ? `${device.parentDevice.name}${device.uplinkPort ? ` (${device.uplinkPort})` : ""}`
                        : "Site root"
                    }
                  />
                  <Row label="Firmware / OS" value={device.firmwareVersion ?? router?.firmwareVersion} />
                  <Row label="Last synchronization" value={device.lastSeenAt?.toLocaleString("en-NG")} />
                </tbody>
              </table>
            </div>
          </Card>

          {showSnmpPanel && (
            <Card title="Port & SNMP Telemetry" theme="info">
              {!latestSnmp ? (
                <p className="text-secondary small mb-0">
                  No SNMP telemetry recorded yet (all fields currently <code>N/A</code>).{" "}
                  {device.encryptedSnmpAuth
                    ? "Click Poll SNMP Now or wait for the next 2-minute worker cycle."
                    : "Configure SNMPv2c/v3 credentials on this device to collect IF-MIB and Grandstream GWN telemetry."}
                </p>
              ) : (
                <div className="d-grid gap-3">
                  <dl className="row mb-0 small">
                    <dt className="col-4">sysName</dt>
                    <dd className="col-8 font-monospace">{latestSnmp.sysName ?? "N/A"}</dd>
                    <dt className="col-4">sysDescr</dt>
                    <dd className="col-8">{latestSnmp.sysDescr ?? "N/A"}</dd>
                    <dt className="col-4">Last polled</dt>
                    <dd className="col-8 tabular-nums">{latestSnmp.capturedAt.toLocaleString("en-NG")}</dd>
                  </dl>
                  <div className="table-responsive">
                    <table className="table table-sm align-middle mb-0">
                      <thead>
                        <tr>
                          <th>Port / Interface</th>
                          <th>Oper Status</th>
                          <th className="text-end">RX Octets</th>
                          <th className="text-end">TX Octets</th>
                        </tr>
                      </thead>
                      <tbody>
                        {snmpInterfaces.map((port, idx) => (
                          <tr key={`${port.index ?? idx}`}>
                            <td className="font-monospace">{port.name ?? `if${port.index ?? idx}`}</td>
                            <td>
                              <StatusBadge value={port.operStatus === "up" ? "ONLINE" : port.operStatus === "down" ? "OFFLINE" : "UNKNOWN"} />
                            </td>
                            <td className="text-end tabular-nums">
                              {port.rxBytes ? formatBytes(BigInt(port.rxBytes)) : "N/A"}
                            </td>
                            <td className="text-end tabular-nums">
                              {port.txBytes ? formatBytes(BigInt(port.txBytes)) : "N/A"}
                            </td>
                          </tr>
                        ))}
                        {snmpInterfaces.length === 0 && (
                          <tr>
                            <td colSpan={4} className="text-center text-secondary py-3">
                              IF-MIB interface table returned no rows (N/A).
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </Card>
          )}

          {showApPanel && (
            <Card title="AP Health & Clients" theme="success">
              <dl className="row mb-0 small">
                <dt className="col-5">Controller</dt>
                <dd className="col-7">
                  {device.controller ? (
                    <Link href="/admin/network/controllers">{device.controller.name}</Link>
                  ) : (
                    "Standalone / SNMP only"
                  )}
                </dd>
                <dt className="col-5">Connected clients</dt>
                <dd className="col-7 tabular-nums fw-semibold">{apClients != null ? apClients : "N/A"}</dd>
                <dt className="col-5">Radio channel</dt>
                <dd className="col-7 font-monospace">{apChannel}</dd>
                <dt className="col-5">Broadcast SSIDs</dt>
                <dd className="col-7">{apSsids.length ? apSsids.join(", ") : "N/A"}</dd>
                <dt className="col-5">Last controller sync</dt>
                <dd className="col-7 tabular-nums">
                  {latestController?.capturedAt.toLocaleString("en-NG") ?? "N/A"}
                </dd>
              </dl>
            </Card>
          )}

          {showDownstreamPanel && (
            <Card title={`Connected Downstream Devices (${device.childDevices.length})`} theme="secondary">
              {device.childDevices.length === 0 ? (
                <p className="text-secondary small mb-0">
                  No downstream switches, APs, or CPEs are parented to this device yet. Link child devices via the
                  Adoption Queue or multi-role onboarding.
                </p>
              ) : (
                <div className="table-responsive">
                  <table className="table table-sm align-middle mb-0">
                    <thead>
                      <tr>
                        <th>Device</th>
                        <th>Role</th>
                        <th>Uplink Port</th>
                        <th>MAC / IP</th>
                        <th>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {device.childDevices.map((child) => (
                        <tr key={child.id}>
                          <td>
                            <Link href={`/admin/network/devices/${child.id}/overview`} className="fw-semibold text-decoration-none">
                              {child.name}
                            </Link>
                          </td>
                          <td>
                            <span className="status-badge status-badge--neutral">
                              {child.deviceRole.replaceAll("_", " ")}
                            </span>
                          </td>
                          <td className="font-monospace small">{child.uplinkPort ?? "N/A"}</td>
                          <td className="font-monospace small">
                            <div>{child.macAddress ?? "N/A"}</div>
                            <div className="text-secondary">{child.managementIp ?? "L2 only"}</div>
                          </td>
                          <td>
                            <StatusBadge value={child.operatingState} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          )}
        </div>

        <div className="col-xl-5">
          <Card title="Connection and hardware" theme="secondary">
            <dl className="row mb-0">
              <dt className="col-6">Device state</dt>
              <dd className="col-6">
                <StatusPill value={device.operatingState} />
              </dd>
              <dt className="col-6">Router state</dt>
              <dd className="col-6">{router ? <StatusPill value={router.status} /> : "Not applicable"}</dd>
              <dt className="col-6">WAN</dt>
              <dd className="col-6">
                {router ? (wan ? <StatusPill value="ONLINE" /> : <StatusPill value="NOT DETECTED" />) : "N/A"}
              </dd>
              <dt className="col-6">WAN address</dt>
              <dd className="col-6 font-monospace">{String(wan?.address ?? wan?.gateway ?? "N/A")}</dd>
              <dt className="col-6">Storage used</dt>
              <dd className="col-6">
                {storageUsed == null || latest?.totalStorageBytes == null
                  ? "N/A"
                  : `${formatBytes(storageUsed)} / ${formatBytes(latest.totalStorageBytes)}`}
              </dd>
              <dt className="col-6">Temperature</dt>
              <dd className="col-6">{latest?.temperatureC == null ? "N/A" : `${latest.temperatureC} °C`}</dd>
              <dt className="col-6">Supply voltage</dt>
              <dd className="col-6">{latest?.supplyVoltage == null ? "N/A" : `${latest.supplyVoltage} V`}</dd>
              <dt className="col-6">Latest backup</dt>
              <dd className="col-6">{router?.backups[0]?.createdAt.toLocaleString("en-NG") ?? "None recorded"}</dd>
            </dl>
          </Card>

          <Card title="Operational readiness" theme={blockingChecks.length ? "warning" : "success"}>
            <div className="display-6 fw-bold">
              {device.activationChecks.length
                ? `${device.activationChecks.length - blockingChecks.length}/${device.activationChecks.length}`
                : "Not evaluated"}
            </div>
            <p className="text-secondary">Checks currently configured or verified.</p>
            <Link className="btn btn-outline-primary" href={`/admin/network/devices/${device.id}/operational-activation`}>
              Open activation checklist
            </Link>
          </Card>

          <Card title="Recent alerts" theme={alerts.length ? "warning" : "success"}>
            <ul className="list-group list-group-flush">
              {alerts.map((alert) => (
                <li className="list-group-item px-0 d-flex align-items-center gap-2 small" key={alert}>
                  <Icon name="alert-triangle" size={14} className="text-warning" />
                  <span>{alert}</span>
                </li>
              ))}
              {!alerts.length && (
                <li className="list-group-item px-0 d-flex align-items-center gap-2 small text-success">
                  <Icon name="check-circle" size={14} />
                  <span>No current application alerts.</span>
                </li>
              )}
            </ul>
          </Card>
        </div>
      </div>

      {router && (
        <Card title="RouterOS Interfaces" theme="info">
          <div id="interfaces" className="table-responsive">
            <table className="table align-middle mb-0">
              <thead>
                <tr>
                  <th>Interface</th>
                  <th>Type</th>
                  <th>MAC</th>
                  <th>Status</th>
                  <th>Traffic</th>
                  <th>Observed</th>
                </tr>
              </thead>
              <tbody>
                {router.interfaces.map((item) => (
                  <tr key={item.id}>
                    <td>
                      <strong>{item.name}</strong>
                      {item.ssid && <div className="small text-secondary">{item.ssid}</div>}
                    </td>
                    <td>{item.type}</td>
                    <td className="font-monospace small">{item.macAddress ?? "N/A"}</td>
                    <td>
                      <StatusPill value={item.disabled ? "DISABLED" : item.running ? "ONLINE" : "OFFLINE"} />
                    </td>
                    <td className="tabular-nums small">
                      ↓ {formatBytes(item.rxBytes)} · ↑ {formatBytes(item.txBytes)}
                    </td>
                    <td className="tabular-nums small text-secondary">{item.observedAt.toLocaleString("en-NG")}</td>
                  </tr>
                ))}
                {!router.interfaces.length && (
                  <tr>
                    <td colSpan={6} className="text-center text-secondary py-4">
                      No synchronized interface inventory.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </AppContent>
  );
}

function Row({ label, value, mono = false }: { label: string; value?: string | null; mono?: boolean }) {
  return (
    <tr>
      <th className="w-50">{label}</th>
      <td className={mono ? "font-monospace" : undefined}>{value || "N/A"}</td>
    </tr>
  );
}

function objectValue(value: unknown): JsonRecord {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as JsonRecord) : {};
}

function records(value: unknown): JsonRecord[] {
  return Array.isArray(value) ? value.filter((item): item is JsonRecord => Boolean(item) && typeof item === "object") : [];
}
