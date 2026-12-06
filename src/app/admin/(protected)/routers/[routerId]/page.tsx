import Link from "next/link";
import { notFound } from "next/navigation";
import {
  discoverRouter,
  generateChangePlan,
  queueRouterBackup,
  saveRouterCaCertificate,
  saveRouterProvisioningCredential,
  testRouterConnection,
} from "@/actions/routers";
import { DeviceNavigation } from "@/components/device-navigation";
import { StatusPill } from "@/components/status-pill";
import { AppContent, Card, InfoBox } from "@/components/ui/admin-primitives";
import { Alert } from "@/components/ui/alert";
import { SubmitButton } from "@/components/ui/button";
import { Icon } from "@/components/ui/icons";
import { PasswordInput } from "@/components/ui/password-input";
import { requireAdmin } from "@/lib/auth";
import { db } from "@/lib/db";
import { formatBytes, formatDuration } from "@/lib/format";

export default async function RouterDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ routerId: string }>;
  searchParams: Promise<{ error?: string }>;
}) {
  const [{ routerId }, { error }] = await Promise.all([params, searchParams]);
  const admin = await requireAdmin();
  const router = await db.router.findFirst({
    where: { id: routerId, tenantId: admin.tenantId },
    include: {
      site: true,
      credentials: { where: { active: true } },
      device: { include: { roleAssignments: true } },
      interfaces: { orderBy: { name: "asc" } },
      snapshots: { orderBy: { collectedAt: "desc" }, take: 1 },
      backups: { orderBy: { createdAt: "desc" }, take: 5 },
      onboardings: { orderBy: { createdAt: "desc" }, take: 1 },
    },
  });
  if (!router) notFound();

  const provisioningCredential = router.credentials.find((item) => item.purpose === "PROVISIONING");
  const snapshot =
    router.snapshots[0]?.data &&
    typeof router.snapshots[0].data === "object" &&
    !Array.isArray(router.snapshots[0].data)
      ? (router.snapshots[0].data as Record<string, unknown>)
      : {};
  const failedLogins = records(snapshot.logs)
    .filter(
      (item) =>
        /login|auth/i.test(String(item.message ?? "")) &&
        /fail|invalid|reject/i.test(String(item.message ?? "")),
    )
    .slice(-5)
    .reverse();

  return (
    <AppContent
      title={router.name}
      breadcrumbs={[
        { label: "Overview", href: "/admin" },
        { label: "Routers", href: "/admin/routers" },
        { label: router.name },
      ]}
      actions={<StatusPill value={router.status} />}
    >
      {router.device && (
        <DeviceNavigation
          deviceId={router.device.id}
          routerId={router.id}
          roles={router.device.roleAssignments}
          deviceRole={router.deviceRole}
          capabilities={router.capabilities}
        />
      )}

      {error && (
        <Alert variant="danger" dismissible>
          {error}
        </Alert>
      )}

      <div className="d-flex flex-wrap align-items-center gap-2 mb-4">
        <form action={testRouterConnection}>
          <input type="hidden" name="routerId" value={router.id} />
          <SubmitButton className="btn-primary btn-sm" pendingLabel="Testing…">
            <Icon name="plug" size={14} />
            <span>Test connection</span>
          </SubmitButton>
        </form>
        <form action={discoverRouter}>
          <input type="hidden" name="routerId" value={router.id} />
          <SubmitButton className="btn-outline-primary btn-sm" pendingLabel="Reading…">
            <Icon name="search" size={14} />
            <span>Read configuration</span>
          </SubmitButton>
        </form>
        <form action={generateChangePlan}>
          <input type="hidden" name="routerId" value={router.id} />
          <SubmitButton className="btn-outline-warning btn-sm" pendingLabel="Planning…">
            <Icon name="topology" size={14} />
            <span>Generate change plan</span>
          </SubmitButton>
        </form>
        <form action={queueRouterBackup}>
          <input type="hidden" name="routerId" value={router.id} />
          <SubmitButton className="btn-outline-secondary btn-sm" pendingLabel="Queueing…">
            <Icon name="server" size={14} />
            <span>Queue backup</span>
          </SubmitButton>
        </form>
        {router.deviceId && (
          <Link
            className="btn btn-outline-secondary btn-sm"
            href={`/admin/network/devices/${router.deviceId}/sector-monitor`}
          >
            <Icon name="sector" size={14} />
            <span>Sector monitor</span>
          </Link>
        )}
      </div>

      <div className="row g-3 mb-4">
        <div className="col-lg-3 col-sm-6">
          <InfoBox
            icon={<Icon name="cpu" size={17} />}
            text="CPU load"
            title={router.cpuLoadPercent === null ? "—" : `${router.cpuLoadPercent}%`}
            theme="primary"
          />
        </div>
        <div className="col-lg-3 col-sm-6">
          <InfoBox
            icon={<Icon name="memory" size={17} />}
            text="Free memory"
            title={router.freeMemoryBytes === null ? "—" : formatBytes(router.freeMemoryBytes)}
            theme="info"
          />
        </div>
        <div className="col-lg-3 col-sm-6">
          <InfoBox
            icon={<Icon name="clock" size={17} />}
            text="Uptime"
            title={formatDuration(router.uptimeSeconds)}
            theme="success"
          />
        </div>
        <div className="col-lg-3 col-sm-6">
          <InfoBox
            icon={<Icon name="thermometer" size={17} />}
            text="Temperature"
            title={router.temperatureC === null ? "Not reported" : `${router.temperatureC} °C`}
            theme="warning"
          />
        </div>
      </div>

      <div className="row g-4">
        <div className="col-lg-8">
          <div id="interfaces">
            <Card title="Interfaces" theme="primary">
              <div className="table-responsive">
                <table className="table align-middle table-hover mb-0">
                  <thead>
                    <tr>
                      <th>Name</th>
                      <th>Type</th>
                      <th>Status</th>
                      <th>RX</th>
                      <th>TX</th>
                      <th>Observed</th>
                    </tr>
                  </thead>
                  <tbody>
                    {router.interfaces.map((item) => (
                      <tr key={item.id}>
                        <td>
                          <div className="fw-semibold">{item.name}</div>
                          <div className="small text-secondary font-monospace">{item.macAddress}</div>
                        </td>
                        <td>{item.type}</td>
                        <td>
                          {item.disabled ? (
                            <StatusPill value="DISABLED" />
                          ) : (
                            <StatusPill value={item.running ? "ONLINE" : "OFFLINE"} />
                          )}
                        </td>
                        <td className="tabular-nums">{formatBytes(item.rxBytes)}</td>
                        <td className="tabular-nums">{formatBytes(item.txBytes)}</td>
                        <td className="tabular-nums small text-secondary">
                          {item.observedAt.toLocaleTimeString("en-NG")}
                        </td>
                      </tr>
                    ))}
                    {!router.interfaces.length && (
                      <tr>
                        <td colSpan={6} className="text-center text-secondary py-4">
                          Run configuration discovery to load interfaces.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </Card>
          </div>

          <div id="network-configuration">
            <Card title="Discovered RouterOS services" theme="info">
              <div className="row g-3 text-center">
                {[
                  ["DHCP servers", records(snapshot.dhcpServers).length],
                  ["HotSpot servers", records(snapshot.hotspotServers).length],
                  ["Active users", records(snapshot.hotspotActive).length],
                  ["NAT rules", records(snapshot.nat).length],
                  ["Firewall rules", records(snapshot.firewall).length],
                  ["Simple queues", records(snapshot.queues).length],
                ].map(([label, count]) => (
                  <div className="col-6 col-md-4" key={String(label)}>
                    <div className="border rounded p-3 h-100">
                      <div className="fs-4 fw-bold tabular-nums">{count}</div>
                      <div className="small text-secondary">{label}</div>
                    </div>
                  </div>
                ))}
              </div>
            </Card>
          </div>
        </div>

        <div className="col-lg-4">
          <Card title="RouterOS identity" theme="secondary">
            <dl className="row small mb-0">
              <dt className="col-5 text-secondary">Site</dt>
              <dd className="col-7">{router.site.name}</dd>
              <dt className="col-5 text-secondary">Identity</dt>
              <dd className="col-7 font-monospace">{router.identity ?? "—"}</dd>
              <dt className="col-5 text-secondary">Model</dt>
              <dd className="col-7">{router.model ?? "—"}</dd>
              <dt className="col-5 text-secondary">Firmware</dt>
              <dd className="col-7 font-monospace">{router.firmwareVersion ?? "—"}</dd>
              <dt className="col-5 text-secondary">API user</dt>
              <dd className="col-7 font-monospace">{router.apiUsername}</dd>
              <dt className="col-5 text-secondary">Provisioning</dt>
              <dd className="col-7 font-monospace">
                {provisioningCredential ? provisioningCredential.username : "Not configured"}
              </dd>
              <dt className="col-5 text-secondary">TLS trust</dt>
              <dd className="col-7">
                {router.encryptedCaPem
                  ? "Private/trusted CA"
                  : router.tlsFingerprint
                    ? "Pinned certificate"
                    : "Not configured"}
              </dd>
              <dt className="col-5 text-secondary">Last audit</dt>
              <dd className="col-7 tabular-nums">
                {router.snapshots[0]?.collectedAt.toLocaleString("en-NG") ?? "Never"}
              </dd>
            </dl>
            {router.lastError && (
              <div className="mt-3">
                <Alert variant="danger">{router.lastError}</Alert>
              </div>
            )}
          </Card>

          {router.onboardings[0] && (
            <Card title="Onboarding preflight" theme="primary">
              <div className="d-flex align-items-center justify-content-between gap-2">
                <StatusPill value={router.onboardings[0].status} />
                <Link
                  className="btn btn-sm btn-outline-primary"
                  href={`/admin/router-onboarding/${router.onboardings[0].id}`}
                >
                  View preflight
                </Link>
              </div>
            </Card>
          )}

          <Card title="Trusted RouterOS CA" theme="success">
            <form action={saveRouterCaCertificate} className="d-grid gap-2">
              <input type="hidden" name="routerId" value={router.id} />
              <div>
                <label className="form-label small" htmlFor="router-caPem">
                  Paste exported public CA PEM
                </label>
                <textarea
                  id="router-caPem"
                  className="form-control font-monospace small"
                  name="caPem"
                  rows={4}
                  placeholder="-----BEGIN CERTIFICATE-----"
                  required
                />
              </div>
              <SubmitButton className="btn-outline-success btn-sm" pendingLabel="Saving…">
                Save CA trust
              </SubmitButton>
            </form>
          </Card>

          <Card title="Provisioning credential" theme="warning">
            <form action={saveRouterProvisioningCredential} className="d-grid gap-2">
              <input type="hidden" name="routerId" value={router.id} />
              <div className="small text-secondary">
                {provisioningCredential
                  ? `Active provisioning identity: ${provisioningCredential.username}`
                  : "Required for voucher provisioning, backups, change plans and portal deployment."}
              </div>
              <div>
                <label className="form-label small mb-1" htmlFor="prov-username">
                  Dedicated provisioning username
                </label>
                <input
                  id="prov-username"
                  className="form-control form-control-sm"
                  name="provisioningUsername"
                  autoComplete="off"
                  placeholder={router.apiUsername}
                />
              </div>
              <div>
                <label className="form-label small mb-1" htmlFor="prov-password">
                  Dedicated provisioning password (12+ chars)
                </label>
                <PasswordInput
                  id="prov-password"
                  name="provisioningPassword"
                  autoComplete="new-password"
                  className="form-control form-control-sm"
                />
              </div>
              <div className="form-check">
                <input
                  className="form-check-input"
                  type="checkbox"
                  id="promoteDiscovery"
                  name="promoteDiscovery"
                />
                <label className="form-check-label small" htmlFor="promoteDiscovery">
                  Promote existing discovery credential instead
                </label>
              </div>
              <div>
                <label className="form-label small mb-1" htmlFor="prov-confirm">
                  Type PROVISION to confirm
                </label>
                <input
                  id="prov-confirm"
                  className="form-control form-control-sm font-monospace"
                  name="confirmation"
                  placeholder="PROVISION"
                  required
                />
              </div>
              <SubmitButton className="btn-outline-warning btn-sm" pendingLabel="Saving…">
                Save provisioning credential
              </SubmitButton>
            </form>
          </Card>

          <div id="logs-events">
            <Card title="Recent failed logins" theme="warning">
              <ul className="list-group list-group-flush">
                {failedLogins.map((entry, index) => (
                  <li className="list-group-item px-0 small" key={index}>
                    <div>{String(entry.message ?? "Authentication failure")}</div>
                    <div className="text-secondary tabular-nums">{String(entry.time ?? "")}</div>
                  </li>
                ))}
                {!failedLogins.length && (
                  <li className="list-group-item px-0 small text-secondary">
                    No matching failure logs in the latest snapshot.
                  </li>
                )}
              </ul>
            </Card>
          </div>

          <div id="backups-restore">
            <Card title="Backups" theme="info">
              <ul className="list-group list-group-flush">
                {router.backups.map((backup) => (
                  <li className="list-group-item px-0" key={backup.id}>
                    <div className="fw-semibold font-monospace small">{backup.routerFilename}</div>
                    <div className="small text-secondary tabular-nums">
                      {backup.createdAt.toLocaleString("en-NG")} · stored on router
                    </div>
                  </li>
                ))}
                {!router.backups.length && (
                  <li className="list-group-item px-0 small text-secondary">No recorded backups.</li>
                )}
              </ul>
            </Card>
          </div>
        </div>
      </div>
    </AppContent>
  );
}

function records(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value)
    ? value.filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === "object")
    : [];
}
