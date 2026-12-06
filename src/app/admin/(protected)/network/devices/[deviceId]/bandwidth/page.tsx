import { notFound } from "next/navigation";
import { AppContent, Card, InfoBox } from "@/components/ui/admin-primitives";
import { Alert } from "@/components/ui/alert";
import { Icon } from "@/components/ui/icons";
import { DeviceNavigation } from "@/components/device-navigation";
import { ConfirmButton } from "@/components/confirm-button";
import { StatusPill } from "@/components/status-pill";
import { requireAdmin } from "@/lib/auth";
import { db } from "@/lib/db";
import { formatBytes } from "@/lib/format";
import { generateServiceProfileChangePlan } from "@/actions/routers";
import { createHotspotUserProfile, deleteHotspotUserProfile } from "@/actions/operations";

type JsonRecord = Record<string, unknown>;

export default async function BandwidthPage({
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
          snapshots: { where: { kind: "FULL_DISCOVERY" }, orderBy: { collectedAt: "desc" }, take: 1 },
        },
      },
    },
  });

  if (!device?.router) notFound();

  const snapshot = objectValue(device.router.snapshots[0]?.data);
  const profiles = records(snapshot.hotspotUserProfiles);
  const simpleQueues = records(snapshot.queues);
  const queueTrees = records(snapshot.queueTrees);
  const plans = await db.plan.findMany({
    where: { tenantId: admin.tenantId, serviceType: "HOTSPOT", active: true },
    orderBy: { priceKobo: "asc" },
  });

  return (
    <AppContent
      title={`${device.name} · Bandwidth and Data Quotas`}
      breadcrumbs={[{ label: "Device Overview", href: `/admin/network/devices/${device.id}/overview` }, { label: "Bandwidth" }]}
    >
      {query.success && <Alert variant="success" dismissible>{query.success}</Alert>}
      {query.error && <Alert variant="danger" dismissible>{query.error}</Alert>}

      <DeviceNavigation deviceId={device.id} routerId={device.router.id} roles={device.roleAssignments} deviceRole={device.router.deviceRole} capabilities={device.router.capabilities} />

      <div className="row g-3 mb-4">
        <div className="col-md-3">
          <InfoBox icon="bi bi-person-lines-fill" text="HotSpot profiles" title={String(profiles.length)} theme="primary" />
        </div>
        <div className="col-md-3">
          <InfoBox icon="bi bi-speedometer" text="Simple queues" title={String(simpleQueues.length)} theme="info" />
        </div>
        <div className="col-md-3">
          <InfoBox icon="bi bi-diagram-3" text="Queue trees" title={String(queueTrees.length)} theme="secondary" />
        </div>
        <div className="col-md-3">
          <InfoBox icon="bi bi-tags" text="Active plans" title={String(plans.length)} theme="success" />
        </div>
      </div>

      <div className="row g-4">
        {/* PROFILES TABLE & ACTIONS */}
        <div className="col-xl-8">
          <Card title="RouterOS HotSpot User Profiles" theme="primary">
            <div className="table-responsive">
              <table className="table align-middle table-hover">
                <thead>
                  <tr>
                    <th>Profile Name</th>
                    <th>Rate Limit (Upload/Download)</th>
                    <th>Shared Users</th>
                    <th>Session / Idle Timeout</th>
                    <th>Status</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {profiles.map((item, index) => {
                    const profName = String(item.name ?? "N/A");
                    const isDefault = profName === "default";
                    return (
                      <tr key={String(item[".id"] ?? index)}>
                        <td>
                          <strong>{profName}</strong>
                          {isDefault && <span className="badge bg-secondary ms-1">System Default</span>}
                        </td>
                        <td>
                          <code>{String(item["rate-limit"] ?? "Not configured")}</code>
                        </td>
                        <td>{String(item["shared-users"] ?? "1")}</td>
                        <td>
                          {String(item["session-timeout"] ?? "none")} / {String(item["idle-timeout"] ?? "none")}
                        </td>
                        <td>
                          <StatusPill value={isDefault ? "DEFAULT" : "CONFIGURED"} />
                        </td>
                        <td>
                          {!isDefault && (
                            <form action={deleteHotspotUserProfile}>
                              <input type="hidden" name="routerId" value={device.router!.id} />
                              <input type="hidden" name="profileName" value={profName} />
                              <ConfirmButton
                                className="btn btn-sm btn-outline-danger"
                                title="Delete Profile from Router"
                                message={`Delete RouterOS profile '${profName}'? Any active users on this profile might lose connectivity.`}
                              >
                                Delete
                              </ConfirmButton>
                            </form>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                  {!profiles.length && (
                    <tr>
                      <td colSpan={6} className="text-center text-secondary py-3">
                        No HotSpot profiles found.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </Card>

          <Card title="Discovered Router Queues" theme="info">
            <div className="table-responsive">
              <table className="table table-sm align-middle">
                <thead>
                  <tr>
                    <th>Type</th>
                    <th>Name</th>
                    <th>Target / Parent</th>
                    <th>Max Limit</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {(
                    [
                      ...simpleQueues.map((item) => ({ ...item, queueType: "Simple" })),
                      ...queueTrees.map((item) => ({ ...item, queueType: "Tree" })),
                    ] as Array<JsonRecord & { queueType: string }>
                  ).map((item, index) => (
                    <tr key={String(item[".id"] ?? index)}>
                      <td>{String(item.queueType)}</td>
                      <td>{String(item.name ?? "N/A")}</td>
                      <td>{String(item.target ?? item.parent ?? "N/A")}</td>
                      <td>{String(item["max-limit"] ?? "N/A")}</td>
                      <td>
                        <StatusPill value={String(item.disabled) === "true" ? "DISABLED" : "CONFIGURED"} />
                      </td>
                    </tr>
                  ))}
                  {!simpleQueues.length && !queueTrees.length && (
                    <tr>
                      <td colSpan={5} className="text-center text-secondary py-3">
                        No queue objects discovered.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </Card>
        </div>

        {/* CREATE PROFILE FORM */}
        <div className="col-xl-4">
          <div className="d-grid gap-4">
            <Card title="Create RouterOS HotSpot Profile" theme="success">
              <p className="small text-secondary mb-3">
                Directly configure a RouterOS HotSpot user profile on {device.name} with MikroTik rate limit syntax (e.g. <code>2M/5M</code> for 2Mbps Upload / 5Mbps Download).
              </p>
              <form action={createHotspotUserProfile} className="d-grid gap-3">
                <input type="hidden" name="routerId" value={device.router.id} />

                <div>
                  <label className="form-label small fw-semibold">Profile Name *</label>
                  <input
                    className="form-control"
                    name="name"
                    required
                    placeholder="e.g. fast-1hr-profile"
                  />
                </div>

                <div>
                  <label className="form-label small fw-semibold">Rate Limit (Upload/Download) *</label>
                  <input
                    className="form-control font-monospace"
                    name="rateLimit"
                    defaultValue="2M/5M"
                    required
                    placeholder="e.g. 2M/5M or 512k/2M"
                  />
                  <div className="form-text small">
                    Syntax: <code>RX/TX</code> (Upload / Download in MikroTik conventions).
                  </div>
                </div>

                <div>
                  <label className="form-label small fw-semibold">Shared Users (Simultaneous Devices)</label>
                  <input
                    className="form-control"
                    type="number"
                    name="sharedUsers"
                    min="1"
                    max="50"
                    defaultValue="1"
                  />
                </div>

                <div className="row g-2">
                  <div className="col-6">
                    <label className="form-label small fw-semibold">Session Timeout</label>
                    <input
                      className="form-control form-control-sm font-monospace"
                      name="sessionTimeout"
                      placeholder="e.g. 01:00:00"
                    />
                  </div>
                  <div className="col-6">
                    <label className="form-label small fw-semibold">Idle Timeout</label>
                    <input
                      className="form-control form-control-sm font-monospace"
                      name="idleTimeout"
                      placeholder="e.g. 00:05:00"
                    />
                  </div>
                </div>

                <div>
                  <label className="form-label small fw-semibold">Keepalive Timeout</label>
                  <input
                    className="form-control form-control-sm font-monospace"
                    name="keepaliveTimeout"
                    placeholder="e.g. 00:02:00"
                  />
                </div>

                <button type="submit" className="btn btn-success mt-2">
                  <Icon name="server" size={15} />
                  <span>Create Profile on Router</span>
                </button>
              </form>
            </Card>

            <Card title="Application Service Plans" theme="info">
              <ul className="list-group list-group-flush">
                {plans.map((plan) => (
                  <li className="list-group-item px-0" key={plan.id}>
                    <div className="d-flex justify-content-between">
                      <strong>{plan.name}</strong>
                      <code>{plan.routerProfileName}</code>
                    </div>
                    <div className="small text-secondary">
                      ↓ {plan.downloadKbps.toLocaleString()} Kbps · ↑ {plan.uploadKbps.toLocaleString()} Kbps · {formatBytes(plan.dataBytes)} · {plan.simultaneousDevices} dev
                    </div>
                    <div className="mt-2">
                      <StatusPill
                        value={profiles.some((item) => item.name === plan.routerProfileName) ? "PROFILE FOUND" : "REQUIRES SETUP"}
                      />
                    </div>
                  </li>
                ))}
              </ul>
              <form action={generateServiceProfileChangePlan} className="mt-3">
                <input type="hidden" name="deviceId" value={device.id} />
                <button className="btn btn-outline-success btn-sm w-100" type="submit">
                  Generate Profile Change Plan
                </button>
              </form>
            </Card>
          </div>
        </div>
      </div>
    </AppContent>
  );
}

function objectValue(value: unknown): JsonRecord {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as JsonRecord) : {};
}
function records(value: unknown): JsonRecord[] {
  return Array.isArray(value)
    ? value.filter((item): item is JsonRecord => Boolean(item) && typeof item === "object")
    : [];
}
