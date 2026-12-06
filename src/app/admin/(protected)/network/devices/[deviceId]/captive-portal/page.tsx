import Link from "next/link";
import { notFound } from "next/navigation";
import { AppContent, Card } from "@/components/ui/admin-primitives";
import { Alert } from "@/components/ui/alert";
import { Icon } from "@/components/ui/icons";
import { deployCaptivePortalTemplate, rollbackCaptivePortalTemplate } from "@/actions/captive-portal";
import { CaptivePortalEditor } from "@/components/captive-portal-editor";
import { DeviceNavigation } from "@/components/device-navigation";
import { StatusPill } from "@/components/status-pill";
import { requireAdmin } from "@/lib/auth";
import { defaultPortalConfig, portalConfigSchema, type PortalConfig } from "@/lib/captive-portal/templates";
import { db } from "@/lib/db";
import { coreEnv } from "@/lib/env";

type JsonRecord = Record<string, unknown>;

export default async function CaptivePortalPage({ params, searchParams }: { params: Promise<{ deviceId: string }>; searchParams: Promise<{ templateId?: string; new?: string; error?: string; notice?: string }> }) {
  const admin = await requireAdmin();
  const [{ deviceId }, query] = await Promise.all([params, searchParams]);
  const [device, plans] = await Promise.all([
    db.networkDevice.findFirst({ where: { id: deviceId, tenantId: admin.tenantId }, include: { roleAssignments: true, router: { include: { snapshots: { where: { kind: "FULL_DISCOVERY" }, orderBy: { collectedAt: "desc" }, take: 1 } } }, portalTemplates: { include: { versions: { orderBy: { version: "desc" } } }, orderBy: { updatedAt: "desc" } } } }),
    db.plan.findMany({
      where: { tenantId: admin.tenantId, serviceType: "HOTSPOT", active: true, isPublished: true },
      orderBy: [{ priceKobo: "asc" }, { name: "asc" }],
      select: { id: true, name: true, priceKobo: true, durationValue: true, durationUnit: true, validityDays: true, downloadKbps: true, uploadKbps: true, dataBytes: true, simultaneousDevices: true },
    }),
  ]);
  if (!device?.router) notFound();
  const selected = query.new === "1" ? undefined : device.portalTemplates.find((item) => item.id === query.templateId) ?? device.portalTemplates[0];
  const parsedConfig = portalConfigSchema.safeParse(selected?.config);
  const initial: PortalConfig = parsedConfig.success ? parsedConfig.data : { ...defaultPortalConfig, ispName: admin.tenant?.name ?? defaultPortalConfig.ispName, supportEmail: admin.tenant?.supportEmail ?? defaultPortalConfig.supportEmail, supportPhone: admin.tenant?.supportPhone ?? defaultPortalConfig.supportPhone, primaryColor: admin.tenant?.primaryColor ?? defaultPortalConfig.primaryColor };
  const snapshot = objectValue(device.router.snapshots[0]?.data);
  const hotspotServers = records(snapshot.hotspotServers).filter(enabled);
  const groups = records(snapshot.userGroups);
  const provisioningGroup = groups.find((item) => /jaytech-provision/i.test(String(item.name ?? "")));
  const provisioningPolicies = new Set(String(provisioningGroup?.policy ?? "").split(",").map((item) => item.trim()));
  const missingBackupPolicies = ["policy", "sensitive", "ftp"].filter((item) => !provisioningPolicies.has(item));
  const ftpService = records(snapshot.ipServices).find((item) => item.name === "ftp");
  const ftpServiceEnabled = ftpService ? enabled(ftpService) : false;
  const hasBackupPermission = missingBackupPolicies.length === 0;
  const publicPortalHost = new URL(coreEnv().APP_URL).hostname;
  return <AppContent title={`${device.name} · Captive Portal Designer`} breadcrumbs={[{ label: "Device Overview", href: `/admin/network/devices/${device.id}/overview` }, { label: "Captive Portal Designer" }]}>
    {query.error && <Alert variant="danger" dismissible>{query.error}</Alert>}{query.notice && <Alert variant="success" dismissible>{query.notice}</Alert>}
    <DeviceNavigation deviceId={device.id} routerId={device.router.id} roles={device.roleAssignments} deviceRole={device.router.deviceRole} capabilities={device.router.capabilities} />
    <Alert variant="info" title="Designer available">Create, edit, preview, validate and version tenant-branded RouterOS pages now. Deployment is independently gated by HotSpot discovery, backup, file-transfer permission, explicit confirmation and read-back verification.</Alert>
    <div className="row g-3 mb-4"><div className="col-lg-4"><div className="card h-100"><div className="card-body"><div className="text-secondary small">HotSpot server</div><div className="fs-5 fw-bold">{hotspotServers.length ? "Configured" : "Configuration required"}</div><StatusPill value={hotspotServers.length ? "CONFIGURED" : "REQUIRES SETUP"} /></div></div></div><div className="col-lg-4"><div className="card h-100"><div className="card-body"><div className="text-secondary small">Pre-change backup permission</div><div className="fs-5 fw-bold">{hasBackupPermission ? "Available" : "Permission restricted"}</div><StatusPill value={hasBackupPermission ? "SUPPORTED" : "PERMISSION RESTRICTED"} /></div></div></div><div className="col-lg-4"><div className="card h-100"><div className="card-body"><div className="text-secondary small">Active version</div><div className="fs-5 fw-bold">{selected?.activeVersionNumber ? `Version ${selected.activeVersionNumber}` : "None deployed"}</div><StatusPill value={selected?.activeVersionNumber ? "DEPLOYED" : "VERIFICATION PENDING"} /></div></div></div></div>
    {!hotspotServers.length && <div className="alert alert-warning">No RouterOS HotSpot server exists. Template design and download remain available; deployment requires completing the <Link href={`/admin/network/devices/${device.id}/hotspot`}>HotSpot setup wizard</Link>.</div>}
    {!hasBackupPermission && <div className="alert alert-warning">The dedicated provisioning group is missing the RouterOS <code>{missingBackupPolicies.join(", ")}</code> {missingBackupPolicies.length === 1 ? "right" : "rights"} required for the mandatory pre-change binary backup. RouterOS uses <code>ftp</code> for file-producing commands even though JayTech uploads portal files through HTTPS REST. Keep the FTP service disabled before granting that right.</div>}
    {ftpServiceEnabled && <div className="alert alert-danger">RouterOS FTP service is enabled. Disable the service before granting the provisioning account the <code>ftp</code> policy; deployment will refuse to continue while FTP login is exposed.</div>}
    {device.portalTemplates.length > 0 && <Card title="Templates" theme="secondary"><div className="d-flex flex-wrap gap-2">{device.portalTemplates.map((item) => <Link key={item.id} href={`/admin/network/devices/${device.id}/captive-portal?templateId=${item.id}`} className={`btn btn-sm ${selected?.id === item.id ? "btn-primary" : "btn-outline-primary"}`}>{item.name} · {item.versions.length} version(s)</Link>)}<Link href={`/admin/network/devices/${device.id}/captive-portal?new=1`} className="btn btn-sm btn-outline-success"><Icon name="plus" size={14} /><span>New template</span></Link></div></Card>}
    <CaptivePortalEditor deviceId={device.id} templateId={selected?.id} initial={initial} plans={plans.map((plan) => ({ ...plan, dataBytes: Number(plan.dataBytes) }))} />
    <Card title="Version history, deployment and rollback" theme="primary"><div className="alert alert-warning small"><strong>Deployment preview:</strong> verify <code>https://{publicPortalHost}/packages?source=trial</code>, create the mandatory RouterOS backup, allow only <code>{publicPortalHost}</code> in the HotSpot walled garden, upload/read back the versioned files, then activate the new HTML directory. Existing SSIDs, bridges, DHCP, trial limits and management access are not changed.</div><div className="table-responsive"><table className="table align-middle"><thead><tr><th>Version</th><th>Status</th><th>Checksum</th><th>Validation</th><th>Created</th><th>Operations</th></tr></thead><tbody>{selected?.versions.map((version) => { const validation = objectValue(version.validation); const deployment = objectValue(version.deployment); const deployable = validation.valid === true && hotspotServers.length > 0 && hasBackupPermission && !ftpServiceEnabled; const rollbackAvailable = Boolean(deployment.directory && deployment.profileId); return <tr key={version.id}><td><strong>v{version.version}</strong>{selected.activeVersionNumber === version.version && <span className="status-badge status-badge--success ms-2">ACTIVE</span>}</td><td><StatusPill value={version.status} /></td><td><code className="small">{version.checksum.slice(0, 16)}…</code></td><td><StatusPill value={validation.valid === true ? "VALID" : "FAILED"} /></td><td className="tabular-nums small">{version.createdAt.toLocaleString("en-NG")}</td><td><div className="d-flex flex-wrap gap-2"><a className="btn btn-sm btn-outline-secondary" href={`/api/captive-portal/versions/${version.id}/download`}><Icon name="download" size={14} /><span>Download</span></a><form action={deployCaptivePortalTemplate} className="d-flex gap-1"><input type="hidden" name="deviceId" value={device.id} /><input type="hidden" name="versionId" value={version.id} /><input className="form-control form-control-sm font-monospace" name="confirmation" placeholder="DEPLOY" style={{ width: 90 }} disabled={!deployable} /><button className="btn btn-sm btn-success" disabled={!deployable}>Deploy</button></form>{rollbackAvailable && <form action={rollbackCaptivePortalTemplate} className="d-flex gap-1"><input type="hidden" name="deviceId" value={device.id} /><input type="hidden" name="versionId" value={version.id} /><input className="form-control form-control-sm font-monospace" name="confirmation" placeholder="ROLLBACK" style={{ width: 105 }} /><button className="btn btn-sm btn-outline-warning">Activate</button></form>}</div></td></tr>; })}{!selected?.versions.length && <tr><td colSpan={6} className="text-center text-secondary py-4">Save the editor to create the first validated version.</td></tr>}</tbody></table></div><p className="small text-secondary mb-0">Deployment creates a versioned RouterOS directory, makes a binary configuration backup, verifies the exact customer portal host, uploads each file through HTTPS REST, reads every file back byte-for-byte, and only then changes the HotSpot profile. Previous directories are retained for rollback.</p></Card>
  </AppContent>;
}

function objectValue(value: unknown): JsonRecord { return value && typeof value === "object" && !Array.isArray(value) ? value as JsonRecord : {}; }
function records(value: unknown): JsonRecord[] { return Array.isArray(value) ? value.filter((item): item is JsonRecord => Boolean(item) && typeof item === "object") : []; }
function truthy(value: unknown) { return value === true || ["true", "yes"].includes(String(value).toLowerCase()); }
function enabled(item: JsonRecord) { return !truthy(item.disabled) && !truthy(item.invalid); }
