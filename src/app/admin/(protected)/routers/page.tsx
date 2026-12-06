import Link from "next/link";
import { addRouter } from "@/actions/routers";
import { StatusPill } from "@/components/status-pill";
import { AppContent, Card } from "@/components/ui/admin-primitives";
import { Alert } from "@/components/ui/alert";
import { SubmitButton } from "@/components/ui/button";
import { Icon } from "@/components/ui/icons";
import { PasswordInput } from "@/components/ui/password-input";
import { FormField } from "@/components/ui/primitives";
import { requireAdmin } from "@/lib/auth";
import { db } from "@/lib/db";
import { shouldPollWirelessMetrics } from "@/lib/network/capabilities";

export default async function RoutersPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; notice?: string }>;
}) {
  const admin = await requireAdmin();
  const [{ error, notice }, routers, nonRouterDevices] = await Promise.all([
    searchParams,
    db.router.findMany({
      where: { tenantId: admin.tenantId },
      include: { site: true, device: { include: { roleAssignments: true } } },
      orderBy: { createdAt: "desc" },
    }),
    db.networkDevice.findMany({
      where: { tenantId: admin.tenantId, router: { is: null } },
      include: { site: true, parentDevice: true, controller: true },
      orderBy: { createdAt: "desc" },
    }),
  ]);

  return (
    <AppContent
      title="Network devices & gateways"
      breadcrumbs={[{ label: "Overview", href: "/admin" }, { label: "Network devices" }]}
      actions={
        <div className="d-flex flex-wrap gap-2">
          <Link className="btn btn-outline-secondary btn-sm" href="/admin/network/controllers">
            <Icon name="cloud-check" size={14} />
            <span>Vendor Controllers</span>
          </Link>
          <Link className="btn btn-outline-primary btn-sm" href="/admin/network-devices/add/device">
            <Icon name="layers" size={14} />
            <span>Add Switch / AP / CPE</span>
          </Link>
          <Link className="btn btn-primary btn-sm" href="/admin/network-devices/add/mikrotik">
            <Icon name="plus" size={14} />
            <span>Add MikroTik Gateway</span>
          </Link>
        </div>
      }
    >
      {error && (
        <Alert variant="danger" dismissible>
          {error}
        </Alert>
      )}
      {notice && (
        <Alert variant="success" dismissible>
          {notice}
        </Alert>
      )}

      <div className="row g-4">
        <div className="col-xl-8">
          <Card title="Managed MikroTik gateways" theme="primary">
            <div className="table-responsive">
              <table className="table align-middle table-hover mb-0">
                <thead>
                  <tr>
                    <th>Gateway</th>
                    <th>Role</th>
                    <th>Site</th>
                    <th>Capabilities</th>
                    <th>Status</th>
                    <th>Last seen</th>
                    <th className="text-end">Workspace</th>
                  </tr>
                </thead>
                <tbody>
                  {routers.map((router) => {
                    const hasWireless = shouldPollWirelessMetrics({
                      deviceRole: router.deviceRole,
                      capabilities: router.capabilities,
                    });
                    return (
                      <tr key={router.id}>
                        <td>
                          <div className="fw-semibold">{router.name}</div>
                          <div className="small text-secondary font-monospace">{router.baseUrl}</div>
                        </td>
                        <td>
                          <span className="status-badge status-badge--info">
                            {router.deviceRole.replaceAll("_", " ")}
                          </span>
                        </td>
                        <td>{router.site.name}</td>
                        <td>
                          <div className="d-flex flex-wrap gap-1">
                            {router.capabilities.map((cap) => (
                              <span key={cap} className="status-badge status-badge--neutral">
                                {cap.replaceAll("_", " ")}
                              </span>
                            ))}
                          </div>
                        </td>
                        <td>
                          <StatusPill value={router.status} />
                        </td>
                        <td className="tabular-nums small text-secondary">
                          {router.lastSeenAt?.toLocaleString("en-NG") ?? "Never"}
                        </td>
                        <td className="text-end">
                          <div className="btn-group btn-group-sm">
                            {router.deviceId && (
                              <Link
                                className="btn btn-primary"
                                href={`/admin/network/devices/${router.deviceId}/overview`}
                              >
                                Overview
                              </Link>
                            )}
                            <Link className="btn btn-outline-primary" href={`/admin/routers/${router.id}`}>
                              Router
                            </Link>
                            {router.deviceId && hasWireless && (
                              <Link
                                className="btn btn-outline-secondary"
                                href={`/admin/network/devices/${router.deviceId}/sector-monitor`}
                              >
                                Sector
                              </Link>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                  {!routers.length && (
                    <tr>
                      <td colSpan={7} className="text-center text-secondary py-5">
                        No MikroTik gateways added yet. Use Add MikroTik Gateway to onboard your first router.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </Card>

          <Card title="Switches, Outdoor APs & Wireless CPEs" theme="info">
            <div className="table-responsive">
              <table className="table align-middle table-hover mb-0">
                <thead>
                  <tr>
                    <th>Device</th>
                    <th>Role / Vendor</th>
                    <th>Parent / Port</th>
                    <th>MAC / Management IP</th>
                    <th>Status</th>
                    <th className="text-end">Workspace</th>
                  </tr>
                </thead>
                <tbody>
                  {nonRouterDevices.map((device) => (
                    <tr key={device.id}>
                      <td>
                        <div className="fw-semibold">{device.name}</div>
                        <div className="small text-secondary">
                          {device.site.name}
                          {device.model ? ` · ${device.model}` : ""}
                        </div>
                      </td>
                      <td>
                        <span className="status-badge status-badge--info d-inline-block mb-1">
                          {device.deviceRole.replaceAll("_", " ")}
                        </span>
                        <div className="small text-secondary">
                          {device.vendorType.replaceAll("_", " ")}
                          {device.controller ? ` · ${device.controller.name}` : ""}
                        </div>
                      </td>
                      <td className="small">
                        {device.parentDevice?.name ?? "Site root"}
                        {device.uplinkPort ? (
                          <div className="font-monospace text-secondary">{device.uplinkPort}</div>
                        ) : null}
                      </td>
                      <td className="font-monospace small">
                        <div>{device.macAddress ?? "N/A"}</div>
                        <div className="text-secondary">{device.managementIp ?? "L2 only (N/A)"}</div>
                      </td>
                      <td>
                        <StatusPill value={device.operatingState} />
                      </td>
                      <td className="text-end">
                        <Link
                          className="btn btn-outline-primary btn-sm"
                          href={`/admin/network/devices/${device.id}/overview`}
                        >
                          Overview
                        </Link>
                      </td>
                    </tr>
                  ))}
                  {!nonRouterDevices.length && (
                    <tr>
                      <td colSpan={6} className="text-center text-secondary py-4">
                        No switches, APs, or CPEs onboarded yet. Add one manually, sync a Vendor Controller, or adopt
                        discovered devices from the Adoption Queue.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </Card>
        </div>

        <div className="col-xl-4">
          <Card title="Attach existing secure MikroTik API" theme="secondary">
            <p className="text-secondary small">
              For a MikroTik gateway already configured with restricted HTTPS REST and a reviewed certificate, attach it
              directly without generating a bootstrap script.
            </p>
            <form action={addRouter} className="d-grid gap-3">
              <FormField id="router-name" label="Router name" required>
                <input id="router-name" className="form-control" name="name" required />
              </FormField>
              <FormField id="router-deviceRole" label="Gateway hardware role" required>
                <select id="router-deviceRole" className="form-select" name="deviceRole" defaultValue="GATEWAY_COMPOSITE">
                  <option value="GATEWAY_STANDALONE">Standalone Gateway (RB5009 / hEX / CCR)</option>
                  <option value="GATEWAY_COMPOSITE">Composite Gateway + Sector AP (mANTBox)</option>
                </select>
              </FormField>
              <FormField id="router-baseUrl" label="HTTPS REST URL" required>
                <input
                  id="router-baseUrl"
                  className="form-control font-monospace"
                  type="url"
                  name="baseUrl"
                  placeholder="https://192.168.88.1"
                  required
                />
              </FormField>
              <FormField id="router-apiUsername" label="API username" required>
                <input id="router-apiUsername" className="form-control" name="apiUsername" required />
              </FormField>
              <FormField id="router-apiPassword" label="API password" required>
                <PasswordInput
                  id="router-apiPassword"
                  name="apiPassword"
                  required
                  minLength={12}
                  autoComplete="new-password"
                />
              </FormField>
              <FormField id="router-tlsFingerprint" label="SHA-256 certificate pin" required>
                <input
                  id="router-tlsFingerprint"
                  className="form-control font-monospace"
                  name="tlsFingerprint"
                  required
                />
              </FormField>
              <div className="form-check">
                <input
                  className="form-check-input"
                  type="checkbox"
                  id="authorizeProvisioning"
                  name="authorizeProvisioning"
                  defaultChecked
                />
                <label className="form-check-label small" htmlFor="authorizeProvisioning">
                  Authorize this API credential for voucher provisioning, backups and approved change plans
                </label>
              </div>
              <SubmitButton className="btn-outline-primary" pendingLabel="Connecting…">
                Add existing connection
              </SubmitButton>
            </form>
          </Card>
        </div>
      </div>
    </AppContent>
  );
}
