import Link from "next/link";
import { notFound } from "next/navigation";
import { refreshSectorMonitoring, saveSectorInstallation } from "@/actions/routers";
import { DeviceNavigation } from "@/components/device-navigation";
import { StatusPill } from "@/components/status-pill";
import { AppContent, Card, InfoBox } from "@/components/ui/admin-primitives";
import { Alert } from "@/components/ui/alert";
import { SubmitButton } from "@/components/ui/button";
import { Icon } from "@/components/ui/icons";
import { requireAdmin } from "@/lib/auth";
import { db } from "@/lib/db";
import { formatBytes, formatDuration } from "@/lib/format";
import { hardwareSpecification } from "@/lib/hardware-catalog";

type JsonRecord = Record<string, unknown>;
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
  txBytes?: string;
  rxBytes?: string;
  band?: string;
  authType?: string;
};
type RadioMetric = {
  id?: string;
  name?: string;
  ssid?: string;
  disabled?: boolean;
  running?: boolean;
  bound?: boolean;
  mode?: string;
  country?: string;
  band?: string;
  frequency?: string;
  channel?: string;
  channelWidth?: string;
  txPower?: number;
  rxBytes?: string;
  txBytes?: string;
  lastLinkDownTime?: string;
  dfsState?: string;
};

export default async function SectorMonitorPage({
  params,
  searchParams,
}: {
  params: Promise<{ deviceId: string }>;
  searchParams: Promise<{ q?: string; radio?: string; error?: string }>;
}) {
  const admin = await requireAdmin();
  const [{ deviceId }, query] = await Promise.all([params, searchParams]);
  const device = await db.networkDevice.findFirst({
    where: { id: deviceId, tenantId: admin.tenantId, type: "ROUTER" },
    include: {
      site: true,
      roleAssignments: true,
      router: {
        include: {
          interfaces: { orderBy: { name: "asc" } },
          metricSamples: { orderBy: { capturedAt: "desc" }, take: 120 },
          snapshots: { where: { kind: "FULL_DISCOVERY" }, orderBy: { collectedAt: "desc" }, take: 1 },
        },
      },
    },
  });
  if (!device?.router) notFound();
  const router = device.router;

  const [installationSetting, sessions] = await Promise.all([
    db.systemSetting.findUnique({
      where: { tenantId_key: { tenantId: admin.tenantId, key: `sector.installation.${device.id}` } },
    }),
    db.hotspotSession.findMany({
      where: { tenantId: admin.tenantId, routerId: router.id, active: true },
      include: { subscription: { include: { customer: true, plan: true } } },
    }),
  ]);

  const samples = router.metricSamples;
  const latest = samples[0];
  const previous = samples[1];
  const snapshot = objectValue(router.snapshots[0]?.data);
  const resource = firstRecord(snapshot.resource);
  const license = firstRecord(snapshot.license);
  const specs = hardwareSpecification(router.model ?? device.model);
  const installation = objectValue(installationSetting?.value);
  const radios = jsonArray<RadioMetric>(latest?.radioMetrics);
  const rawClients = jsonArray<ClientMetric>(latest?.clientMetrics);
  const search = (query.q ?? "").trim().toLowerCase();
  const radioFilter = query.radio ?? "";
  const clients = rawClients.filter(
    (client) =>
      (!search ||
        [client.macAddress, client.ssid, client.interface].some((value) =>
          value?.toLowerCase().includes(search),
        )) &&
      (!radioFilter || client.interface === radioFilter),
  );
  const sessionByMac = new Map(
    sessions.filter((session) => session.macAddress).map((session) => [normalizeMac(session.macAddress!), session]),
  );
  const memoryUsed =
    latest?.totalMemoryBytes != null && latest.freeMemoryBytes != null
      ? latest.totalMemoryBytes - latest.freeMemoryBytes
      : null;
  const storageUsed =
    latest?.totalStorageBytes != null && latest.freeStorageBytes != null
      ? latest.totalStorageBytes - latest.freeStorageBytes
      : null;
  const throughput = sampleThroughput(latest, previous);
  const cpuHistory = [...samples].reverse().map((sample) => sample.cpuLoadPercent ?? 0);
  const clientHistory = [...samples].reverse().map((sample) => sample.wirelessClientCount);
  const trafficHistory = historicalThroughput([...samples].reverse());
  const signals = rawClients
    .map((client) => client.signal)
    .filter((value): value is number => typeof value === "number");
  const signalBuckets = {
    strong: signals.filter((value) => value >= -60).length,
    moderate: signals.filter((value) => value < -60 && value >= -75).length,
    weak: signals.filter((value) => value < -75).length,
  };
  const alerts = buildAlerts(router.status, router.lastError, latest, radios);

  return (
    <AppContent
      title={`${device.name} · Sector Monitor`}
      breadcrumbs={[
        { label: "Routers", href: "/admin/routers" },
        { label: device.site.name },
        { label: "Sector Monitor" },
      ]}
      actions={
        <>
          <form action={refreshSectorMonitoring}>
            <input type="hidden" name="deviceId" value={device.id} />
            <SubmitButton className="btn-primary btn-sm" pendingLabel="Polling…">
              <Icon name="refresh" size={14} />
              <span>Refresh statistics</span>
            </SubmitButton>
          </form>
          <a className="btn btn-outline-secondary btn-sm" href={`/api/network-devices/${device.id}/diagnostics`}>
            <Icon name="download" size={14} />
            <span>Export diagnostics</span>
          </a>
        </>
      }
    >
      {query.error && (
        <Alert variant="danger" dismissible>
          {query.error}
        </Alert>
      )}

      <DeviceNavigation
        deviceId={device.id}
        routerId={router.id}
        roles={device.roleAssignments}
        deviceRole={router.deviceRole}
        capabilities={router.capabilities}
      />

      <div className="d-flex flex-wrap align-items-center gap-2 mb-4">
        <StatusPill value={router.status} />
        <span className="status-badge status-badge--neutral">{device.vendor}</span>
        <span className="status-badge status-badge--neutral">
          {router.model ?? device.model ?? "Model not detected"}
        </span>
        <span className="small text-secondary tabular-nums ms-md-auto">
          Last successful poll:{" "}
          {latest?.capturedAt.toLocaleString("en-NG") ?? router.lastSeenAt?.toLocaleString("en-NG") ?? "Never"}
        </span>
      </div>

      {!latest && (
        <Alert variant="warning">
          No real monitoring sample exists yet. The page deliberately shows N/A rather than fabricated telemetry.
          Verify trusted RouterOS HTTPS access, then refresh.
        </Alert>
      )}

      <div className="row g-3 mb-4">
        <div className="col-xl-3 col-md-6">
          <InfoBox
            icon={<Icon name="cpu" size={17} />}
            text="CPU load"
            title={percent(latest?.cpuLoadPercent)}
            theme="primary"
          />
        </div>
        <div className="col-xl-3 col-md-6">
          <InfoBox
            icon={<Icon name="memory" size={17} />}
            text="RAM used"
            title={
              memoryUsed == null
                ? "N/A"
                : `${formatBytes(memoryUsed)} / ${formatBytes(latest!.totalMemoryBytes!)}`
            }
            theme="info"
          />
        </div>
        <div className="col-xl-3 col-md-6">
          <InfoBox
            icon={<Icon name="clock" size={17} />}
            text="Uptime"
            title={latest?.uptimeSeconds == null ? "N/A" : formatDuration(latest.uptimeSeconds)}
            theme="success"
          />
        </div>
        <div className="col-xl-3 col-md-6">
          <InfoBox
            icon={<Icon name="wifi" size={17} />}
            text="Wireless clients"
            title={latest ? String(latest.wirelessClientCount) : "N/A"}
            theme="warning"
          />
        </div>
      </div>

      <div className="row g-4">
        <div className="col-xl-8">
          <Card title="Hardware overview" theme="primary">
            <div className="table-responsive">
              <table className="table align-middle mb-0">
                <tbody>
                  <MetricRow label="Identity" value={router.identity} />
                  <MetricRow
                    label="Manufacturer / model"
                    value={`MikroTik · ${router.model ?? device.model ?? "N/A"}`}
                  />
                  <MetricRow label="Serial number" value={router.serialNumber} />
                  <MetricRow label="RouterOS" value={router.firmwareVersion} />
                  <MetricRow label="Architecture" value={stringValue(resource.architecture) ?? specs?.architecture} />
                  <MetricRow label="CPU" value={stringValue(resource.cpu) ?? specs?.cpu} />
                  <MetricRow
                    label="CPU cores / frequency"
                    value={`${stringValue(resource["cpu-count"]) ?? specs?.cpuCores ?? "N/A"} / ${
                      stringValue(resource["cpu-frequency"]) ?? (specs ? `${specs.cpuFrequencyMhz} MHz` : "N/A")
                    }`}
                  />
                  <MetricRow
                    label="RouterOS license"
                    value={
                      stringValue(license.level) ?? stringValue(resource["license-level"]) ?? specs?.routerOsLicense
                    }
                  />
                  <MetricRow
                    label="Storage used"
                    value={
                      storageUsed == null || latest?.totalStorageBytes == null
                        ? null
                        : `${formatBytes(storageUsed)} / ${formatBytes(latest.totalStorageBytes)}`
                    }
                  />
                  <MetricRow
                    label="PCB temperature"
                    value={latest?.temperatureC == null ? null : `${latest.temperatureC} °C`}
                  />
                  <MetricRow
                    label="Supply voltage"
                    value={latest?.supplyVoltage == null ? null : `${latest.supplyVoltage} V`}
                  />
                  <MetricRow
                    label="API latency"
                    value={latest?.apiLatencyMs == null ? null : `${latest.apiLatencyMs} ms`}
                  />
                </tbody>
              </table>
            </div>
          </Card>

          <Card title="Live wireless radios" theme="info">
            {radios.length ? (
              <div className="row g-3">
                {radios.map((radio, index) => {
                  const fixed = matchRadioSpec(specs?.radios ?? [], radio);
                  return (
                    <div className="col-lg-6" key={radio.id ?? radio.name ?? index}>
                      <div className="border rounded p-3 h-100">
                        <div className="d-flex justify-content-between align-items-start gap-2">
                          <div>
                            <div className="fw-semibold">{radio.name ?? `Radio ${index + 1}`}</div>
                            <div className="small text-secondary">{radio.ssid ?? "SSID not reported"}</div>
                          </div>
                          <StatusPill
                            value={radio.disabled ? "DISABLED" : radio.running || radio.bound ? "ONLINE" : "OFFLINE"}
                          />
                        </div>
                        <dl className="row small mt-3 mb-0 tabular-nums">
                          <dt className="col-6 text-secondary">Band / standard</dt>
                          <dd className="col-6">{radio.band ?? fixed?.standards ?? "N/A"}</dd>
                          <dt className="col-6 text-secondary">Frequency / channel</dt>
                          <dd className="col-6">{radio.frequency ?? radio.channel ?? "N/A"}</dd>
                          <dt className="col-6 text-secondary">Channel width</dt>
                          <dd className="col-6">{radio.channelWidth ?? "N/A"}</dd>
                          <dt className="col-6 text-secondary">Country</dt>
                          <dd className="col-6">{radio.country ?? "N/A"}</dd>
                          <dt className="col-6 text-secondary">Transmit power</dt>
                          <dd className="col-6">{radio.txPower == null ? "N/A" : `${radio.txPower} dBm`}</dd>
                          <dt className="col-6 text-secondary">Antenna gain (fixed)</dt>
                          <dd className="col-6">{fixed ? `${fixed.antennaGainDbi} dBi` : "N/A"}</dd>
                          <dt className="col-6 text-secondary">DFS state</dt>
                          <dd className="col-6">{radio.dfsState ?? "N/A"}</dd>
                        </dl>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className="text-secondary small mb-0">RouterOS has not returned live Wi-Fi interface data.</p>
            )}
            <div className="mt-3">
              <Alert variant="info">
                <strong>Antenna gain</strong> is a fixed hardware characteristic in dBi; <strong>transmit power</strong>{" "}
                is radio output in dBm; EIRP combines output, antenna gain and losses. Country limits are never bypassed.
              </Alert>
            </div>
          </Card>
        </div>

        <div className="col-xl-4">
          <Card title="Manufacturer capability catalog" theme="secondary">
            {specs ? (
              <>
                <h3 className="h6 fw-semibold mb-1">{specs.displayName}</h3>
                <p className="small text-secondary font-monospace mb-3">Product code {specs.productCode}</p>
                {specs.radios.map((radio) => (
                  <div className="border rounded p-3 mb-2" key={radio.band}>
                    <div className="fw-semibold small">{radio.label}</div>
                    <div className="small text-secondary">
                      {radio.generation} · {radio.standards}
                    </div>
                    <div className="small text-secondary">
                      {radio.chains} chains · {radio.antennaGainDbi} dBi fixed gain
                    </div>
                    <div className="small text-secondary">
                      Up to {radio.maxDataRateMbps} Mbit/s manufacturer data rate
                    </div>
                  </div>
                ))}
                <a
                  href={specs.sourceUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="small d-inline-flex align-items-center gap-1 mt-1"
                >
                  <span>Official MikroTik specification</span>
                  <Icon name="external-link" size={13} />
                </a>
              </>
            ) : (
              <p className="text-secondary small mb-0">
                No maintained hardware specification matches this detected model. Live values remain separate and
                unsupported fields show N/A.
              </p>
            )}
          </Card>

          <Card title="Current sector traffic" theme="success">
            <div className="d-grid gap-2 tabular-nums">
              <div className="d-flex justify-content-between align-items-baseline border-bottom pb-2">
                <span className="small text-secondary text-uppercase fw-semibold">Download</span>
                <span className="fs-4 fw-bold">↓ {formatRate(throughput.rxBps)}</span>
              </div>
              <div className="d-flex justify-content-between align-items-baseline">
                <span className="small text-secondary text-uppercase fw-semibold">Upload</span>
                <span className="fs-4 fw-bold">↑ {formatRate(throughput.txBps)}</span>
              </div>
            </div>
            <p className="small text-secondary mt-3 mb-0">
              Sum of interface counters between the two latest samples. Not equivalent to billed HotSpot usage and may
              include forwarded traffic.
            </p>
          </Card>

          <Card
            title="Threshold alerts"
            theme={alerts.some((alert) => alert.level === "danger") ? "danger" : "warning"}
          >
            <ul className="list-group list-group-flush">
              {alerts.map((alert, index) => (
                <li className="list-group-item px-0 d-flex align-items-start gap-2 small" key={`${alert.text}-${index}`}>
                  <StatusPill value={alert.level === "danger" ? "FAILED" : "WARNING"} />
                  <span>{alert.text}</span>
                </li>
              ))}
              {!alerts.length && (
                <li className="list-group-item px-0 small text-secondary">
                  No current threshold alert. Notification routing is not yet configured.
                </li>
              )}
            </ul>
          </Card>
        </div>
      </div>

      <div className="row g-4 mt-1">
        <div className="col-xl-4">
          <HistoryCard title="CPU over recent samples" values={cpuHistory} suffix="%" />
        </div>
        <div className="col-xl-4">
          <HistoryCard title="Clients over recent samples" values={clientHistory} />
        </div>
        <div className="col-xl-4">
          <HistoryCard title="Aggregate throughput trend" values={trafficHistory} formatter={formatRate} />
        </div>
      </div>

      <div className="row g-4 mt-1">
        <div className="col-xl-4">
          <Card title="Signal diagnostics" theme="warning">
            <div className="row g-2 text-center tabular-nums">
              <div className="col-4">
                <div className="border rounded p-2">
                  <div className="fs-3 fw-bold text-success">{signalBuckets.strong}</div>
                  <div className="small text-secondary">
                    Strong
                    <br />≥ −60 dBm
                  </div>
                </div>
              </div>
              <div className="col-4">
                <div className="border rounded p-2">
                  <div className="fs-3 fw-bold text-warning">{signalBuckets.moderate}</div>
                  <div className="small text-secondary">
                    Moderate
                    <br />
                    −61 to −75
                  </div>
                </div>
              </div>
              <div className="col-4">
                <div className="border rounded p-2">
                  <div className="fs-3 fw-bold text-danger">{signalBuckets.weak}</div>
                  <div className="small text-secondary">
                    Weak
                    <br />
                    &lt; −75 dBm
                  </div>
                </div>
              </div>
            </div>
            <p className="small text-secondary mt-3 mb-0">
              Configurable operational guideposts, not universal performance guarantees. SNR/noise are shown only when
              RouterOS exposes them.
            </p>
          </Card>
        </div>

        <div className="col-xl-8">
          <Card title="Connected wireless clients" theme="primary">
            <form className="row g-2 mb-3">
              <div className="col-md-6">
                <input
                  className="form-control form-control-sm"
                  name="q"
                  defaultValue={query.q}
                  placeholder="Search MAC, SSID or radio"
                  aria-label="Search MAC, SSID or radio"
                />
              </div>
              <div className="col-md-4">
                <select
                  className="form-select form-select-sm"
                  name="radio"
                  defaultValue={radioFilter}
                  aria-label="Filter by radio"
                >
                  <option value="">All radios</option>
                  {radios.map(
                    (radio) =>
                      radio.name && (
                        <option key={radio.name} value={radio.name}>
                          {radio.name}
                        </option>
                      ),
                  )}
                </select>
              </div>
              <div className="col-md-2">
                <button className="btn btn-sm btn-outline-primary w-100" type="submit">
                  Filter
                </button>
              </div>
            </form>
            <div className="table-responsive">
              <table className="table table-sm align-middle table-hover mb-0">
                <thead>
                  <tr>
                    <th>Client</th>
                    <th>SSID / radio</th>
                    <th>State</th>
                    <th>Signal</th>
                    <th>TX / RX rate</th>
                    <th>Customer</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {clients.map((client, index) => {
                    const session = client.macAddress
                      ? sessionByMac.get(normalizeMac(client.macAddress))
                      : undefined;
                    return (
                      <tr key={client.id ?? client.macAddress ?? index}>
                        <td>
                          <code>{client.macAddress ?? "N/A"}</code>
                          <div className="small text-secondary font-monospace">IP {session?.ipAddress ?? "N/A"}</div>
                        </td>
                        <td>
                          {client.ssid ?? "N/A"}
                          <div className="small text-secondary">{client.interface ?? "N/A"}</div>
                        </td>
                        <td>
                          <StatusPill value={client.authorized ? "AUTHORIZED" : "ASSOCIATED"} />
                          <div className="small text-secondary">
                            {session ? "HotSpot authenticated" : "No active HotSpot session"}
                          </div>
                        </td>
                        <td className={`tabular-nums ${signalClass(client.signal)}`}>
                          {client.signal == null ? "N/A" : `${client.signal} dBm`}
                        </td>
                        <td className="tabular-nums small">
                          {client.txRate ?? "N/A"} / {client.rxRate ?? "N/A"}
                        </td>
                        <td>
                          {session?.subscription?.customer
                            ? `${session.subscription.customer.firstName} ${session.subscription.customer.lastName}`
                            : "Unassigned"}
                          <div className="small text-secondary">
                            {session?.subscription?.plan.name ?? "No subscription match"}
                          </div>
                        </td>
                        <td className="text-end">
                          {client.macAddress && (
                            <Link
                              className="btn btn-sm btn-outline-primary"
                              href={`/admin/network/devices/${device.id}/sector-monitor/clients/${encodeURIComponent(
                                client.macAddress,
                              )}`}
                            >
                              Open
                            </Link>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                  {!clients.length && (
                    <tr>
                      <td colSpan={7} className="text-center text-secondary py-4">
                        {latest
                          ? "No associated clients match the filter."
                          : "No real client sample is available."}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      </div>

      <div className="row g-4 mt-1">
        <div className="col-xl-6">
          <Card title="Installation and coverage notes" theme="info">
            <form action={saveSectorInstallation} className="row g-3">
              <input type="hidden" name="deviceId" value={device.id} />
              <div className="col-md-6">
                <label className="form-label" htmlFor="sector-coords">
                  Coordinates
                </label>
                <input
                  id="sector-coords"
                  className="form-control"
                  name="coordinates"
                  defaultValue={textSetting(installation.coordinates)}
                  placeholder="Administrator-entered only"
                />
              </div>
              <div className="col-md-3">
                <label className="form-label" htmlFor="sector-height">
                  Height (m)
                </label>
                <input
                  id="sector-height"
                  className="form-control"
                  type="number"
                  step="0.1"
                  min="0"
                  max="500"
                  name="installationHeightM"
                  defaultValue={textSetting(installation.installationHeightM)}
                />
              </div>
              <div className="col-md-3">
                <label className="form-label" htmlFor="sector-azimuth">
                  Azimuth (°)
                </label>
                <input
                  id="sector-azimuth"
                  className="form-control"
                  type="number"
                  step="0.1"
                  min="0"
                  max="359.9"
                  name="sectorAzimuth"
                  defaultValue={textSetting(installation.sectorAzimuth)}
                />
              </div>
              <div className="col-md-6">
                <label className="form-label" htmlFor="sector-direction">
                  Mounting direction
                </label>
                <input
                  id="sector-direction"
                  className="form-control"
                  name="mountingDirection"
                  defaultValue={textSetting(installation.mountingDirection)}
                />
              </div>
              <div className="col-md-6">
                <label className="form-label" htmlFor="sector-area">
                  Intended coverage area
                </label>
                <input
                  id="sector-area"
                  className="form-control"
                  name="intendedCoverageArea"
                  defaultValue={textSetting(installation.intendedCoverageArea)}
                />
              </div>
              <div className="col-12">
                <label className="form-label" htmlFor="sector-notes">
                  Installation notes
                </label>
                <textarea
                  id="sector-notes"
                  className="form-control"
                  name="notes"
                  rows={3}
                  defaultValue={textSetting(installation.notes)}
                />
              </div>
              <div className="col-12">
                <SubmitButton className="btn-outline-primary" pendingLabel="Saving…">
                  Save installation details
                </SubmitButton>
              </div>
            </form>
            <p className="small text-secondary mt-3 mb-0">
              Coverage distance is not calculated from antenna gain alone. Field survey, terrain, regulatory limits and
              CPE characteristics are required.
            </p>
          </Card>
        </div>

        <div className="col-xl-6">
          <Card title="Management actions" theme="secondary">
            <div className="d-grid gap-2 mb-3">
              <Link className="btn btn-outline-primary" href={`/admin/routers/${router.id}`}>
                Inspect configuration and router logs
              </Link>
              <Link className="btn btn-outline-warning" href={`/admin/routers/${router.id}`}>
                Propose reviewed configuration changes
              </Link>
              <Link className="btn btn-outline-secondary" href="/admin/change-plans">
                Review approved change plans
              </Link>
            </div>
            <Alert variant="warning">
              Radio disablement, firmware upgrades, reboots and management-network changes are intentionally unavailable
              here until a backup and verified recovery path are attached to an approved change plan.
            </Alert>
          </Card>
        </div>
      </div>
    </AppContent>
  );
}

function MetricRow({ label, value }: { label: string; value?: string | null }) {
  return (
    <tr>
      <th className="w-50 text-secondary fw-medium">{label}</th>
      <td className="tabular-nums">{value || "N/A"}</td>
    </tr>
  );
}
function percent(value?: number | null) {
  return value == null ? "N/A" : `${value}%`;
}
function objectValue(value: unknown): JsonRecord {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as JsonRecord) : {};
}
function firstRecord(value: unknown): JsonRecord {
  return Array.isArray(value) && value[0] && typeof value[0] === "object"
    ? (value[0] as JsonRecord)
    : objectValue(value);
}
function stringValue(value: unknown) {
  return value == null || value === "" ? undefined : String(value);
}
function jsonArray<T>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : [];
}
function normalizeMac(value: string) {
  return value.replace(/[^a-f0-9]/gi, "").toLowerCase();
}
function textSetting(value: unknown) {
  return value == null ? "" : String(value);
}
function matchRadioSpec(specs: Array<{ band: string; standards: string; antennaGainDbi: number }>, radio: RadioMetric) {
  const value = `${radio.band ?? ""} ${radio.frequency ?? ""}`;
  return specs.find((item) => value.includes(item.band.startsWith("2.4") ? "2" : "5"));
}
function signalClass(signal?: number) {
  return signal == null
    ? "text-secondary"
    : signal >= -60
      ? "text-success fw-semibold"
      : signal >= -75
        ? "text-warning fw-semibold"
        : "text-danger fw-semibold";
}
function formatRate(bitsPerSecond: number) {
  if (!Number.isFinite(bitsPerSecond) || bitsPerSecond <= 0) return "0 bps";
  if (bitsPerSecond >= 1e9) return `${(bitsPerSecond / 1e9).toFixed(2)} Gbps`;
  if (bitsPerSecond >= 1e6) return `${(bitsPerSecond / 1e6).toFixed(2)} Mbps`;
  if (bitsPerSecond >= 1e3) return `${(bitsPerSecond / 1e3).toFixed(1)} Kbps`;
  return `${Math.round(bitsPerSecond)} bps`;
}
function sampleThroughput(
  latest: { rxBytes: bigint; txBytes: bigint; capturedAt: Date } | undefined,
  previous: { rxBytes: bigint; txBytes: bigint; capturedAt: Date } | undefined,
) {
  if (!latest || !previous) return { rxBps: 0, txBps: 0 };
  const seconds = Math.max(1, (latest.capturedAt.getTime() - previous.capturedAt.getTime()) / 1000);
  return {
    rxBps: Math.max(0, (Number(latest.rxBytes - previous.rxBytes) * 8) / seconds),
    txBps: Math.max(0, (Number(latest.txBytes - previous.txBytes) * 8) / seconds),
  };
}
function historicalThroughput(samples: Array<{ rxBytes: bigint; txBytes: bigint; capturedAt: Date }>) {
  return samples.map((sample, index) =>
    index === 0
      ? 0
      : sampleThroughput(sample, samples[index - 1]).rxBps +
        sampleThroughput(sample, samples[index - 1]).txBps,
  );
}
function buildAlerts(
  status: string,
  lastError: string | null,
  latest: { cpuLoadPercent: number | null; totalMemoryBytes: bigint | null; freeMemoryBytes: bigint | null } | undefined,
  radios: RadioMetric[],
) {
  const alerts: Array<{ level: "danger" | "warning" | "info"; text: string }> = [];
  if (status === "OFFLINE") alerts.push({ level: "danger", text: `Router unreachable${lastError ? `: ${lastError}` : ""}` });
  if ((latest?.cpuLoadPercent ?? 0) >= 85) alerts.push({ level: "warning", text: `High CPU usage: ${latest!.cpuLoadPercent}%` });
  if (
    latest?.totalMemoryBytes &&
    latest.freeMemoryBytes != null &&
    Number(latest.freeMemoryBytes) / Number(latest.totalMemoryBytes) < 0.1
  ) {
    alerts.push({ level: "warning", text: "Free memory is below 10%." });
  }
  for (const radio of radios.filter((item) => item.disabled)) {
    alerts.push({ level: "warning", text: `Wireless interface ${radio.name ?? "unknown"} is disabled.` });
  }
  return alerts;
}

function HistoryCard({
  title,
  values,
  suffix = "",
  formatter,
}: {
  title: string;
  values: number[];
  suffix?: string;
  formatter?: (value: number) => string;
}) {
  const current = values.at(-1);
  const peak = values.length ? Math.max(...values) : null;
  const fmt = (v: number) => (formatter ? formatter(v) : `${v}${suffix}`);
  return (
    <Card title={title} theme="secondary">
      <Sparkline values={values} label={title} />
      <div className="d-flex justify-content-between align-items-center small text-secondary tabular-nums mt-2 pt-2 border-top">
        <span>{values.length} persisted samples</span>
        <span>
          Peak: <strong className="text-body">{peak == null ? "N/A" : fmt(peak)}</strong> · Latest:{" "}
          <strong className="text-body">{current == null ? "N/A" : fmt(current)}</strong>
        </span>
      </div>
    </Card>
  );
}

function Sparkline({ values, label }: { values: number[]; label: string }) {
  if (values.length < 2) {
    return (
      <div
        className="d-flex align-items-center justify-content-center text-secondary small border rounded bg-body-tertiary"
        style={{ height: 100 }}
      >
        Awaiting historical samples (N/A)
      </div>
    );
  }
  const maximum = Math.max(1, ...values);
  const coords = values.map((value, index) => {
    const x = 4 + (index / (values.length - 1)) * 292;
    const y = 84 - (value / maximum) * 72;
    return { x, y };
  });
  const linePoints = coords.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");
  const areaPoints = `4,84 ${linePoints} 296,84`;
  const last = coords[coords.length - 1];

  return (
    <svg role="img" aria-label={`${label} historical trend`} viewBox="0 0 300 96" className="w-100" style={{ height: 100 }}>
      <line x1="4" y1="12" x2="296" y2="12" stroke="var(--border-subtle)" strokeDasharray="3 3" strokeWidth="1" />
      <line x1="4" y1="48" x2="296" y2="48" stroke="var(--border-subtle)" strokeDasharray="3 3" strokeWidth="1" />
      <line x1="4" y1="84" x2="296" y2="84" stroke="var(--border-strong)" strokeWidth="1" />
      <polygon points={areaPoints} fill="var(--brand-primary)" fillOpacity="0.1" />
      <polyline
        fill="none"
        stroke="var(--brand-primary)"
        strokeWidth="2.25"
        strokeLinejoin="round"
        strokeLinecap="round"
        points={linePoints}
      />
      <circle cx={last.x} cy={last.y} r="3.5" fill="var(--brand-primary)" />
    </svg>
  );
}
