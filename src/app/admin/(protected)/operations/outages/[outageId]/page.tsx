import Link from "next/link";
import { notFound } from "next/navigation";
import { AppContent, Card } from "@/components/ui/admin-primitives";
import { Alert } from "@/components/ui/alert";
import { requireTenantPermission } from "@/lib/auth";
import { tenantRoleHasPermission } from "@/lib/tenancy";
import { db } from "@/lib/db";
import { StatusPill } from "@/components/status-pill";
import { ConfirmButton } from "@/components/confirm-button";
import { approveOutage, recommendOutageCompensation, updateOutage } from "@/actions/outages";
import { formatDuration } from "@/lib/format";
import { localDateTimeInput, objectSetting } from "@/lib/outage-ui";

const BASE = "/admin/operations/outages";

export default async function OutageDetailPage({ params, searchParams }: { params: Promise<{ outageId: string }>; searchParams: Promise<{ notice?: string; error?: string }> }) {
  const admin = await requireTenantPermission("outages.read");
  const { outageId } = await params;
  const { notice, error } = await searchParams;
  const [incident, policySetting] = await Promise.all([
    db.outageIncident.findFirst({ where: { id: outageId, tenantId: admin.tenantId }, include: { site: true, router: true, createdBy: true, approvedBy: true, compensationOperations: { include: { items: true }, orderBy: { createdAt: "desc" } } } }),
    db.systemSetting.findUnique({ where: { tenantId_key: { tenantId: admin.tenantId, key: "outage.compensationPolicy" } } }),
  ]);
  if (!incident) notFound();
  const canManage = admin.platformRole === "SUPER_ADMIN" || tenantRoleHasPermission(admin.tenantRole, "outages.manage");
  const canApprove = admin.platformRole === "SUPER_ADMIN" || tenantRoleHasPermission(admin.tenantRole, "compensation.approve");
  const evidence = incident.evidence && typeof incident.evidence === "object" && !Array.isArray(incident.evidence) ? incident.evidence as Record<string, unknown> : {};
  const refundableThresholdMinutes = Number(objectSetting(policySetting?.value).minimumOutageMinutes ?? 30);
  const durationSeconds = incident.adjustedDurationSeconds ?? incident.durationSeconds ?? 0;
  const refundability = !incident.restoredAt
    ? "Awaiting restoration"
    : durationSeconds <= refundableThresholdMinutes * 60
      ? `Not refundable (must exceed ${refundableThresholdMinutes} minutes)`
      : incident.status === "VERIFIED"
        ? "Refundable time"
        : "Refundable after administrator verification";
  return <AppContent title="Outage Review" breadcrumbs={[{ label: "Overview", href: "/admin" }, { label: "Outages & Compensation", href: BASE }, { label: incident.reason }]}>
    {notice && <Alert variant="success" dismissible>{notice}</Alert>}{error && <Alert variant="danger" dismissible>{error}</Alert>}
    <div className="d-flex flex-wrap gap-2 mb-4"><Link className="btn btn-outline-secondary" href={BASE}>Back to dashboard</Link>{canApprove && incident.restoredAt && incident.status !== "VERIFIED" && <form action={approveOutage}><input type="hidden" name="outageId" value={incident.id} /><ConfirmButton className="btn btn-primary" message="Verify this outage evidence and unlock compensation calculation?">Approve & Verify Outage</ConfirmButton></form>}{canManage && incident.status === "VERIFIED" && <form action={recommendOutageCompensation}><input type="hidden" name="outageId" value={incident.id} /><button className="btn btn-success" type="submit">Compensation Calculator</button></form>}</div>
    <div className="row g-4"><div className="col-lg-5"><Card title="Incident Summary" theme="danger"><dl className="row mb-0"><dt className="col-5">Status</dt><dd className="col-7"><StatusPill value={incident.status} /></dd><dt className="col-5">Site</dt><dd className="col-7">{incident.site.name}</dd><dt className="col-5">Timezone</dt><dd className="col-7">{incident.site.timezone}</dd><dt className="col-5">Router</dt><dd className="col-7">{incident.router?.name ?? "Site-wide / unknown"}</dd><dt className="col-5">HotSpot</dt><dd className="col-7">{incident.hotspotServerName ?? "All site services"}</dd><dt className="col-5">Category</dt><dd className="col-7">{label(incident.category)}</dd><dt className="col-5">Classification</dt><dd className="col-7">{label(incident.classification)}</dd><dt className="col-5">Confidence</dt><dd className="col-7">{label(incident.confidence)}</dd><dt className="col-5">Start</dt><dd className="col-7">{siteDate(incident.startedAt, incident.site.timezone)}{incident.estimatedStart && " (estimated)"}</dd><dt className="col-5">Restored</dt><dd className="col-7">{incident.restoredAt ? siteDate(incident.restoredAt, incident.site.timezone) : "Ongoing"}</dd><dt className="col-5">Duration</dt><dd className="col-7">{formatDuration(durationSeconds)}</dd><dt className="col-5">Refundability</dt><dd className="col-7">{refundability}</dd><dt className="col-5">Evidence</dt><dd className="col-7">{incident.evidenceSource}</dd><dt className="col-5">Recorded by</dt><dd className="col-7">{incident.createdBy?.name ?? "Automatic monitor"}</dd><dt className="col-5">Approved by</dt><dd className="col-7">{incident.approvedBy?.name ?? "Not approved"}</dd></dl><hr /><p>{incident.reason}</p>{incident.internalNotes && <div className="alert alert-secondary small mb-0">{incident.internalNotes}</div>}</Card><Card title="Evidence Payload" theme="secondary"><pre className="small text-wrap mb-0">{JSON.stringify(evidence, null, 2)}</pre></Card></div>
      <div className="col-lg-7">{canManage && !["VERIFIED", "CANCELLED"].includes(incident.status) && <Card title="Edit Outage" theme="warning"><form action={updateOutage} className="row g-3"><input type="hidden" name="outageId" value={incident.id} /><div className="col-md-6"><label className="form-label">Start ({incident.site.timezone})</label><input className="form-control" type="datetime-local" name="startedAt" defaultValue={localDateTimeInput(incident.startedAt, incident.site.timezone)} required /></div><div className="col-md-6"><label className="form-label">Restored ({incident.site.timezone})</label><input className="form-control" type="datetime-local" name="restoredAt" defaultValue={incident.restoredAt ? localDateTimeInput(incident.restoredAt, incident.site.timezone) : ""} /></div><div className="col-md-4"><label className="form-label">Adjusted minutes</label><input className="form-control" type="number" min="0" name="adjustedMinutes" defaultValue={incident.adjustedDurationSeconds == null ? "" : Math.round(incident.adjustedDurationSeconds / 60)} /></div><div className="col-md-8"><label className="form-label">Evidence source</label><input className="form-control" name="evidenceSource" defaultValue={incident.evidenceSource} required /></div><div className="col-12"><label className="form-label">Reason</label><input className="form-control" name="reason" defaultValue={incident.reason} required /></div><div className="col-12"><label className="form-label">Internal notes</label><textarea className="form-control" name="internalNotes" rows={3} defaultValue={incident.internalNotes ?? ""} /></div><div className="col-12"><button className="btn btn-warning" type="submit">Save Outage Changes</button></div></form></Card>}
      <Card title="Compensation Operations" theme="success"><div className="table-responsive"><table className="table align-middle"><thead><tr><th>Created</th><th>Source</th><th>Customers</th><th>Credit</th><th>Status</th><th /></tr></thead><tbody>{incident.compensationOperations.map((operation) => <tr key={operation.id}><td>{siteDate(operation.createdAt, incident.site.timezone)}</td><td>{label(operation.source)}</td><td>{operation.items.length}</td><td>{formatDuration(operation.items.reduce((sum, item) => sum + item.creditSeconds, 0))}</td><td><StatusPill value={operation.status} /></td><td><Link className="btn btn-sm btn-outline-success" href={`${BASE}/compensations/${operation.id}`}>Review</Link></td></tr>)}{!incident.compensationOperations.length && <tr><td colSpan={6} className="text-center text-secondary py-4">No compensation has been calculated yet.</td></tr>}</tbody></table></div>{incident.status !== "VERIFIED" && <div className="alert alert-info small mb-0">Verify the restoration window before calculating customer compensation.</div>}</Card></div></div>
  </AppContent>;
}

function label(value: string) { return value.toLowerCase().split("_").map((part) => `${part.charAt(0).toUpperCase()}${part.slice(1)}`).join(" "); }
function siteDate(value: Date, timeZone: string) { return value.toLocaleString("en-NG", { timeZone, dateStyle: "medium", timeStyle: "short" }); }
