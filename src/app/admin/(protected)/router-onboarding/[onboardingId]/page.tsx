import Link from "next/link";
import { notFound } from "next/navigation";
import { AppContent, Card } from "@/components/ui/admin-primitives";
import { Alert } from "@/components/ui/alert";
import { Icon, type IconName } from "@/components/ui/icons";
import { requireAdmin } from "@/lib/auth";
import { db } from "@/lib/db";
import { StatusPill } from "@/components/status-pill";
import { rotateMikrotikOnboardingCredentials, testRouterConnection } from "@/actions/routers";

type Issue = { severity: "BLOCKER" | "WARNING" | "INFO"; code: string; message: string };
type Preview = { area: string; action: string; risk: "LOW" | "MEDIUM"; detail: string };

export default async function RouterOnboardingDetail({ params, searchParams }: { params: Promise<{ onboardingId: string }>; searchParams: Promise<{ error?: string; notice?: string }> }) {
  const admin = await requireAdmin(["SUPER_ADMIN", "NETWORK_ADMIN"]);
  const { onboardingId } = await params;
  const { error, notice } = await searchParams;
  const onboarding = await db.routerOnboarding.findFirst({ where: { id: onboardingId, tenantId: admin.tenantId }, include: { site: true, connector: true, router: true, scripts: { orderBy: { version: "desc" }, take: 1 }, createdBy: true } });
  if (!onboarding) notFound();
  const issues = Array.isArray(onboarding.preflight) ? onboarding.preflight as Issue[] : [];
  const script = onboarding.scripts[0];
  const preview = script && Array.isArray(script.changePreview) ? script.changePreview as Preview[] : [];
  const blocked = onboarding.status === "PREFLIGHT_BLOCKED";

  return <AppContent title={`Onboard ${onboarding.router.name}`} breadcrumbs={[{ label: "Network devices", href: "/admin/routers" }, { label: "MikroTik onboarding" }]}>
    {error && <Alert variant="danger" dismissible>{error}</Alert>}
    {notice && <Alert variant="success" dismissible>{notice}</Alert>}
    <div className="d-flex flex-wrap gap-2 align-items-center mb-4"><StatusPill value={onboarding.status} /><span className="badge text-bg-secondary">{onboarding.method.replaceAll("_", " ")}</span><span className="badge text-bg-info">{onboarding.serviceIntent}</span><Link href={`/admin/routers/${onboarding.routerId}`} className="btn btn-sm btn-outline-secondary ms-auto">Open router record</Link></div>
    <div className="row g-4"><div className="col-xl-8">
      <Card title="Firmware and security preflight" theme={blocked ? "danger" : "success"}><ul className="list-group list-group-flush">{issues.map((issue) => <li key={issue.code} className="list-group-item px-0 d-flex gap-3"><span className={`badge align-self-start text-bg-${issue.severity === "BLOCKER" ? "danger" : issue.severity === "WARNING" ? "warning" : "info"}`}>{issue.severity}</span><div><strong>{issue.code.replaceAll("_", " ")}</strong><div className="text-secondary">{issue.message}</div></div></li>)}</ul>{blocked && <div className="alert alert-danger mt-3 mb-0">Script download is disabled. Upgrade RouterOS, update the version in a new onboarding draft, and rerun preflight before enabling HTTPS REST.</div>}</Card>
      {preview.length > 0 && <Card title="Readable change preview" theme="primary"><div className="table-responsive"><table className="table align-middle"><thead><tr><th>Area</th><th>Action</th><th>Risk</th><th>Detail</th></tr></thead><tbody>{preview.map((item) => <tr key={item.area}><td><strong>{item.area}</strong></td><td>{item.action}</td><td><span className={`badge text-bg-${item.risk === "MEDIUM" ? "warning" : "success"}`}>{item.risk}</span></td><td>{item.detail}</td></tr>)}</tbody></table></div><div className="small text-secondary">Secrets are deliberately omitted from this preview and ordinary application logs.</div></Card>}
      <Card title="WinBox installation guide" theme="info"><div className="row g-3">{([
        ["monitor", "Open WinBox", "Connect through the working JaySoln management path and keep that session open."],
        ["server", "Create a backup", "Open Files / System Backup and retain a verified pre-change backup."],
        ["users", "Inspect service users", "Open System → Users. Confirm the generated discovery and provisioning groups do not replace your WinBox administrator."],
        ["check-circle", "Inspect certificates", "Open System → Certificates. Confirm the script creates or preserves the reviewed HTTPS certificate."],
        ["shield-lock", "Review IP Services", "Open IP → Services. www-ssl must be restricted to the authorized connector CIDR; WinBox remains available."],
        ["upload", "Upload the script", "Open Files and upload the downloaded .rsc without renaming its contents."],
        ["terminal", "Dry-run, then import", "Run /import file-name=<downloaded-file>.rsc verbose=yes dry-run first. Only after a clean result, rerun the command without dry-run."],
        ["plug", "Verify in JayTech", "Return here, add the exported public CA trust where required, and select Verify authenticated HTTPS."],
        ["router", "Confirm identity", "Compare detected identity, model, version and interfaces with WinBox before saving the device as operational."],
      ] as Array<[IconName, string, string]>).map(([icon, title, detail], index) => <div className="col-md-6" key={title}><div className="border rounded p-3 h-100 d-flex gap-3"><div className="jt-kpi-icon jt-kpi-icon--info flex-shrink-0" style={{ width: 38, height: 38 }}><Icon name={icon} size={17} /></div><div><span className="status-badge status-badge--neutral mb-1">Step {index + 1}</span><strong className="d-block">{title}</strong><span className="small text-secondary">{detail}</span></div></div></div>)}</div><div className="mt-3"><Alert variant="warning" title="Recovery boundary">Do not move the single Ethernet uplink, reset RouterOS, close the working WinBox session, or alter JaySoln until JayTech has completed a trusted HTTPS identity check.</Alert></div></Card>
      <Card title="Connection troubleshooting" theme="warning"><div className="accordion" id="onboarding-troubleshooting">{[
        ["Timeout", "Confirm the Ubuntu host has a route to 192.168.99.1 and TCP 443 is allowed from the connector CIDR."],
        ["Connection refused", "Confirm IP → Services → www-ssl is enabled and bound to the expected certificate and trusted address range."],
        ["Invalid credentials", "Re-import the reviewed idempotent script or verify the dedicated discovery account; do not substitute the WinBox administrator."],
        ["Invalid TLS certificate", "Export the RouterOS public CA/certificate, save it to the router record, and ensure its IP SAN or hostname matches the management address."],
        ["Duplicate device", "Open the existing router inventory record. Do not create a second credential set for the same tenant/router identity."],
        ["Lost access after cable move", "Restore the previous physical uplink and use the WinBox session or pre-change backup. Do not reset the router."],
      ].map(([title, detail]) => <div className="border rounded p-3 mb-2" key={title}><strong>{title}</strong><div className="small text-secondary">{detail}</div></div>)}</div></Card>
      <Card title="Recovery instructions" theme="warning"><p className="mb-0">{onboarding.recoveryInstructions}</p></Card>
    </div><div className="col-xl-4">
      <Card title="Assignment" theme="info"><dl className="row mb-0"><dt className="col-5">Tenant</dt><dd className="col-7">{admin.tenant?.name}</dd><dt className="col-5">Site</dt><dd className="col-7">{onboarding.site.name}</dd><dt className="col-5">Connector</dt><dd className="col-7">{onboarding.connector?.name ?? "Direct local server"}</dd><dt className="col-5">Address</dt><dd className="col-7 font-monospace">{onboarding.managementAddress}</dd><dt className="col-5">Allowed source</dt><dd className="col-7 font-monospace">{onboarding.authorizedSourceCidr}</dd><dt className="col-5">Created by</dt><dd className="col-7">{onboarding.createdBy.name}</dd></dl></Card>
      {script && <Card title="RouterOS script" theme="secondary"><p>Version {script.version} · checksum:</p><code className="d-block small text-break mb-3">{script.checksum}</code>{blocked ? <button className="btn btn-secondary w-100" disabled>Download blocked by preflight</button> : <a className="btn btn-primary w-100" href={`/api/router-onboarding/${onboarding.id}/script`}><Icon name="download" size={14} /><span>Download reviewed .rsc</span></a>}<div className="small text-secondary mt-3">Review the downloaded file, keep WinBox open, then import it. Export the generated public CA certificate and add it to the router record before verification.</div></Card>}
      {onboarding.method === "ROUTEROS_SCRIPT" && <Card title="Credential exposure recovery" theme="danger"><p className="small">If a script or terminal transcript exposed either generated password, rotate them before import. This issues new passwords for the same service users, securely removes superseded script payloads, and pauses verification until the replacement script is imported.</p><form action={rotateMikrotikOnboardingCredentials}><input type="hidden" name="onboardingId" value={onboarding.id} /><div className="form-check mb-3"><input className="form-check-input" type="checkbox" name="confirmation" value="ROTATE" id="confirm-credential-rotation" required /><label className="form-check-label small" htmlFor="confirm-credential-rotation">I understand the current script is revoked and HTTPS verification pauses until I import the replacement.</label></div><button className="btn btn-outline-danger w-100" type="submit"><Icon name="refresh" size={14} /><span>Rotate credentials and generate replacement</span></button></form></Card>}
      {!blocked && <Card title="Connection verification" theme="success"><form action={testRouterConnection}><input type="hidden" name="routerId" value={onboarding.routerId} /><button className="btn btn-success w-100" type="submit"><Icon name="plug" size={14} /><span>Verify authenticated HTTPS</span></button></form><div className="small text-secondary mt-2">Connected is recorded only after a successful authenticated REST response.</div></Card>}
    </div></div>
  </AppContent>;
}
