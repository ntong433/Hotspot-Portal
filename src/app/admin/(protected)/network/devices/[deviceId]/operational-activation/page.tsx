import Link from "next/link";
import { notFound } from "next/navigation";
import { AppContent, Card, InfoBox } from "@/components/ui/admin-primitives";
import { Alert } from "@/components/ui/alert";
import { Icon } from "@/components/ui/icons";
import { rediscoverDeviceCapabilities } from "@/actions/routers";
import { DeviceNavigation } from "@/components/device-navigation";
import { StatusPill } from "@/components/status-pill";
import { requireAdmin } from "@/lib/auth";
import { db } from "@/lib/db";

const COMPLETE = new Set(["CONFIGURED", "OPERATIONAL_TEST_VERIFIED", "PRODUCTION_READY"]);

export default async function OperationalActivationPage({ params, searchParams }: { params: Promise<{ deviceId: string }>; searchParams: Promise<{ error?: string; notice?: string }> }) {
  const admin = await requireAdmin();
  const [{ deviceId }, query] = await Promise.all([params, searchParams]);
  const device = await db.networkDevice.findFirst({ where: { id: deviceId, tenantId: admin.tenantId }, include: { site: true, router: true, roleAssignments: true, activationChecks: { orderBy: { createdAt: "asc" } } } });
  if (!device) notFound();
  const complete = device.activationChecks.filter((item) => COMPLETE.has(item.status)).length;
  const failed = device.activationChecks.filter((item) => item.status === "FAILED").length;
  const productionReady = device.activationChecks.find((item) => item.checkKey === "production-readiness")?.status === "PRODUCTION_READY";
  return <AppContent title={`${device.name} · Operational Activation`} breadcrumbs={[{ label: "Device Overview", href: `/admin/network/devices/${device.id}/overview` }, { label: "Operational Activation" }]}>
    {query.error && <Alert variant="danger" dismissible>{query.error}</Alert>}{query.notice && <Alert variant="success" dismissible>{query.notice}</Alert>}
    <DeviceNavigation deviceId={device.id} routerId={device.router?.id} roles={device.roleAssignments} deviceRole={device.router?.deviceRole ?? device.deviceRole} capabilities={device.router?.capabilities ?? device.deviceCapabilities} />
    <Alert variant="info" title="Evidence-driven activation">This checklist reads the canonical device, latest RouterOS discovery, tenant integrations and observed customer sessions. Refreshing it does not change the router. Configuration and deployment actions remain approval controlled.</Alert>
    <div className="row g-3 mb-4"><div className="col-md-4"><InfoBox icon="bi bi-list-check" text="Completed or configured" title={`${complete}/${device.activationChecks.length || 16}`} theme="primary" /></div><div className="col-md-4"><InfoBox icon="bi bi-exclamation-octagon" text="Failed checks" title={String(failed)} theme={failed ? "danger" : "success"} /></div><div className="col-md-4"><InfoBox icon="bi bi-rocket-takeoff" text="Production readiness" title={productionReady ? "READY" : "PENDING"} theme={productionReady ? "success" : "warning"} /></div></div>
    <div className="d-flex justify-content-end mb-3"><form action={rediscoverDeviceCapabilities}><input type="hidden" name="deviceId" value={device.id} /><button className="btn btn-primary btn-sm"><Icon name="refresh" size={14} /><span>Run read-only inspection</span></button></form></div>
    <Card title="Activation checklist" theme="primary"><div className="table-responsive"><table className="table align-middle"><thead><tr><th style={{ width: 50 }}>#</th><th>Requirement</th><th>Status</th><th>Evidence and next action</th><th>Checked</th><th /></tr></thead><tbody>{device.activationChecks.map((item, index) => <tr key={item.id}><td className="text-secondary">{index + 1}</td><td><strong>{item.title}</strong></td><td><StatusPill value={item.status} /></td><td>{item.details}</td><td className="small text-secondary">{item.checkedAt.toLocaleString("en-NG")}</td><td>{item.actionPath && <Link className="btn btn-sm btn-outline-primary" href={item.actionPath}>Open</Link>}</td></tr>)}{!device.activationChecks.length && <tr><td colSpan={6} className="text-center text-secondary py-4">Run the read-only inspection to create the activation checklist.</td></tr>}</tbody></table></div></Card>
    <div className="row g-4"><div className="col-lg-6"><Card title="Current pilot safety boundary" theme="warning"><ul className="mb-0"><li><strong>JaySoln / wifi1 / brMgmt / 192.168.99.0/24</strong> is the active management path and is never reassigned by discovery.</li><li><strong>JayyTech / wifi2 / bridgeLocal</strong> is the detected customer service candidate.</li><li>HotSpot, DHCP, firewall, radio and bridge changes require a reviewed change plan, backup and alternate access confirmation.</li><li>No successful test is inferred from a database record alone when real RouterOS or client evidence is required.</li></ul></Card></div><div className="col-lg-6"><Card title="Required end-to-end evidence" theme="info"><ol className="mb-0"><li>Controlled test-mode Paystack payment.</li><li>Independent server verification and RouterOS post-create user verification.</li><li>Credential delivery through verified SMTP.</li><li>Observed HotSpot session for the subscription.</li><li>Customer internet and package enforcement confirmation.</li></ol></Card></div></div>
  </AppContent>;
}
