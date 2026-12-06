import Link from "next/link";
import { swapCpeHardwareAction } from "@/actions/pppoe-cpe";
import { ConfirmButton } from "@/components/confirm-button";
import { AppContent, Card, InfoBox } from "@/components/ui/admin-primitives";
import { Alert } from "@/components/ui/alert";
import { Icon } from "@/components/ui/icons";
import { EmptyState, FormField } from "@/components/ui/primitives";
import { StatusBadge } from "@/components/ui/status-badge";
import { requireTenantPermission } from "@/lib/auth";
import { db } from "@/lib/db";
import { formatDuration } from "@/lib/format";

export default async function CpeManagementPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; notice?: string }>;
}) {
  const admin = await requireTenantPermission("network.read");
  const [{ error, notice }, cpes, pendingCandidates] = await Promise.all([
    searchParams,
    db.cpeDevice.findMany({
      where: { tenantId: admin.tenantId },
      include: {
        site: true,
        customer: true,
        networkDevice: {
          include: {
            parentDevice: { select: { id: true, name: true } },
            pppoeAccounts: { select: { id: true, username: true, callerIdMac: true, status: true } },
            telemetrySamples: { orderBy: { capturedAt: "desc" }, take: 1 },
          },
        },
      },
      orderBy: { updatedAt: "desc" },
    }),
    db.cpeAdoptionCandidate.findMany({
      where: { tenantId: admin.tenantId, status: "DISCOVERED" },
      orderBy: { lastSeenAt: "desc" },
      take: 50,
    }),
  ]);

  const onlineCount = cpes.filter((c) => c.online || c.networkDevice.operatingState === "ONLINE").length;
  const bridgedCount = cpes.filter((c) => c.networkDevice.deviceRole === "CPE_BRIDGE").length;
  const pppoeCount = cpes.filter((c) => c.networkDevice.deviceRole === "CPE_PPPOE").length;

  return (
    <AppContent
      title="CPE Fleet Management"
      breadcrumbs={[
        { label: "Overview", href: "/admin" },
        { label: "CPE Management" },
      ]}
      actions={
        <div className="d-flex flex-wrap gap-2">
          <Link className="btn btn-outline-primary btn-sm" href="/admin/modules/cpe-adoption-queue">
            <Icon name="inbox" size={14} />
            <span>Adoption Queue ({pendingCandidates.length})</span>
          </Link>
          <Link className="btn btn-primary btn-sm" href="/admin/network-devices/add/device?role=CPE_BRIDGE">
            <Icon name="plus" size={14} />
            <span>Onboard CPE</span>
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

      <div className="row g-3 mb-4">
        <div className="col-xl-3 col-md-6">
          <InfoBox icon={<Icon name="cpe" size={17} />} text="Adopted CPEs" title={String(cpes.length)} theme="primary" />
        </div>
        <div className="col-xl-3 col-md-6">
          <InfoBox icon={<Icon name="check-circle" size={17} />} text="CPEs online" title={String(onlineCount)} theme="success" />
        </div>
        <div className="col-xl-3 col-md-6">
          <InfoBox icon={<Icon name="signal" size={17} />} text="Bridged CPEs (e.g. CPE210)" title={String(bridgedCount)} theme="info" />
        </div>
        <div className="col-xl-3 col-md-6">
          <InfoBox icon={<Icon name="ethernet" size={17} />} text="PPPoE CPEs" title={String(pppoeCount)} theme="secondary" />
        </div>
      </div>

      <Card title="Adopted customer-premises equipment" theme="primary">
        {cpes.length === 0 ? (
          <EmptyState
            icon="cpe"
            title="No customer CPEs adopted yet"
            description="Adopt bridged Client-mode CPE210s or PPPoE CPEs from the Adoption Queue, or onboard one manually."
            action={
              <Link className="btn btn-primary btn-sm" href="/admin/modules/cpe-adoption-queue">
                Open Adoption Queue
              </Link>
            }
          />
        ) : (
          <div className="table-responsive">
            <table className="table align-middle table-hover mb-0">
              <thead>
                <tr>
                  <th>CPE & Hardware</th>
                  <th>Role & Parent</th>
                  <th>Customer & PPPoE</th>
                  <th>Signal / Uptime / WAN</th>
                  <th>Last Contact</th>
                  <th>Status</th>
                  <th className="text-end">Hardware Actions</th>
                </tr>
              </thead>
              <tbody>
                {cpes.map((cpe) => {
                  const dev = cpe.networkDevice;
                  const signalObj =
                    cpe.signalMetrics && typeof cpe.signalMetrics === "object" && !Array.isArray(cpe.signalMetrics)
                      ? (cpe.signalMetrics as Record<string, unknown>)
                      : null;
                  const signalDbm = typeof signalObj?.signalDbm === "number" ? `${signalObj.signalDbm} dBm` : "N/A";
                  const latestTelemetry = dev.telemetrySamples[0];
                  const uptimeStr =
                    latestTelemetry?.uptimeSeconds != null ? formatDuration(latestTelemetry.uptimeSeconds) : "N/A";

                  return (
                    <tr key={cpe.id}>
                      <td>
                        <Link
                          href={`/admin/network/devices/${dev.id}/overview`}
                          className="fw-semibold text-decoration-none"
                        >
                          {dev.name}
                        </Link>
                        <div className="font-monospace small text-secondary">{dev.macAddress ?? "N/A"}</div>
                        <div className="small text-secondary">
                          {dev.vendorType.replaceAll("_", " ")} {dev.model ? `· ${dev.model}` : ""}
                        </div>
                      </td>
                      <td className="small">
                        <span className="status-badge status-badge--info d-inline-block mb-1">
                          {dev.deviceRole.replaceAll("_", " ")}
                        </span>
                        <div>{dev.parentDevice?.name ?? cpe.site.name}</div>
                        {dev.uplinkPort && <div className="font-monospace text-secondary">{dev.uplinkPort}</div>}
                      </td>
                      <td className="small">
                        <div>
                          {cpe.customer ? `${cpe.customer.firstName} ${cpe.customer.lastName}` : "Unassigned"}
                        </div>
                        {dev.pppoeAccounts.length > 0 ? (
                          dev.pppoeAccounts.map((acc) => (
                            <div key={acc.id} className="font-monospace text-secondary">
                              PPPoE: {acc.username}
                            </div>
                          ))
                        ) : (
                          <div className="text-secondary">No PPPoE bound</div>
                        )}
                      </td>
                      <td className="small tabular-nums">
                        <div>Signal: {signalDbm}</div>
                        <div>Uptime: {uptimeStr}</div>
                        <div className="font-monospace text-secondary">IP: {cpe.wanIp ?? dev.managementIp ?? "N/A"}</div>
                      </td>
                      <td className="small text-secondary tabular-nums">
                        {cpe.lastContactAt?.toLocaleString("en-NG") ?? dev.lastSeenAt?.toLocaleString("en-NG") ?? "Never"}
                      </td>
                      <td>
                        <StatusBadge value={cpe.online || dev.operatingState === "ONLINE" ? "ONLINE" : "OFFLINE"} />
                      </td>
                      <td className="text-end">
                        <details className="text-start" style={{ minWidth: 270 }}>
                          <summary className="btn btn-outline-warning btn-sm">Swap CPE Hardware</summary>
                          <form action={swapCpeHardwareAction} className="border rounded p-3 mt-2 bg-body-tertiary d-grid gap-2">
                            <input type="hidden" name="cpeDeviceId" value={cpe.id} />
                            <p className="small text-secondary mb-1">
                              Replaces the physical MAC on <strong>{dev.name}</strong> and updates linked MikroTik PPPoE{" "}
                              <code>caller-id</code> locks without touching customer billing or subscriptions.
                            </p>
                            {pendingCandidates.length > 0 && (
                              <FormField id={`swap-cand-${cpe.id}`} label="Or mark queue candidate adopted (optional)">
                                <select id={`swap-cand-${cpe.id}`} className="form-select form-select-sm" name="candidateId" defaultValue="">
                                  <option value="">Manual MAC entry</option>
                                  {pendingCandidates.map((cand) => (
                                    <option key={cand.id} value={cand.id}>
                                      {cand.macAddress} ({cand.detectedVendor ?? cand.discoverySource})
                                    </option>
                                  ))}
                                </select>
                              </FormField>
                            )}
                            <FormField id={`swap-mac-${cpe.id}`} label="Replacement CPE MAC address" required>
                              <input
                                id={`swap-mac-${cpe.id}`}
                                className="form-control form-control-sm font-monospace"
                                name="newMacAddress"
                                placeholder="50:C7:BF:AA:BB:CC"
                                required
                              />
                            </FormField>
                            <FormField id={`swap-model-${cpe.id}`} label="Replacement model (optional)">
                              <input
                                id={`swap-model-${cpe.id}`}
                                className="form-control form-control-sm"
                                name="newModel"
                                placeholder={dev.model ?? "TP-Link CPE210"}
                              />
                            </FormField>
                            <ConfirmButton
                              title="Confirm CPE hardware swap"
                              message={`Swap MAC for '${dev.name}'? Customer billing and subscriptions will be preserved, and any linked PPPoE caller-id lock will migrate to the new MAC.`}
                              confirmLabel="Swap Hardware"
                              destructive
                              className="btn btn-warning btn-sm"
                            >
                              Swap Hardware
                            </ConfirmButton>
                          </form>
                        </details>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </AppContent>
  );
}
