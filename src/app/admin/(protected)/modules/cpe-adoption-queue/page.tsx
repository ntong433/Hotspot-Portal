import Link from "next/link";
import type { AdoptionStatus, CpeDiscoverySource, DeviceVendor } from "@/generated/prisma/client";
import {
  adoptCandidateDevice,
  ignoreCandidateDevice,
  restoreCandidateDevice,
  triggerDiscoveryScanNow,
} from "@/actions/adoption";
import { ConfirmButton } from "@/components/confirm-button";
import { AppContent, Card, InfoBox } from "@/components/ui/admin-primitives";
import { Alert } from "@/components/ui/alert";
import { SubmitButton } from "@/components/ui/button";
import { Icon } from "@/components/ui/icons";
import { EmptyState, FormField, Tabs } from "@/components/ui/primitives";
import { StatusBadge } from "@/components/ui/status-badge";
import { requireTenantPermission } from "@/lib/auth";
import { db } from "@/lib/db";

const SOURCE_OPTIONS: Array<{ value: "ALL" | CpeDiscoverySource; label: string }> = [
  { value: "ALL", label: "All sources" },
  { value: "PPPOE_ACTIVE", label: "PPPoE Active" },
  { value: "WIRELESS_REG", label: "Wireless Reg" },
  { value: "BRIDGE_HOST", label: "Bridge Host (L2)" },
  { value: "LLDP_NEIGHBOR", label: "LLDP / MNDP" },
  { value: "ARP", label: "ARP Table" },
];

const STATUS_OPTIONS: Array<{ value: "DISCOVERED" | "IGNORED" | "ADOPTED"; label: string }> = [
  { value: "DISCOVERED", label: "Pending Queue" },
  { value: "IGNORED", label: "Ignored" },
  { value: "ADOPTED", label: "Adopted" },
];

function guessVendorEnum(rawVendor: string | null, rawMeta: unknown): DeviceVendor {
  if (rawMeta && typeof rawMeta === "object" && !Array.isArray(rawMeta)) {
    const dv = (rawMeta as Record<string, unknown>).deviceVendor;
    if (
      dv === "MIKROTIK" ||
      dv === "TPLINK_OMADA" ||
      dv === "TPLINK_PHAROS" ||
      dv === "GRANDSTREAM_GWN" ||
      dv === "UBIQUITI" ||
      dv === "GENERIC_SNMP"
    ) {
      return dv;
    }
  }
  const lower = (rawVendor ?? "").toLowerCase();
  if (lower.includes("mikrotik")) return "MIKROTIK";
  if (lower.includes("grandstream")) return "GRANDSTREAM_GWN";
  if (lower.includes("omada")) return "TPLINK_OMADA";
  if (lower.includes("tp-link")) return "TPLINK_PHAROS";
  if (lower.includes("ubiquiti")) return "UBIQUITI";
  return "GENERIC_SNMP";
}

function guessDefaultRole(source: CpeDiscoverySource, detectedVendor: string | null) {
  if (source === "PPPOE_ACTIVE") return "CPE_PPPOE";
  if (source === "LLDP_NEIGHBOR") {
    const lower = (detectedVendor ?? "").toLowerCase();
    if (lower.includes("grandstream") || lower.includes("omada") || lower.includes("ubiquiti")) {
      return "ACCESS_POINT";
    }
    return "SWITCH";
  }
  return "CPE_BRIDGE";
}

