import Link from "next/link";
import {
  createPppoeAccountAction,
  disconnectPppoeSessionAction,
  syncPppoeFromRouterAction,
  togglePppoeAccountStatusAction,
  updatePppoeAccountAction,
} from "@/actions/pppoe-cpe";
import { ConfirmButton } from "@/components/confirm-button";
import { AppContent, Card, InfoBox } from "@/components/ui/admin-primitives";
import { Alert } from "@/components/ui/alert";
import { SubmitButton } from "@/components/ui/button";
import { Icon } from "@/components/ui/icons";
import { PasswordInput } from "@/components/ui/password-input";
import { EmptyState, FormField } from "@/components/ui/primitives";
import { StatusBadge } from "@/components/ui/status-badge";
import { requireTenantPermission } from "@/lib/auth";
import { db } from "@/lib/db";
import { formatBytes } from "@/lib/format";

async function loadPppoePageData(tenantId: string) {
  const onlineCutoff = new Date(Date.now() - 10 * 60_000);
  const [routers, accounts, customers, cpeDevices] = await Promise.all([
    db.router.findMany({
      where: { tenantId },
      include: { site: true },
      orderBy: { name: "asc" },
    }),
    db.pppoeAccount.findMany({
      where: { tenantId },
      include: {
        router: { select: { id: true, name: true } },
        customer: true,
        cpeDevice: { select: { id: true, name: true, macAddress: true } },
        subscription: { include: { customer: true, plan: true } },
      },
      orderBy: [{ status: "asc" }, { username: "asc" }],
    }),
    db.customer.findMany({
      where: { tenantId, status: "ACTIVE" },
      orderBy: [{ firstName: "asc" }, { lastName: "asc" }],
      take: 200,
    }),
    db.networkDevice.findMany({
      where: {
        tenantId,
        deviceRole: { in: ["CPE_PPPOE", "CPE_BRIDGE"] },
      },
      orderBy: { name: "asc" },
    }),
  ]);
  return { routers, accounts, customers, cpeDevices, onlineCutoff };
}