export default async function CpeAdoptionQueuePage({
  searchParams,
}: {
  searchParams: Promise<{ source?: string; status?: string; error?: string; notice?: string }>;
}) {
  const admin = await requireTenantPermission("network.read");
  const query = await searchParams;

  const activeSource: "ALL" | CpeDiscoverySource =
    query.source === "PPPOE_ACTIVE" ||
    query.source === "WIRELESS_REG" ||
    query.source === "BRIDGE_HOST" ||
    query.source === "LLDP_NEIGHBOR" ||
    query.source === "ARP"
      ? query.source
      : "ALL";

  const activeStatus: AdoptionStatus =
    query.status === "IGNORED" || query.status === "ADOPTED" ? query.status : "DISCOVERED";

  const [candidates, counts, sites, parentDevices, customers, pppoeAccounts, routers] = await Promise.all([
    db.cpeAdoptionCandidate.findMany({
      where: {
        tenantId: admin.tenantId,
        status: activeStatus,
        ...(activeSource !== "ALL" ? { discoverySource: activeSource } : {}),
      },
      include: {
        site: true,
        sourceRouter: { select: { id: true, name: true, deviceId: true } },
        adoptedDevice: { select: { id: true, name: true, deviceRole: true } },
      },
      orderBy: { lastSeenAt: "desc" },
      take: 150,
    }),
    db.cpeAdoptionCandidate.groupBy({
      by: ["status", "discoverySource"],
      where: { tenantId: admin.tenantId },
      _count: { _all: true },
    }),
    db.site.findMany({ where: { tenantId: admin.tenantId, active: true }, orderBy: { name: "asc" } }),
    db.networkDevice.findMany({
      where: {
        tenantId: admin.tenantId,
        deviceRole: { in: ["GATEWAY_STANDALONE", "GATEWAY_COMPOSITE", "SWITCH", "ACCESS_POINT"] },
      },
      orderBy: { name: "asc" },
    }),
    db.customer.findMany({
      where: { tenantId: admin.tenantId, status: "ACTIVE" },
      orderBy: [{ firstName: "asc" }, { lastName: "asc" }],
      take: 200,
    }),
    db.pppoeAccount.findMany({
      where: { tenantId: admin.tenantId },
      orderBy: { username: "asc" },
      take: 200,
    }),
    db.router.findMany({
      where: { tenantId: admin.tenantId },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    }),
  ]);

  const pendingTotal = counts.filter((c) => c.status === "DISCOVERED").reduce((s, c) => s + c._count._all, 0);
  const bridgedWirelessPending = counts
    .filter((c) => c.status === "DISCOVERED" && (c.discoverySource === "WIRELESS_REG" || c.discoverySource === "BRIDGE_HOST"))
    .reduce((s, c) => s + c._count._all, 0);
  const pppoePending = counts
    .filter((c) => c.status === "DISCOVERED" && c.discoverySource === "PPPOE_ACTIVE")
    .reduce((s, c) => s + c._count._all, 0);
  const ignoredTotal = counts.filter((c) => c.status === "IGNORED").reduce((s, c) => s + c._count._all, 0);

  return (
    <AppContent
      title="Auto-Discovery & Adoption Queue"
      breadcrumbs={[
        { label: "Overview", href: "/admin" },
        { label: "CPE Adoption Queue" },
      ]}
      actions={
        <form action={triggerDiscoveryScanNow} className="d-flex flex-wrap align-items-center gap-2">
          {routers.length > 1 && (
            <select className="form-select form-select-sm" name="routerId" aria-label="Target gateway for scan" style={{ width: "auto" }}>
              <option value="">All gateways ({routers.length})</option>
              {routers.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
          )}
          <SubmitButton variant="primary" size="sm" pendingLabel="Queueing scan…">
            <Icon name="refresh" size={14} />
            <span>Trigger Discovery Scan Now</span>
          </SubmitButton>
        </form>
      }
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

      <div className="row g-3 mb-4">
        <div className="col-xl-3 col-md-6">
          <InfoBox icon={<Icon name="inbox" size={17} />} text="Pending adoption" title={String(pendingTotal)} theme="primary" />
        </div>
        <div className="col-xl-3 col-md-6">
          <InfoBox icon={<Icon name="signal" size={17} />} text="Bridged / Wireless CPEs" title={String(bridgedWirelessPending)} theme="info" />
        </div>
        <div className="col-xl-3 col-md-6">
          <InfoBox icon={<Icon name="ethernet" size={17} />} text="Active PPPoE CPEs" title={String(pppoePending)} theme="success" />
        </div>
        <div className="col-xl-3 col-md-6">
          <InfoBox icon={<Icon name="slash" size={17} />} text="Ignored MACs" title={String(ignoredTotal)} theme="secondary" />
        </div>
      </div>

      <Card
        title="Discovered network devices & CPEs"
        theme="primary"
        tools={
          <div className="d-flex flex-wrap gap-2">
            {STATUS_OPTIONS.map((opt) => (
              <Link
                key={opt.value}
                href={`/admin/modules/cpe-adoption-queue?status=${opt.value}&source=${activeSource}`}
                className={`btn btn-sm ${activeStatus === opt.value ? "btn-primary" : "btn-outline-secondary"}`}
              >
                {opt.label}
              </Link>
            ))}
          </div>
        }
      >
        <div className="mb-3">
          <Tabs
            items={SOURCE_OPTIONS.map((opt) => ({
              label: opt.label,
              href: `/admin/modules/cpe-adoption-queue?status=${activeStatus}&source=${opt.value}`,
              active: activeSource === opt.value,
            }))}
          />
        </div>

        {candidates.length === 0 ? (
          <EmptyState
            icon="inbox"
            title={`No ${activeStatus.toLowerCase()} candidates`}
            description="Unrecognized MACs seen on MikroTik gateways via PPPoE Active, Wireless Registrations, Bridge Host (L2 bridged CPE210s), LLDP/MNDP Neighbors, or ARP automatically appear here."
          />
        ) : (
          <div className="table-responsive">
            <table className="table align-middle table-hover mb-0">
              <thead>
                <tr>
                  <th>MAC & OUI Vendor</th>
                  <th>Source & Signal</th>
                  <th>IP / Identity</th>
                  <th>Gateway / Interface</th>
                  <th>Last Seen</th>
                  <th className="text-end">Actions</th>
                </tr>
              </thead>
              <tbody>
                {candidates.map((cand) => {
                  const defaultRole = guessDefaultRole(cand.discoverySource, cand.detectedVendor);
                  const defaultVendor = guessVendorEnum(cand.detectedVendor, cand.rawMetadata);
                  const defaultName =
                    cand.hostname ||
                    cand.pppoeUsername ||
                    `${cand.detectedVendor ?? "Device"} ${cand.macAddress.slice(-5).replace(":", "")}`;
                  const matchingPppoe = cand.pppoeUsername
                    ? pppoeAccounts.find((a) => a.username === cand.pppoeUsername)
                    : undefined;

                  return (
                    <tr key={cand.id}>
                      <td>
                        <div className="font-monospace fw-semibold">{cand.macAddress}</div>
                        <div className="d-flex flex-wrap gap-1 mt-1">
                          <span className="status-badge status-badge--info">
                            {cand.detectedVendor ?? "Unknown OUI"}
                          </span>
                          <StatusBadge value={cand.status} />
                        </div>
                      </td>
                      <td>
                        <span className="status-badge status-badge--neutral">
                          {cand.discoverySource.replaceAll("_", " ")}
                        </span>
                        <div className="small text-secondary tabular-nums mt-1">
                          Signal: {cand.signalDbm !== null ? `${cand.signalDbm} dBm` : "N/A"}
                        </div>
                      </td>
                      <td>
                        <div className="font-monospace small">{cand.ipAddress ?? "N/A"}</div>
                        <div className="small text-secondary">
                          {cand.hostname ? cand.hostname : cand.pppoeUsername ? `PPPoE: ${cand.pppoeUsername}` : "L2 device (no hostname)"}
                        </div>
                      </td>
                      <td className="small">
                        <div>{cand.sourceRouter?.name ?? cand.site.name}</div>
                        <div className="font-monospace text-secondary">{cand.ingressInterface ?? "N/A"}</div>
                      </td>
                      <td className="small text-secondary tabular-nums">
                        {cand.lastSeenAt.toLocaleString("en-NG")}
                      </td>
                      <td className="text-end">
                        {cand.status === "ADOPTED" && cand.adoptedDevice ? (
                          <Link
                            className="btn btn-outline-primary btn-sm"
                            href={`/admin/network/devices/${cand.adoptedDevice.id}/overview`}
                          >
                            View {cand.adoptedDevice.name}
                          </Link>
                        ) : cand.status === "IGNORED" ? (
                          <form action={restoreCandidateDevice} className="d-inline">
                            <input type="hidden" name="candidateId" value={cand.id} />
                            <SubmitButton variant="outline-primary" size="sm" pendingLabel="Restoring…">
                              Restore
                            </SubmitButton>
                          </form>
                        ) : (
                          <div className="d-flex flex-column align-items-end gap-2">
                            <div className="d-flex gap-2">
                              <form action={ignoreCandidateDevice}>
                                <input type="hidden" name="candidateId" value={cand.id} />
                                <ConfirmButton
                                  title="Ignore discovered device"
                                  message={`Ignore ${cand.macAddress}? Future gateway scans will keep this MAC hidden until restored.`}
                                  confirmLabel="Ignore MAC"
                                  className="btn btn-outline-secondary btn-sm"
                                >
                                  Ignore
                                </ConfirmButton>
                              </form>
                            </div>
                            <details className="text-start w-100" style={{ minWidth: 320 }}>
                              <summary className="btn btn-primary btn-sm">
                                Adopt Device
                              </summary>
                              <form action={adoptCandidateDevice} className="border rounded p-3 mt-2 bg-body-tertiary d-grid gap-2">
                                <input type="hidden" name="candidateId" value={cand.id} />
                                <FormField id={`adopt-name-${cand.id}`} label="Device name" required>
                                  <input
                                    id={`adopt-name-${cand.id}`}
                                    className="form-control form-control-sm"
                                    name="name"
                                    defaultValue={defaultName}
                                    required
                                  />
                                </FormField>
                                <div className="row g-2">
                                  <div className="col-6">
                                    <FormField id={`adopt-role-${cand.id}`} label="Role" required>
                                      <select
                                        id={`adopt-role-${cand.id}`}
                                        className="form-select form-select-sm"
                                        name="deviceRole"
                                        defaultValue={defaultRole}
                                      >
                                        <option value="CPE_BRIDGE">CPE Bridge (e.g. CPE210)</option>
                                        <option value="CPE_PPPOE">CPE PPPoE</option>
                                        <option value="ACCESS_POINT">Outdoor AP</option>
                                        <option value="SWITCH">Network Switch</option>
                                      </select>
                                    </FormField>
                                  </div>
                                  <div className="col-6">
                                    <FormField id={`adopt-vendor-${cand.id}`} label="Vendor" required>
                                      <select
                                        id={`adopt-vendor-${cand.id}`}
                                        className="form-select form-select-sm"
                                        name="vendorType"
                                        defaultValue={defaultVendor}
                                      >
                                        <option value="TPLINK_PHAROS">TP-Link Pharos</option>
                                        <option value="TPLINK_OMADA">TP-Link Omada</option>
                                        <option value="GRANDSTREAM_GWN">Grandstream GWN</option>
                                        <option value="MIKROTIK">MikroTik</option>
                                        <option value="UBIQUITI">Ubiquiti</option>
                                        <option value="GENERIC_SNMP">Generic SNMP</option>
                                      </select>
                                    </FormField>
                                  </div>
                                </div>
                                <div className="row g-2">
                                  <div className="col-6">
                                    <FormField id={`adopt-site-${cand.id}`} label="Site" required>
                                      <select
                                        id={`adopt-site-${cand.id}`}
                                        className="form-select form-select-sm"
                                        name="siteId"
                                        defaultValue={cand.siteId || sites[0]?.id}
                                      >
                                        {sites.map((s) => (
                                          <option key={s.id} value={s.id}>
                                            {s.name}
                                          </option>
                                        ))}
                                      </select>
                                    </FormField>
                                  </div>
                                  <div className="col-6">
                                    <FormField id={`adopt-parent-${cand.id}`} label="Parent device">
                                      <select
                                        id={`adopt-parent-${cand.id}`}
                                        className="form-select form-select-sm"
                                        name="parentDeviceId"
                                        defaultValue={cand.sourceRouter?.deviceId ?? ""}
                                      >
                                        <option value="">Site root</option>
                                        {parentDevices.map((p) => (
                                          <option key={p.id} value={p.id}>
                                            {p.name}
                                          </option>
                                        ))}
                                      </select>
                                    </FormField>
                                  </div>
                                </div>
                                <div className="row g-2">
                                  <div className="col-6">
                                    <FormField id={`adopt-port-${cand.id}`} label="Uplink port">
                                      <input
                                        id={`adopt-port-${cand.id}`}
                                        className="form-control form-control-sm font-monospace"
                                        name="uplinkPort"
                                        defaultValue={cand.ingressInterface ?? ""}
                                      />
                                    </FormField>
                                  </div>
                                  <div className="col-6">
                                    <FormField id={`adopt-customer-${cand.id}`} label="Customer (optional)">
                                      <select id={`adopt-customer-${cand.id}`} className="form-select form-select-sm" name="customerId" defaultValue="">
                                        <option value="">Unassigned</option>
                                        {customers.map((c) => (
                                          <option key={c.id} value={c.id}>
                                            {c.firstName} {c.lastName}
                                          </option>
                                        ))}
                                      </select>
                                    </FormField>
                                  </div>
                                </div>
                                <FormField id={`adopt-pppoe-${cand.id}`} label="Bind PPPoE account (CPE PPPoE)">
                                  <select
                                    id={`adopt-pppoe-${cand.id}`}
                                    className="form-select form-select-sm"
                                    name="pppoeAccountId"
                                    defaultValue={matchingPppoe?.id ?? ""}
                                  >
                                    <option value="">None</option>
                                    {pppoeAccounts.map((acc) => (
                                      <option key={acc.id} value={acc.id}>
                                        {acc.username} {acc.profile ? `(${acc.profile})` : ""}
                                      </option>
                                    ))}
                                  </select>
                                </FormField>
                                <div className="form-check">
                                  <input
                                    id={`adopt-lock-${cand.id}`}
                                    className="form-check-input"
                                    type="checkbox"
                                    name="lockCallerIdOnRouter"
                                    defaultChecked={cand.discoverySource === "PPPOE_ACTIVE"}
                                  />
                                  <label className="form-check-label small" htmlFor={`adopt-lock-${cand.id}`}>
                                    Lock MikroTik PPPoE <code>caller-id</code> to {cand.macAddress}
                                  </label>
                                </div>
                                <div className="row g-2">
                                  <div className="col-5">
                                    <FormField id={`adopt-snmp-${cand.id}`} label="SNMP (optional)">
                                      <select id={`adopt-snmp-${cand.id}`} className="form-select form-select-sm" name="snmpVersion" defaultValue="none">
                                        <option value="none">Disabled</option>
                                        <option value="2c">SNMPv2c</option>
                                      </select>
                                    </FormField>
                                  </div>
                                  <div className="col-7">
                                    <FormField id={`adopt-comm-${cand.id}`} label="SNMPv2c community">
                                      <input
                                        id={`adopt-comm-${cand.id}`}
                                        className="form-control form-control-sm"
                                        name="snmpCommunity"
                                        type="password"
                                        autoComplete="new-password"
                                        placeholder="Optional"
                                      />
                                    </FormField>
                                  </div>
                                </div>
                                <SubmitButton variant="success" size="sm" pendingLabel="Adopting…">
                                  <Icon name="check" size={14} />
                                  <span>Confirm Adoption</span>
                                </SubmitButton>
                              </form>
                            </details>
                          </div>
                        )}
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