export default async function PppoePage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; notice?: string }>;
}) {
  const admin = await requireTenantPermission("network.read");
  const [{ error, notice }, { routers, accounts, customers, cpeDevices, onlineCutoff }] = await Promise.all([
    searchParams,
    loadPppoePageData(admin.tenantId),
  ]);

  const onlineCount = accounts.filter((a) => a.status === "ACTIVE" && a.lastSeenAt && a.lastSeenAt >= onlineCutoff).length;
  const suspendedCount = accounts.filter((a) => a.status === "SUSPENDED").length;
  const macLockedCount = accounts.filter((a) => Boolean(a.callerIdMac)).length;

  return (
    <AppContent
      title="PPPoE Broadband Management"
      breadcrumbs={[
        { label: "Overview", href: "/admin" },
        { label: "PPPoE" },
      ]}
      actions={
        <form action={syncPppoeFromRouterAction}>
          <SubmitButton variant="primary" size="sm" pendingLabel="Queueing sync…">
            <Icon name="refresh" size={14} />
            <span>Sync from MikroTik</span>
          </SubmitButton>
        </form>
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
          <InfoBox icon={<Icon name="ethernet" size={17} />} text="PPPoE accounts" title={String(accounts.length)} theme="primary" />
        </div>
        <div className="col-xl-3 col-md-6">
          <InfoBox icon={<Icon name="activity" size={17} />} text="Active sessions (10m)" title={String(onlineCount)} theme="success" />
        </div>
        <div className="col-xl-3 col-md-6">
          <InfoBox icon={<Icon name="lock" size={17} />} text="Caller-ID MAC locked" title={String(macLockedCount)} theme="info" />
        </div>
        <div className="col-xl-3 col-md-6">
          <InfoBox icon={<Icon name="pause" size={17} />} text="Suspended accounts" title={String(suspendedCount)} theme="warning" />
        </div>
      </div>

      <div className="row g-4">
        <div className="col-xl-8">
          <Card title="PPPoE subscriber accounts" theme="primary">
            {accounts.length === 0 ? (
              <EmptyState
                icon="ethernet"
                title="No PPPoE accounts yet"
                description="Provision a new PPPoE secret on the right or click Sync from MikroTik to import existing RouterOS PPPoE accounts."
              />
            ) : (
              <div className="table-responsive">
                <table className="table align-middle table-hover mb-0">
                  <thead>
                    <tr>
                      <th>Account & Gateway</th>
                      <th>Session & IP</th>
                      <th>Caller-ID Lock</th>
                      <th>Usage (RX / TX)</th>
                      <th>Customer & CPE</th>
                      <th className="text-end">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {accounts.map((acc) => {
                      const isLive = acc.status === "ACTIVE" && Boolean(acc.lastSeenAt && acc.lastSeenAt >= onlineCutoff);
                      const customer = acc.subscription?.customer ?? acc.customer;
                      const displayIp = acc.framedIpAddress ?? acc.staticIp ?? "N/A";
                      return (
                        <tr key={acc.id}>
                          <td>
                            <div className="font-monospace fw-semibold">{acc.username}</div>
                            <div className="small text-secondary">
                              {acc.router?.name ?? "No router"} {acc.profile ? `· ${acc.profile}` : ""}
                            </div>
                          </td>
                          <td>
                            <StatusBadge value={acc.status === "SUSPENDED" ? "SUSPENDED" : isLive ? "ONLINE" : "OFFLINE"} />
                            <div className="font-monospace small text-secondary mt-1">{displayIp}</div>
                          </td>
                          <td>
                            {acc.callerIdMac ? (
                              <span className="status-badge status-badge--info font-monospace">{acc.callerIdMac}</span>
                            ) : (
                              <span className="status-badge status-badge--neutral">Unlocked</span>
                            )}
                          </td>
                          <td className="tabular-nums small">
                            <div>↓ {formatBytes(acc.lastRxBytes)}</div>
                            <div>↑ {formatBytes(acc.lastTxBytes)}</div>
                          </td>
                          <td className="small">
                            <div>{customer ? `${customer.firstName} ${customer.lastName}` : "Unassigned"}</div>
                            {acc.cpeDevice ? (
                              <Link
                                href={`/admin/network/devices/${acc.cpeDevice.id}/overview`}
                                className="text-decoration-none font-monospace"
                              >
                                {acc.cpeDevice.name}
                              </Link>
                            ) : (
                              <span className="text-secondary">No CPE linked</span>
                            )}
                          </td>
                          <td className="text-end">
                            <div className="d-flex flex-column align-items-end gap-2">
                              <div className="d-flex flex-wrap justify-content-end gap-1">
                                <form action={togglePppoeAccountStatusAction}>
                                  <input type="hidden" name="accountId" value={acc.id} />
                                  <input
                                    type="hidden"
                                    name="desiredStatus"
                                    value={acc.status === "SUSPENDED" ? "ACTIVE" : "SUSPENDED"}
                                  />
                                  {acc.status === "SUSPENDED" ? (
                                    <SubmitButton variant="outline-success" size="sm" pendingLabel="Enabling…">
                                      Enable
                                    </SubmitButton>
                                  ) : (
                                    <ConfirmButton
                                      title="Suspend PPPoE account"
                                      message={`Disable '${acc.username}' on MikroTik and disconnect any live session?`}
                                      confirmLabel="Suspend account"
                                      destructive
                                      className="btn btn-outline-warning btn-sm"
                                    >
                                      Suspend
                                    </ConfirmButton>
                                  )}
                                </form>
                                <form action={disconnectPppoeSessionAction}>
                                  <input type="hidden" name="accountId" value={acc.id} />
                                  <ConfirmButton
                                    title="Disconnect active PPPoE session"
                                    message={`Force-disconnect active PPPoE session(s) for '${acc.username}'? The CPE will reconnect if the secret remains enabled.`}
                                    confirmLabel="Disconnect"
                                    destructive
                                    className="btn btn-outline-danger btn-sm"
                                  >
                                    Disconnect
                                  </ConfirmButton>
                                </form>
                              </div>
                              <details className="text-start" style={{ minWidth: 260 }}>
                                <summary className="small text-primary" style={{ cursor: "pointer" }}>
                                  Edit profile / MAC lock
                                </summary>
                                <form action={updatePppoeAccountAction} className="border rounded p-2 mt-2 bg-body-tertiary d-grid gap-2">
                                  <input type="hidden" name="accountId" value={acc.id} />
                                  <FormField id={`pppoe-prof-${acc.id}`} label="RouterOS profile">
                                    <input
                                      id={`pppoe-prof-${acc.id}`}
                                      className="form-control form-control-sm"
                                      name="profile"
                                      defaultValue={acc.profile ?? ""}
                                    />
                                  </FormField>
                                  <FormField id={`pppoe-mac-${acc.id}`} label="Caller-ID MAC (uppercase)">
                                    <input
                                      id={`pppoe-mac-${acc.id}`}
                                      className="form-control form-control-sm font-monospace"
                                      name="callerIdMac"
                                      defaultValue={acc.callerIdMac ?? ""}
                                      placeholder="Leave blank to unlock"
                                    />
                                  </FormField>
                                  <FormField id={`pppoe-ip-${acc.id}`} label="Static remote IP">
                                    <input
                                      id={`pppoe-ip-${acc.id}`}
                                      className="form-control form-control-sm font-monospace"
                                      name="staticIp"
                                      defaultValue={acc.staticIp ?? ""}
                                    />
                                  </FormField>
                                  <FormField id={`pppoe-cust-${acc.id}`} label="Customer">
                                    <select
                                      id={`pppoe-cust-${acc.id}`}
                                      className="form-select form-select-sm"
                                      name="customerId"
                                      defaultValue={acc.customerId ?? ""}
                                    >
                                      <option value="">Unassigned</option>
                                      {customers.map((c) => (
                                        <option key={c.id} value={c.id}>
                                          {c.firstName} {c.lastName}
                                        </option>
                                      ))}
                                    </select>
                                  </FormField>
                                  <FormField id={`pppoe-cpe-${acc.id}`} label="Linked CPE hardware">
                                    <select
                                      id={`pppoe-cpe-${acc.id}`}
                                      className="form-select form-select-sm"
                                      name="cpeDeviceId"
                                      defaultValue={acc.cpeDeviceId ?? ""}
                                    >
                                      <option value="">None</option>
                                      {cpeDevices.map((d) => (
                                        <option key={d.id} value={d.id}>
                                          {d.name} ({d.macAddress ?? "No MAC"})
                                        </option>
                                      ))}
                                    </select>
                                  </FormField>
                                  <FormField id={`pppoe-pass-${acc.id}`} label="Rotate password (optional)">
                                    <input
                                      id={`pppoe-pass-${acc.id}`}
                                      className="form-control form-control-sm"
                                      name="newPassword"
                                      type="password"
                                      autoComplete="new-password"
                                      placeholder="Leave blank to keep current"
                                    />
                                  </FormField>
                                  <SubmitButton variant="primary" size="sm" pendingLabel="Saving…">
                                    Save changes
                                  </SubmitButton>
                                </form>
                              </details>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>

        <div className="col-xl-4">
          <Card title="Provision PPPoE Secret" theme="secondary">
            <form action={createPppoeAccountAction} className="d-grid gap-3">
              <FormField id="new-pppoe-router" label="PPPoE Gateway Router" required>
                <select id="new-pppoe-router" className="form-select" name="routerId" required defaultValue={routers[0]?.id}>
                  {routers.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name} ({r.site.code})
                    </option>
                  ))}
                </select>
              </FormField>
              <FormField id="new-pppoe-user" label="PPPoE username" required>
                <input id="new-pppoe-user" className="form-control font-monospace" name="username" required />
              </FormField>
              <FormField id="new-pppoe-pass" label="PPPoE password" required>
                <PasswordInput id="new-pppoe-pass" name="password" required minLength={6} autoComplete="new-password" />
              </FormField>
              <FormField id="new-pppoe-profile" label="RouterOS PPP profile" helper="e.g. home-20mbps or default">
                <input id="new-pppoe-profile" className="form-control" name="profile" placeholder="default" />
              </FormField>
              <FormField
                id="new-pppoe-mac"
                label="Caller-ID MAC lock (optional)"
                helper="Formatted automatically to UPPERCASE for MikroTik."
              >
                <input
                  id="new-pppoe-mac"
                  className="form-control font-monospace"
                  name="callerIdMac"
                  placeholder="AA:BB:CC:DD:EE:FF"
                />
              </FormField>
              <FormField id="new-pppoe-ip" label="Static IP (optional)">
                <input id="new-pppoe-ip" className="form-control font-monospace" name="staticIp" placeholder="10.200.0.15" />
              </FormField>
              <FormField id="new-pppoe-cust" label="Assign customer (optional)">
                <select id="new-pppoe-cust" className="form-select" name="customerId" defaultValue="">
                  <option value="">Unassigned</option>
                  {customers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.firstName} {c.lastName} ({c.phone})
                    </option>
                  ))}
                </select>
              </FormField>
              <FormField id="new-pppoe-cpe" label="Link CPE hardware (optional)">
                <select id="new-pppoe-cpe" className="form-select" name="cpeDeviceId" defaultValue="">
                  <option value="">None</option>
                  {cpeDevices.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name} ({d.macAddress ?? "No MAC"})
                    </option>
                  ))}
                </select>
              </FormField>
              <SubmitButton variant="primary" pendingLabel="Provisioning…" disabled={!routers.length}>
                <Icon name="plus" size={14} />
                <span>Create PPPoE Secret</span>
              </SubmitButton>
            </form>
          </Card>
        </div>
      </div>
    </AppContent>
  );
}
